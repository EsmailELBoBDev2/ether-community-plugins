// ThePornDB content-kind plugin for Ether.
//
// Provides an Adult library backed by ThePornDB (scenes, movies, and JAV) and,
// optionally, hentai (adult anime episodes) from AniList,
// incremental /changes sync, live catalog search, shared KV rate-limit
// cooldowns, and release query construction + strict identity matching over
// Ether's configured indexers, Usenet, and debrid providers.

declare const ether: any;

import { BARRED_IDS, BARRED_RULES, barredRecord } from "./barred";
import {
  AniListError,
  HentaiSettings,
  browsePage as hentaiBrowsePage,
  episodeIds as hentaiEpisodeIds,
  episodeItems as hentaiEpisodeItems,
  hentaiQueries,
  lookup as hentaiLookup,
  lookupMal as hentaiLookupMal,
  matchHentaiRelease,
  recentlyUpdated as hentaiRecentlyUpdated,
  search as hentaiSearch,
} from "./hentai";

type ContentKind = "scene" | "movie" | "jav" | "hentai";

interface PluginRequest {
  method: string;
  path: string;
  query?: Record<string, string[] | string>;
  headers?: Record<string, string>;
  body?: unknown;
  settings?: Record<string, unknown>;
}

interface PluginSettings extends HentaiSettings {
  includeScenes: boolean;
  includeMovies: boolean;
  includeJav: boolean;
  maxPagesPerSync: number;
  syncMajorNetworks: boolean;
  extraStudios: string[];
  includeAllStudiosRecent: boolean;
  sceneDays: number;
  movieDays: number;
  scenePagesPerNetwork: number;
  moviePagesPerNetwork: number;
  straightOnly: boolean;
  excludeCreatorSites: boolean;
  excludeVr: boolean;
  requireArtwork: boolean;
  requirePerformers: boolean;
  excludeUnreleased: boolean;
  minSceneDurationMinutes: number;
  excludeStudios: string[];
  excludeTags: string[];
  indexerCategory: string;
  cachedOnly: boolean;
}

interface TpdbTarget {
  kind: ContentKind;
  tpdbId: string;
  title: string;
  year: number;
  sku: string;
  site: string;
  date: string;
  durationSec: number;
  aliases: string[];
  performers: string[];
  episode?: number;
  episodes?: number;
}

interface SourceCandidate {
  infoHash?: string;
  magnet?: string;
  nzbUrl?: string;
  fileIndex?: number;
  title?: string;
  size?: number;
  seeders?: number;
  cached?: boolean;
  resolution?: number;
  indexer?: string;
  indexerId?: string;
  score?: number;
}

const TPDB_BASE = "https://api.theporndb.net";
const KV_RATELIMIT_UNTIL = "tpdb:ratelimit:until";
const KV_RATELIMIT_LAST = "tpdb:ratelimit:last";
const KV_BACKGROUND_WINDOW = "tpdb:background:window";
// Background work (the sync and catalogue fills) may spend this many
// ThePornDB requests a minute. ThePornDB allows about 20, so the rest stay
// free for search, item details and playback matching; before, a catching-up
// sync spent them all and every search hit the cooldown.
const BACKGROUND_PER_MINUTE = 14;
const KV_LAST_BROWSE_ITEM = "tpdb:browse:last";
const KV_HENTAI_SEEDED = "hentai:seeded";
const DEFAULT_COOLDOWN_MS = 60_000;
const MAX_COOLDOWN_MS = 3_600_000;
// ThePornDB answers HTTP 422 above 25 per page (since December 2026; it was 100).
const BROWSE_PER_PAGE = 25;
const CHANGES_DETAIL_BUDGET = 15;

const COLLECTIONS: Record<ContentKind, string> = {
  scene: "scenes",
  movie: "movies",
  jav: "jav",
  hentai: "hentai", // AniList, never sent to ThePornDB
};

const UNSAFE_QUERY_KEYS = new Set([
  "api_key",
  "apikey",
  "token",
  "authorization",
  "password",
  "access_token",
]);

const VIDEO_CONTAINERS = new Set([
  "mkv",
  "mp4",
  "m4v",
  "avi",
  "wmv",
  "mov",
  "ts",
  "m2ts",
  "webm",
  "mpg",
  "mpeg",
  "flv",
]);

const RELEASE_BOUNDARY_TAGS = new Set([
  "2160p",
  "1080p",
  "720p",
  "540p",
  "480p",
  "4k",
  "uhd",
  "fhd",
  "hd",
  "sd",
  "web",
  "webdl",
  "webrip",
  "bluray",
  "bdrip",
  "dvdrip",
  "hdtv",
  "x264",
  "x265",
  "h264",
  "h265",
  "hevc",
  "avc",
  "av1",
  "aac",
  "ac3",
  "ddp5",
  "mp4",
  "mkv",
  "wmv",
  "uncensored",
  "censored",
  "leaked",
  "proper",
  "repack",
  "internal",
  "vr",
  "60fps",
]);

const IMAGE_SET_RE = /\b(?:imageset|image[._ -]?set|picset|pic[._ -]?set|photoset|photo[._ -]?set|galleries)\b/i;
const PROVIDER_DATE_RE = /\b(\d{4}|\d{2})[._ -](\d{2})[._ -](\d{2})\b/g;
const SCENE_EPISODE_SUFFIX_RE = /\s+(?:[-–—]\s*)?S(\d{1,3})\s*:?\s*E(\d{1,4})\s*$/i;
const EP_SE_RE = /\bS(\d{1,3})\s*E(\d{1,4})\b/gi;
const EP_X_RE = /\b(\d{1,3})x(\d{2,4})\b/gi;
const EP_WORDS_RE = /\bseason\s+(\d{1,3})\s+episode\s+(\d{1,4})\b/gi;
const VALID_ID_RE = /^[a-z0-9][a-z0-9-]{1,127}$/i;

function jsonResponse(status: number, body: unknown, headers?: Record<string, string>) {
  return headers ? { status, headers, body } : { status, body };
}

function parseBody(req: PluginRequest): Record<string, any> {
  if (!req.body) return {};
  if (typeof req.body === "string") {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof req.body === "object" ? (req.body as Record<string, any>) : {};
}

function kvGet(key: string): string {
  if (typeof ether === "undefined" || !ether.kv) return "";
  try {
    const v = ether.kv.get(key);
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function kvPut(key: string, value: string): void {
  if (typeof ether === "undefined" || !ether.kv) return;
  try {
    ether.kv.put(key, value);
  } catch {
    // Ignore KV persistence errors on read-only checks.
  }
}

function getSettings(req?: PluginRequest): PluginSettings {
  let raw: Record<string, unknown> = {};
  if (typeof ether !== "undefined" && ether.settings) {
    try {
      const s = ether.settings.get();
      if (s && typeof s === "object") raw = { ...s };
    } catch {
      raw = {};
    }
  }
  if (req?.settings && typeof req.settings === "object") {
    raw = { ...raw, ...req.settings };
  }
  const boolOr = (v: unknown, def: boolean) => (typeof v === "boolean" ? v : def);
  const pagesRaw = Number(raw.pagesPerSync);
  const maxPagesPerSync = Number.isFinite(pagesRaw) && pagesRaw > 0
    ? Math.max(1, Math.min(250, Math.trunc(pagesRaw)))
    : 150;
  const cat = typeof raw.indexerCategory === "string" && raw.indexerCategory.trim()
    ? raw.indexerCategory.trim()
    : "adult";
  const legacyMainstream = boolOr(raw.mainstreamOnly, true);
  return {
    includeScenes: boolOr(raw.includeScenes, true),
    includeMovies: boolOr(raw.includeMovies, true),
    includeJav: boolOr(raw.includeJav, false),
    includeHentai: boolOr(raw.includeHentai, false),
    hentaiTitles: clampInt(raw.hentaiTitles, 50, 3000, 300),
    hentaiOrder: String(raw.hentaiOrder || "popular") === "newest" ? "newest" : "popular",
    hentaiCategory: typeof raw.hentaiCategory === "string" && raw.hentaiCategory.trim() ? raw.hentaiCategory.trim() : "5070,6000",
    maxPagesPerSync,
    syncMajorNetworks: boolOr(raw.syncMajorNetworks, true),
    extraStudios: stringList(raw.extraStudios),
    includeAllStudiosRecent: boolOr(raw.includeAllStudiosRecent, true),
    sceneDays: clampInt(raw.sceneDays, 1, 3650, 30),
    movieDays: clampInt(raw.movieDays, 1, 3650, 730),
    scenePagesPerNetwork: clampInt(raw.scenePagesPerNetwork, 1, 99, 5),
    moviePagesPerNetwork: clampInt(raw.moviePagesPerNetwork, 1, 99, 2),
    straightOnly: boolOr(raw.straightOnly, true),
    excludeCreatorSites: boolOr(raw.excludeCreatorSites, legacyMainstream),
    excludeVr: boolOr(raw.excludeVr, legacyMainstream),
    requireArtwork: boolOr(raw.requireArtwork, legacyMainstream),
    requirePerformers: boolOr(raw.requirePerformers, legacyMainstream),
    excludeUnreleased: boolOr(raw.excludeUnreleased, true),
    minSceneDurationMinutes: clampInt(raw.minSceneDurationMinutes, 0, 240, legacyMainstream ? 8 : 0),
    excludeStudios: stringList(raw.excludeStudios),
    excludeTags: stringList(raw.excludeTags),
    indexerCategory: cat,
    cachedOnly: boolOr(raw.cachedOnly, false),
  };
}

function clampInt(v: unknown, lo: number, hi: number, def: number): number {
  if (v === undefined || v === null || v === "") return def;
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  const t = Math.trunc(n);
  if (lo > 0 && t <= 0) return def;
  return Math.max(lo, Math.min(hi, t));
}

function stringList(v: unknown): string[] {
  const rawItems: string[] = [];
  if (Array.isArray(v)) {
    for (const item of v) {
      if (typeof item === "string" || typeof item === "number") {
        rawItems.push(String(item));
      }
    }
  } else if (typeof v === "string") {
    for (const part of v.split(/[\n,]+/)) {
      rawItems.push(part);
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of rawItems) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function enabledKinds(settings: PluginSettings): ContentKind[] {
  const out: ContentKind[] = [];
  if (settings.includeScenes) out.push("scene");
  if (settings.includeMovies) out.push("movie");
  if (settings.includeJav) out.push("jav");
  if (settings.includeHentai) out.push("hentai");
  return out;
}

// tpdbKinds are the enabled collections that come from ThePornDB.
function tpdbKinds(settings: PluginSettings): ContentKind[] {
  return enabledKinds(settings).filter((k) => k !== "hentai");
}

function getApiKey(fallbackField?: unknown): string {
  if (typeof ether !== "undefined" && ether.secret) {
    try {
      const secret = String(ether.secret.get("apiKey") || "").trim();
      if (secret) return secret;
    } catch {
      // Fall through to optional test payload fallback.
    }
  }
  if (typeof fallbackField === "string" && fallbackField.trim()) {
    return fallbackField.trim();
  }
  return "";
}

let background = false;

function runInBackground<T>(fn: () => T): T {
  const was = background;
  background = true;
  try {
    return fn();
  } finally {
    background = was;
  }
}

// spendBackgroundRequest counts a background request in the current minute,
// or refuses it once the minute's share is spent.
function spendBackgroundRequest(): void {
  const now = Date.now();
  let win = { start: now, n: 0 };
  try {
    const raw = JSON.parse(kvGet(KV_BACKGROUND_WINDOW) || "null");
    if (raw && now - Number(raw.start) < 60_000) win = { start: Number(raw.start), n: Number(raw.n) || 0 };
  } catch {
    // a malformed window starts a new one
  }
  if (win.n >= BACKGROUND_PER_MINUTE) {
    const sec = Math.max(1, Math.ceil((win.start + 60_000 - now) / 1000));
    throw new TpdbHttpError(429, "Sync is pacing itself to leave ThePornDB requests for search.", sec);
  }
  win.n++;
  kvPut(KV_BACKGROUND_WINDOW, JSON.stringify(win));
}

function cooldownRemainingMs(): number {
  const untilRaw = Number(kvGet(KV_RATELIMIT_UNTIL));
  if (!Number.isFinite(untilRaw) || untilRaw <= 0) return 0;
  const rem = untilRaw - Date.now();
  return rem > 0 ? rem : 0;
}

function parseRetryAfterMs(headers?: Record<string, string>): number {
  if (!headers) return DEFAULT_COOLDOWN_MS;
  let value = "";
  for (const k of Object.keys(headers)) {
    if (k.toLowerCase() === "retry-after") {
      value = String(headers[k] || "").trim();
      break;
    }
  }
  if (!value) return DEFAULT_COOLDOWN_MS;
  if (/^\d+$/.test(value)) {
    const sec = Number(value);
    return Math.max(1000, Math.min(MAX_COOLDOWN_MS, sec * 1000));
  }
  const parsed = Date.parse(value);
  if (Number.isFinite(parsed)) {
    const delta = parsed - Date.now();
    if (delta <= 0) return 1000;
    return Math.max(1000, Math.min(MAX_COOLDOWN_MS, delta));
  }
  return DEFAULT_COOLDOWN_MS;
}

class TpdbHttpError extends Error {
  status: number;
  retryAfterSec: number;
  upstreamStatus: number;
  constructor(status: number, message: string, retryAfterSec = 0, upstreamStatus = 0) {
    super(message);
    this.status = status;
    this.retryAfterSec = retryAfterSec;
    this.upstreamStatus = upstreamStatus || status;
  }
}

// tpdbErrorReason keeps the reason ThePornDB gives with a refused request
// (a Laravel validation body: {"message": ..., "errors": {field: [..]}}), so
// the error names the rejected parameter instead of only the status.
function tpdbErrorReason(body: unknown): string {
  if (typeof body !== "string" || !body.trim()) return "";
  let doc: any;
  try {
    doc = JSON.parse(body);
  } catch {
    return "";
  }
  const parts: string[] = [];
  if (doc?.errors && typeof doc.errors === "object") {
    for (const [field, msgs] of Object.entries(doc.errors)) {
      const first = Array.isArray(msgs) ? msgs[0] : msgs;
      parts.push(`${field}: ${String(first ?? "").slice(0, 120)}`);
      if (parts.length >= 3) break;
    }
  }
  if (parts.length === 0 && typeof doc?.message === "string") parts.push(doc.message.slice(0, 200));
  return parts.join("; ");
}

function tpdbGet(pathWithQuery: string, apiKey: string): any {
  if (!apiKey) {
    throw new TpdbHttpError(401, "Add a personal API token from ThePornDB in plugin setup.");
  }
  const coolingMs = cooldownRemainingMs();
  if (coolingMs > 0) {
    const sec = Math.max(1, Math.ceil(coolingMs / 1000));
    throw new TpdbHttpError(429, "ThePornDB rate limit is cooling down. Retry shortly.", sec);
  }
  if (background) spendBackgroundRequest();
  kvPut(KV_RATELIMIT_LAST, String(Date.now()));
  // A brief network blip should not fail a long sync: retry twice.
  let resp: any;
  for (let attempt = 0; ; attempt++) {
    try {
      resp = ether.http.fetch({
        method: "GET",
        url: TPDB_BASE + pathWithQuery,
        headers: {
          Authorization: "Bearer " + apiKey,
          Accept: "application/json",
          "User-Agent": "Ether/TPDB",
        },
        timeoutMs: 15000,
      });
      const st = Number(resp?.status || 0);
      if (st >= 500 && attempt < 2) continue;
      break;
    } catch (err) {
      if (attempt >= 2) throw err;
    }
  }
  const status = Number(resp?.status || 0);
  if (status === 429) {
    const waitMs = parseRetryAfterMs(resp?.headers);
    kvPut(KV_RATELIMIT_UNTIL, String(Date.now() + waitMs));
    const sec = Math.max(1, Math.ceil(waitMs / 1000));
    throw new TpdbHttpError(429, "ThePornDB rate limit reached. Cooling down before retrying.", sec);
  }
  if (status === 401 || status === 403) {
    throw new TpdbHttpError(401, "ThePornDB rejected the configured API token.");
  }
  if (status === 404) {
    throw new TpdbHttpError(404, "Requested record was not found on ThePornDB.");
  }
  if (status < 200 || status >= 300) {
    const why = tpdbErrorReason(resp?.body);
    throw new TpdbHttpError(502, `ThePornDB returned HTTP ${status}${why ? `: ${why}` : "."}`, 0, status);
  }
  const text = typeof resp?.body === "string" ? resp.body : "";
  try {
    return JSON.parse(text || "{}");
  } catch {
    throw new TpdbHttpError(502, "ThePornDB returned malformed JSON.");
  }
}

function scalarString(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function clip(s: string, max: number): string {
  const trimmed = s.trim();
  if (trimmed.length <= max) return trimmed;
  return Array.from(trimmed).slice(0, max).join("");
}

function validTpdbId(id: string): boolean {
  return VALID_ID_RE.test(id.trim());
}

function safeHttpsImageUrl(raw: unknown): string {
  const value = scalarString(raw);
  if (!value || value.length > 4096) return "";
  const match = /^https:\/\/([^/?#@\s]+)(\/[^#\s]*)?$/i.exec(value);
  if (!match) return "";
  const host = match[1];
  if (!host || host.includes("@")) return "";
  const pathAndQuery = match[2] || "";
  const qIdx = pathAndQuery.indexOf("?");
  if (qIdx >= 0) {
    const query = pathAndQuery.slice(qIdx + 1);
    for (const part of query.split("&")) {
      if (!part) continue;
      const eq = part.indexOf("=");
      const key = decodeURIComponent(eq >= 0 ? part.slice(0, eq) : part).toLowerCase();
      if (UNSAFE_QUERY_KEYS.has(key)) return "";
    }
  }
  return value;
}

function pickImageSlot(slot: unknown): string {
  if (!slot) return "";
  if (typeof slot === "string") return safeHttpsImageUrl(slot);
  if (typeof slot === "object") {
    const o = slot as Record<string, unknown>;
    for (const k of ["full", "large", "medium", "small", "url"]) {
      const u = safeHttpsImageUrl(o[k]);
      if (u) return u;
    }
  }
  return "";
}

function firstSafeImage(...candidates: unknown[]): string {
  for (const c of candidates) {
    const u = pickImageSlot(c);
    if (u) return u;
  }
  return "";
}

function parseReleaseDate(raw: unknown): { released: number; year: number; date: string } {
  const text = scalarString(raw);
  if (!text) return { released: 0, year: 0, date: "" };
  const datePrefix = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (datePrefix) {
    const isoDay = `${datePrefix[1]}-${datePrefix[2]}-${datePrefix[3]}`;
    const ms = Date.parse(isoDay + "T00:00:00Z");
    if (Number.isFinite(ms)) {
      const d = new Date(ms);
      if (d.toISOString().slice(0, 10) === isoDay) {
        return { released: Math.floor(ms / 1000), year: d.getUTCFullYear(), date: isoDay };
      }
    }
  }
  const ms = Date.parse(text);
  if (Number.isFinite(ms)) {
    const d = new Date(ms);
    return {
      released: Math.floor(ms / 1000),
      year: d.getUTCFullYear(),
      date: d.toISOString().slice(0, 10),
    };
  }
  return { released: 0, year: 0, date: "" };
}

function appendUniqueCaseInsensitive(list: string[], value: string): void {
  if (!value) return;
  const lower = value.toLowerCase();
  for (const existing of list) {
    if (existing.toLowerCase() === lower) return;
  }
  list.push(value);
}

function personPortrait(p: Record<string, any> | undefined): string {
  if (!p || typeof p !== "object") return "";
  const direct = firstSafeImage(p.image, p.thumbnail, p.face);
  if (direct) return direct;
  if (Array.isArray(p.posters)) {
    for (let i = 0; i < Math.min(p.posters.length, 20); i++) {
      const u = firstSafeImage(p.posters[i]);
      if (u) return u;
    }
  }
  return "";
}

function extractPeople(rows: unknown): Array<{ name: string; thumb?: string }> {
  if (!Array.isArray(rows)) return [];
  const out: Array<{ name: string; thumb?: string }> = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.min(rows.length, 100); i++) {
    const p = rows[i];
    if (!p || typeof p !== "object") continue;
    const name = clip(scalarString((p as any).name), 500);
    if (!name) continue;
    const rawId = scalarString((p as any).id);
    const dedupeKey = (validTpdbId(rawId) ? rawId : "") + "\0" + name.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const thumb = personPortrait(p as any) || personPortrait((p as any).parent);
    out.push(thumb ? { name, thumb } : { name });
  }
  return out;
}

function fnv1aHex(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

function normalizeRecord(kind: ContentKind, rec: Record<string, any>): Record<string, any> | null {
  if (!rec || typeof rec !== "object" || barredRecord(rec)) return null;
  const rawId = scalarString(rec.id || rec._id || rec.uuid);
  const title = clip(scalarString(rec.title), 1000);
  if (!validTpdbId(rawId) || !title) return null;

  const rawType = scalarString(rec.type).toLowerCase();
  if (rawType) {
    const mapped = rawType === "scenes" ? "scene" : rawType === "movies" ? "movie" : rawType;
    if (mapped !== kind) return null;
  }

  const { released, year, date } = parseReleaseDate(rec.date);
  const summary = clip(scalarString(rec.description), 20000);
  const externalId = clip(scalarString(rec.external_id), 256);
  const sku = clip(scalarString(rec.sku), 256) || (kind === "jav" ? javCode(externalId, title) : "");

  const ratingNum = Number(rec.rating);
  const rating = Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 10 ? ratingNum : 0;

  const durationNum = Number(rec.duration);
  const duration = Number.isFinite(durationNum) && durationNum > 0 && durationNum <= 7 * 86400
    ? Math.round(durationNum)
    : 0;

  let poster = firstSafeImage(
    rec.posters,
    rec.poster,
    rec.poster_image,
    rec.background,
    rec.image,
    rec.media?.url,
  );
  const backdrop = firstSafeImage(
    rec.background_back,
    rec.background,
    rec.back_image,
    rec.image,
  );
  if (!poster && backdrop) poster = backdrop;

  const studios: string[] = [];
  let primarySite = "";
  if (rec.site && typeof rec.site === "object") {
    primarySite = clip(scalarString(rec.site.name), 500);
    for (const s of [rec.site, rec.site.parent, rec.site.network]) {
      if (s && typeof s === "object") {
        appendUniqueCaseInsensitive(studios, clip(scalarString(s.name), 500));
      }
    }
  }

  const performers = extractPeople(rec.performers);
  const directors = extractPeople(rec.directors);

  const tags: string[] = [];
  if (Array.isArray(rec.tags)) {
    for (let i = 0; i < Math.min(rec.tags.length, 100); i++) {
      const t = rec.tags[i];
      const name = clip(scalarString(typeof t === "string" ? t : t?.name), 200);
      appendUniqueCaseInsensitive(tags, name);
    }
  }

  const aliases: string[] = [];
  if (Array.isArray(rec.aliases)) {
    for (let i = 0; i < Math.min(rec.aliases.length, 50); i++) {
      appendUniqueCaseInsensitive(aliases, clip(scalarString(rec.aliases[i]), 1000));
    }
  }

  const art: Array<{ role: string; url: string }> = [];
  if (poster) art.push({ role: "poster", url: poster });
  if (backdrop) art.push({ role: "backdrop", url: backdrop });

  const fields: Record<string, unknown> = {
    content_type: kind,
  };
  if (date) fields.release_date = date;
  if (studios.length > 0) fields.studios = studios;
  if (performers.length > 0) fields.performers = performers;
  if (directors.length > 0) fields.directors = directors;
  if (tags.length > 0) fields.tags = tags;
  if (sku) fields.sku = sku;
  if (primarySite) fields.site = primarySite;
  if (duration > 0) fields.duration = duration;

  const externalRef: Record<string, string> = {
    tpdb: `${kind}:${rawId}`,
  };
  if (sku) externalRef.sku = sku;

  const updatedStamp = scalarString(rec.updated_at || rec.updated || "");
  const etag = fnv1aHex(`${kind}:${rawId}|${updatedStamp}|${title}|${date}|${sku}|${poster}`);

  const item: Record<string, any> = {
    id: `${kind}_${rawId}`,
    level: "video",
    playable: true,
    title,
    etag,
    externalIds: externalRef,
    fields,
    hints: {
      kind,
      tpdbId: rawId,
      sku,
      externalId,
      site: primarySite,
      date,
      aliases,
      performers: performers.map((p) => p.name),
    },
  };
  if (summary) item.summary = summary;
  if (year > 0) item.year = year;
  if (released > 0) item.released = released;
  if (rating > 0) item.rating = rating;
  if (art.length > 0) item.art = art;

  return item;
}

function parseItemId(raw: string): { kind: ContentKind; uuid: string } | null {
  const trimmed = decodeURIComponent(String(raw || "")).trim();
  if (!trimmed) return null;
  const sep = trimmed.indexOf("_") > 0 ? trimmed.indexOf("_") : trimmed.indexOf(":");
  if (sep > 0) {
    const prefix = trimmed.slice(0, sep).toLowerCase();
    const rest = trimmed.slice(sep + 1).trim();
    if ((prefix === "scene" || prefix === "movie" || prefix === "jav" || prefix === "hentai") && validTpdbId(rest)) {
      return { kind: prefix, uuid: rest };
    }
    return null;
  }
  if (validTpdbId(trimmed)) {
    return { kind: "scene", uuid: trimmed };
  }
  return null;
}

function encodeCursor(obj: Record<string, unknown>): string {
  return JSON.stringify(obj);
}

function decodeCursor<T extends Record<string, any>>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? { ...fallback, ...parsed } : fallback;
  } catch {
    return fallback;
  }
}

function extractLastPage(doc: any): number {
  const lp = Number(doc?.meta?.last_page ?? doc?.last_page ?? 0);
  return Number.isFinite(lp) && lp > 0 ? Math.trunc(lp) : 0;
}


// Fan, clip-store and cam platforms. TPDB names their creator sites
// "<Platform>: <creator>", so the site, its parent and its network are all
// checked. Everything else (studios with a real catalogue) counts as mainstream.
const NON_MAINSTREAM = /\b(i\s*want\s*clips|your\s*vids|amateurs?|homemade|only\s*fans|onlyfans|fansly|many\s*vids|manyvids|clips\s*4\s*sale|clips4sale|iwant\s*clips|iwantclips|loyal\s*fans|loyalfans|just\s*for\s*fans|justfor\.?fans|fan\s*centro|fancentro|admireme|patreon|modelhub|model\s*centro|modelcentro|ap\s*clips|apclips|niteflirt|chaturbate|myfreecams|camsoda|stripchat|bongacams|xvideos|xhamster|pornhub|fanvue|fantrie|frisk|unlockd|4based|avn\s*stars|mym\.fans|pocket\s*stars|clipvia|faphouse|xvideos\s*red)\b/i;

// Straight only: no gay, bisexual-male or trans scenes, studios or performers.
const NOT_STRAIGHT_TAG = /\b(gay|male on male|bisexual male|bi male|bisexual|trans|transgender|transsexual|shemale|ts|tgirl|t-girl|ladyboy|futanari|femboy|sissy|crossdress(ing|er)?|twink|bear|jock|daddy \/ son|gay porn)\b/i;
const NOT_STRAIGHT_SITE = /\b(gay|men|boys?|twinks?|bareback|raw\s*fuck\s*club|asg\s*max|dick\s*wadd|treasure\s*island|men\.com|sean\s*cody|seancody|bel\s*ami|belami|helix|corbin\s*fisher|cockyboys|next\s*door\s*(buddies|male|studios|world|ebony|twink)|falcon|raging\s*stallion|hot\s*house|lucas\s*entertainment|men\s*at\s*play|men\s*of\s*montreal|str8|bromo|bound\s*gods|kink\s*men|nakedsword|titan\s*men|treasure\s*island|dominic\s*ford|randy\s*blue|chaosmen|active\s*duty|mennetwork|trans|ts\s|tsseduction|ts\s*seduction|grooby|shemale|tgirl|ladyboy|transangels|trans500|transsensual|trans\s*erotica|tranny|bigstr|twistys\s*trans|sissy|femboy|bimale|bi\s*sex)/i;

function performerGender(p: any): string {
  const g = p?.extra?.gender ?? p?.extras?.gender ?? p?.parent?.extras?.gender ?? p?.parent?.extra?.gender ?? p?.gender ?? "";
  return String(g || "").toLowerCase();
}

function isStraight(row: Record<string, any>): boolean {
  if (NOT_STRAIGHT_SITE.test(siteNames(row))) return false;
  if (NOT_STRAIGHT_TAG.test(String(row?.title || ""))) return false;
  if (Array.isArray(row.tags)) {
    for (const t of row.tags) {
      const name = typeof t === "string" ? t : t?.name;
      if (name && NOT_STRAIGHT_TAG.test(String(name))) return false;
    }
  }
  const performers = Array.isArray(row.performers) ? row.performers : [];
  let female = 0;
  let male = 0;
  for (const p of performers) {
    const g = performerGender(p);
    if (!g) continue;
    if (/trans|shemale|non|intersex|futa/.test(g)) return false;
    if (g.startsWith("f")) female++;
    else if (g.startsWith("m")) male++;
  }
  // All-male casts are gay scenes even without a tag.
  if (male > 0 && female === 0 && male === performers.length) return false;
  return true;
}

function siteNames(row: Record<string, any>): string {
  const out: string[] = [];
  const site = row?.site;
  if (site && typeof site === "object") {
    for (const s of [site, site.parent, site.network]) {
      if (s && typeof s === "object" && s.name) out.push(String(s.name));
    }
  }
  return out.join(" | ");
}

function todayISO(offsetDays = 0): string {
  return new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesExcludedTag(row: Record<string, any>, excludedTags: string[]): boolean {
  if (excludedTags.length === 0) return false;
  const tagNames: string[] = [];
  if (Array.isArray(row.tags)) {
    for (const t of row.tags) {
      const name = typeof t === "string" ? t : t?.name;
      if (name) tagNames.push(String(name).trim().toLowerCase());
    }
  }
  const title = String(row?.title || "");
  for (const raw of excludedTags) {
    const needle = raw.toLowerCase();
    if (!needle) continue;
    for (const tn of tagNames) {
      if (tn === needle) return true;
    }
    const re = new RegExp(`\\b${escapeRegExp(needle)}\\b`, "i");
    if (re.test(title)) return true;
    for (const tn of tagNames) {
      if (re.test(tn)) return true;
    }
  }
  return false;
}

function isVrRecord(row: Record<string, any>, sites: string): boolean {
  if (/\bvr\b|virtual reality/i.test(sites)) return true;
  if (Array.isArray(row.tags)) {
    for (const t of row.tags) {
      const name = String(typeof t === "string" ? t : t?.name || "").trim().toLowerCase();
      if (name === "vr" || name === "virtual reality") return true;
    }
  }
  return false;
}

// keepRecord applies all user-configurable sync content filters.
function keepRecord(kind: ContentKind, row: Record<string, any>, settings: PluginSettings): boolean {
  if (settings.excludeUnreleased) {
    const date = typeof row?.date === "string" ? row.date.slice(0, 10) : "";
    if (date && date > todayISO(1)) return false;
  }
  if (settings.straightOnly && !isStraight(row)) return false;
  if (settings.requireArtwork) {
    if (!firstSafeImage(row.posters, row.poster, row.poster_image, row.background, row.image)) return false;
  }
  const sites = siteNames(row);
  if (settings.excludeCreatorSites) {
    // Clip platforms list each creator as "<Platform>: <creator>".
    if (sites.includes(": ") || NON_MAINSTREAM.test(sites)) return false;
  }
  if (settings.excludeVr && isVrRecord(row, sites)) return false;
  if (kind === "scene") {
    if (settings.requirePerformers && (!Array.isArray(row.performers) || row.performers.length === 0)) return false;
    if (settings.minSceneDurationMinutes > 0) {
      const dur = Number(row.duration);
      if (Number.isFinite(dur) && dur > 0 && dur < settings.minSceneDurationMinutes * 60) return false;
    }
  }
  if (settings.excludeStudios.length > 0 && sites) {
    const sitesLower = sites.toLowerCase();
    for (const studio of settings.excludeStudios) {
      if (sitesLower.includes(studio.toLowerCase())) return false;
    }
  }
  if (settings.excludeTags.length > 0 && matchesExcludedTag(row, settings.excludeTags)) return false;
  return true;
}

// The big studio networks whose releases actually reach indexers. Each is
// read with ThePornDB's own site filter (the network and every site under
// it), newest first, so a sync never pages through the long tail.
const NETWORKS = [
  "Vixen Media Group", "Brazzers", "Reality Kings", "Mofos", "Digital Playground", "Babes", "Twistys",
  "Fake Hub", "Sexy Hub", "Naughty America", "Bang Bros", "Team Skeet", "Nubiles", "Porn Pros",
  "Evil Angel", "Jules Jordan", "Elegant Angel", "Manuel Ferrara", "Adult Time", "Girlsway", "Pure Taboo",
  "21Sextury", "New Sensations", "Hustler", "Wicked", "Penthouse", "Private", "Dorcel", "Lets Doe It",
  "DDF Network", "Score Pass", "Spizoo", "Hard X", "ArchAngel", "Lethal Pass", "Devil's Film", "X-Art",
  "Bellesa", "Passion HD", "Tiny4K", "Cum4K", "Exotic4K", "Lubed", "Holed", "POVD", "Pure Mature",
  "Fantasy HD", "Dane Jones", "Lesbea", "Massage Rooms", "Hands On Hardcore", "Dogfart Network",
  "Zero Tolerance", "Sweet Sinner", "Mile High", "Jacquie et Michel", "My Family Pies", "Family Strokes",
  "Spyfam", "Mylf", "Sis Loves Me", "Club Seventeen", "Teen Mega World", "Blacked", "Tushy", "Deeper",
];

function configuredNetworks(settings: PluginSettings): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  if (settings.syncMajorNetworks) {
    for (const n of NETWORKS) add(n);
  }
  for (const extra of settings.extraStudios) add(extra);
  return out;
}

// inConfiguredNetworks keeps new releases from /changes within the configured
// studio networks when "all studios recent" is disabled.
function inConfiguredNetworks(row: Record<string, any>, settings: PluginSettings): boolean {
  const names = siteNames(row).toLowerCase();
  const nets = configuredNetworks(settings);
  return nets.some((n) => names.includes(n.toLowerCase()));
}

function siteIdFor(name: string, apiKey: string): number {
  const cacheKey = "tpdb:site:" + name.toLowerCase();
  const cached = kvGet(cacheKey);
  if (cached) return Number(cached) || 0;
  let id = 0;
  try {
    const doc = tpdbGet(`/sites?q=${encodeURIComponent(name)}&per_page=10`, apiKey);
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    const want = name.toLowerCase();
    const exact = rows.find((r: any) => String(r?.name || "").toLowerCase() === want);
    const pick = exact || rows[0];
    id = Number(pick?.id) || 0;
  } catch (err: any) {
    if (err && Number(err.status) === 429) throw err;
  }
  kvPut(cacheKey, String(id || -1));
  return id;
}

function handleBrowse(body: Record<string, any>, settings: PluginSettings) {
  const apiKey = getApiKey();
  const networks = configuredNetworks(settings);
  // ThePornDB collections need its token and something to walk; hentai needs neither.
  const tpdbReady = Boolean(apiKey) && (networks.length > 0 || settings.includeAllStudiosRecent);
  const kinds = enabledKinds(settings).filter((k) => k === "hentai" || tpdbReady);
  if (kinds.length === 0) {
    return jsonResponse(200, { items: [] });
  }
  const limit = Math.max(1, Math.min(500, Number(body.limit || 200)));
  // Two passes per kind: configured studio networks in depth (ThePornDB's site
  // filter), then optionally every studio's newest titles over the day window.
  const defaultPhase = networks.length > 0 ? "net" : "all";
  const cur = decodeCursor(body.cursor, { k: 0, phase: defaultPhase, n: 0, page: 1, ceil: "" });
  let k = Math.max(0, Math.trunc(Number(cur.k) || 0));
  let phase = cur.phase === "all" ? "all" : "net";
  if (phase === "net" && networks.length === 0) phase = "all";
  let n = Math.max(0, Math.trunc(Number(cur.n) || 0));
  let page = Math.max(1, Math.trunc(Number(cur.page) || 1));
  let ceil = typeof cur.ceil === "string" ? cur.ceil : "";

  const out: Record<string, any>[] = [];
  let fetches = 0;
  const nextKind = () => {
    k++;
    phase = networks.length > 0 ? "net" : "all";
    n = 0;
    page = 1;
    ceil = "";
  };
  const advanceNetwork = () => {
    n++;
    page = 1;
    if (n >= networks.length) {
      if (settings.includeAllStudiosRecent) {
        phase = "all";
        n = 0;
      } else {
        nextKind();
      }
    }
  };

  while (k < kinds.length && out.length < limit && fetches < 25) {
    const kind = kinds[k];
    if (kind === "hentai") {
      // One AniList page is 50 titles, a few episodes each: leave room under the limit.
      if (out.length > 0 && out.length + 150 > limit) break;
      const maxPages = Math.max(1, Math.ceil(settings.hentaiTitles / 50));
      const res = hentaiBrowsePage(page, settings.hentaiOrder);
      fetches++;
      for (const m of res.media) out.push(...hentaiEpisodeItems(m));
      if (!res.hasNext || page >= maxPages || res.media.length === 0) {
        kvPut(KV_HENTAI_SEEDED, `${settings.hentaiOrder}:${settings.hentaiTitles}`);
        nextKind();
      } else page++;
      continue;
    }
    if (phase === "net") {
      if (n >= networks.length) {
        if (settings.includeAllStudiosRecent) {
          phase = "all";
          n = 0;
          page = 1;
        } else {
          nextKind();
        }
        continue;
      }
      const pages = kind === "scene" ? settings.scenePagesPerNetwork : settings.moviePagesPerNetwork;
      if (page > pages) {
        advanceNetwork();
        continue;
      }
      const siteId = siteIdFor(networks[n], apiKey);
      fetches++;
      if (siteId <= 0) {
        advanceNetwork();
        continue;
      }
      const doc = tpdbGet(
        `/${COLLECTIONS[kind]}?site_id=${siteId}&site_operation=${encodeURIComponent("Site/Parent")}&orderBy=recently_released&page=${page}&per_page=${BROWSE_PER_PAGE}`,
        apiKey,
      );
      fetches++;
      const rows = Array.isArray(doc?.data) ? doc.data : [];
      for (const row of rows) {
        if (!keepRecord(kind, row, settings)) continue;
        const item = normalizeRecord(kind, row);
        if (item) out.push(item);
      }
      const lastPage = extractLastPage(doc);
      if (rows.length < BROWSE_PER_PAGE || (lastPage > 0 && page >= lastPage)) advanceNetwork();
      else page++;
      continue;
    }
    if (!settings.includeAllStudiosRecent) {
      nextKind();
      continue;
    }
    // phase "all": newest titles from every studio within the day window.
    const floor = todayISO(-(kind === "scene" ? settings.sceneDays : settings.movieDays));
    // ThePornDB stops a query at 10,000 rows, so a long window continues
    // with releases on or before the oldest date reached so far.
    const windowArgs = ceil ? `&date=${ceil}&date_operation=${encodeURIComponent("<=")}` : "";
    const doc = tpdbGet(
      `/${COLLECTIONS[kind]}?orderBy=recently_released&page=${page}&per_page=${BROWSE_PER_PAGE}${windowArgs}`,
      apiKey,
    );
    fetches++;
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    let pageOldest = "";
    for (const row of rows) {
      const d = typeof row?.date === "string" ? row.date.slice(0, 10) : "";
      if (d && (!pageOldest || d < pageOldest)) pageOldest = d;
      if (d && d < floor) continue;
      if (!keepRecord(kind, row, settings)) continue;
      const item = normalizeRecord(kind, row);
      if (item) out.push(item);
    }
    const lastPage = extractLastPage(doc);
    if (rows.length < BROWSE_PER_PAGE || (lastPage > 0 && page >= lastPage) || (pageOldest && pageOldest < floor)) {
      nextKind();
    } else if (page >= 99) {
      if (!pageOldest || pageOldest === ceil) nextKind();
      else {
        ceil = pageOldest;
        page = 1;
      }
    } else {
      page++;
    }
  }

  const hasMore = k < kinds.length;
  if (out.length > 0) {
    kvPut(KV_LAST_BROWSE_ITEM, JSON.stringify(out[out.length - 1]));
  } else if (hasMore) {
    // Ether ends a walk on an empty page, so re-send the last item instead.
    try {
      const last = JSON.parse(kvGet(KV_LAST_BROWSE_ITEM) || "null");
      if (last && typeof last === "object") out.push(last);
    } catch {
      // nothing to re-send
    }
  }
  return jsonResponse(200, hasMore ? { items: out, nextCursor: encodeCursor({ k, phase, n, page, ceil }) } : { items: out });
}

// ---------------------------------------------------------------------------
// Exact lookups typed into search: links, UUIDs and the plugin's own item ids
// ---------------------------------------------------------------------------

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TPDB_LINK_RE =
  /^(?:https?:\/\/)?(?:www\.|api\.)?theporndb\.net\/(scenes|movies|jav|performers|performer-sites|sites|networks|directors)\/([^\/?#\s]+)(\/[^?#\s]*)?(?:[?#].*)?$/i;
const ANILIST_LINK_RE = /^(?:https?:\/\/)?(?:www\.)?anilist\.co\/anime\/(\d{1,9})(?:[\/?#].*)?$/i;
const MAL_LINK_RE = /^(?:https?:\/\/)?(?:www\.)?myanimelist\.net\/anime\/(\d{1,9})(?:[\/?#].*)?$/i;
const OWN_ID_RE = /^(scene|movie|jav)_([a-z0-9][a-z0-9-]{1,127})$/i;
const OWN_HENTAI_ID_RE = /^hentai_(\d{1,9})(?:-(\d{1,5}))?$/i;
const OWN_ENTITY_RE = /^(performer|site|director)_([a-z0-9][a-z0-9-]{0,127})$/i;
const BARE_NUMBER_RE = /^\d{5,9}$/;
const SCENE_HASH_RE = /^[0-9a-f]{16}$/i;
const JAV_CODE_RE = /^([a-z]{2,6})(-?)(\d{2,6})([a-z]?)$/i;
const RELEASE_DATE_RE = /(?:^|[\s._-])(?:\d{4}|\d{2})[._-]\d{2}[._-]\d{2}(?:$|[\s._-])/;
const OTHER_LINK_RE = /^(?:https?:\/\/|www\.)[^\s\/]+\.[^\s\/]+(?:\/\S*)?$/i;

export type SearchLookup =
  | { source: "tpdb"; kind: ContentKind; id: string; slug: boolean }
  | { source: "anilist"; mediaId: number; episode: number }
  | { source: "mal"; malId: number }
  | { source: "performer"; id: string; bare: boolean }
  | { source: "performerSite"; id: string }
  | { source: "site"; id: string }
  | { source: "director"; id: string }
  | { source: "hash"; hash: string }
  | { source: "sku"; code: string }
  | { source: "parse"; text: string }
  | { source: "url"; url: string };

function isSlugId(id: string): boolean {
  return !UUID_RE.test(id) && !/^\d+$/.test(id);
}

// parseSearchLookup recognises a search query that names something exact:
//   https://theporndb.net/scenes/<slug-or-uuid> (also /movies/, /jav/; www.,
//     api. and http:// accepted; a query string or fragment is ignored),
//   https://theporndb.net/performers/<id-uuid-or-slug> (also /performer-sites/,
//     /sites/, /networks/ and /directors/; trailing parts such as /scenes are
//     ignored),
//   a bare ThePornDB UUID (taken as a scene),
//   a bare number of 5 to 9 digits (taken as a performer's numeric id: that
//     is what people copy from a performer page, while titles are pasted as
//     links or scene_<id>; shorter numbers are years, resolutions or title
//     words, so they stay text; a number that is no performer falls back to
//     the text search),
//   scene_<id>, movie_<id>, jav_<id>, performer_<id>, site_<id>,
//     director_<id> and hentai_<anilistId>[-<episode>],
//   https://anilist.co/anime/<id> and https://myanimelist.net/anime/<id>,
//   a 16 character hex scene hash (OSHASH or PHASH),
//   a JAV product code such as ABP-123 or ABP123,
//   a release or file name with a date or three dot-separated parts
//     (ThePornDB's own parser reads it),
//   any other web link (ThePornDB matches it against each title's studio page).
// Anything else returns null and is searched as free text.
export function parseSearchLookup(raw: string): SearchLookup | null {
  const q = String(raw || "").trim();
  if (!q || q.length > 400) return null;
  if (/\s/.test(q)) {
    return RELEASE_DATE_RE.test(q) && /[a-z]/i.test(q) ? { source: "parse", text: q } : null;
  }
  let m = TPDB_LINK_RE.exec(q);
  if (m) {
    const section = m[1].toLowerCase();
    let id = m[2];
    try {
      id = decodeURIComponent(id);
    } catch {
      return null;
    }
    if (!/^[a-z0-9][a-z0-9-]{0,127}$/i.test(id)) return null;
    if (section === "performers") return { source: "performer", id, bare: false };
    if (section === "performer-sites") return { source: "performerSite", id };
    if (section === "sites" || section === "networks") return { source: "site", id };
    if (section === "directors") return { source: "director", id };
    if ((m[3] && m[3] !== "/") || !validTpdbId(id)) return null;
    const kind: ContentKind = section === "scenes" ? "scene" : section === "movies" ? "movie" : "jav";
    return { source: "tpdb", kind, id, slug: isSlugId(id) };
  }
  m = ANILIST_LINK_RE.exec(q);
  if (m) return { source: "anilist", mediaId: Number(m[1]), episode: 0 };
  m = MAL_LINK_RE.exec(q);
  if (m) return { source: "mal", malId: Number(m[1]) };
  m = OWN_HENTAI_ID_RE.exec(q);
  if (m) return { source: "anilist", mediaId: Number(m[1]), episode: m[2] ? Number(m[2]) : 0 };
  m = OWN_ID_RE.exec(q);
  if (m) return { source: "tpdb", kind: m[1].toLowerCase() as ContentKind, id: m[2], slug: false };
  m = OWN_ENTITY_RE.exec(q);
  if (m) {
    const which = m[1].toLowerCase();
    if (which === "performer") return { source: "performer", id: m[2], bare: false };
    return which === "site" ? { source: "site", id: m[2] } : { source: "director", id: m[2] };
  }
  if (UUID_RE.test(q)) return { source: "tpdb", kind: "scene", id: q, slug: false };
  if (BARE_NUMBER_RE.test(q)) return { source: "performer", id: String(Number(q)), bare: true };
  if (SCENE_HASH_RE.test(q)) return { source: "hash", hash: q.toLowerCase() };
  m = JAV_CODE_RE.exec(q);
  if (m && (m[2] === "-" || m[3].length >= 3)) {
    return { source: "sku", code: `${m[1]}-${m[3]}${m[4]}`.toUpperCase() };
  }
  if (OTHER_LINK_RE.test(q)) {
    if (/^(?:https?:\/\/)?(?:[^\/]*\.)?(?:theporndb\.net|anilist\.co|myanimelist\.net)(?:[\/?#]|$)/i.test(q)) return null;
    return { source: "url", url: /^https?:\/\//i.test(q) ? q : "https://" + q };
  }
  if (RELEASE_DATE_RE.test(q) && /[a-z]/i.test(q)) return { source: "parse", text: q };
  const parts = q.split(/[._]+/).filter(Boolean);
  if (parts.length >= 3 && /[a-z]/i.test(q) && !/[\/@:]/.test(q)) return { source: "parse", text: q };
  return null;
}

// What a performer, studio site or director looks like once resolved: enough
// to filter ThePornDB's lists by it and to check each row really credits it.
type TpdbEntity = { num: number; uuid: string; names: string[] };

function entityFrom(rec: any, extraNames: unknown[] = []): TpdbEntity | null {
  if (!rec || typeof rec !== "object") return null;
  const num = Number(rec._id ?? (typeof rec.id === "number" ? rec.id : NaN));
  const uuid = typeof rec.id === "string" && UUID_RE.test(rec.id) ? rec.id.toLowerCase() : typeof rec.uuid === "string" ? rec.uuid.toLowerCase() : "";
  const names: string[] = [];
  for (const n of [rec.name, rec.full_name, ...extraNames]) {
    const s = scalarString(n).toLowerCase();
    if (s && !names.includes(s)) names.push(s);
  }
  if (!(num > 0) && !uuid) return null;
  return { num: num > 0 ? Math.trunc(num) : 0, uuid, names };
}

function personMatches(p: any, who: TpdbEntity): boolean {
  if (!p || typeof p !== "object") return false;
  for (const x of [p, p.parent]) {
    if (!x || typeof x !== "object") continue;
    if (who.uuid && String(x.id || "").toLowerCase() === who.uuid) return true;
    if (who.num > 0 && Number(x._id ?? x.id) === who.num) return true;
    const name = scalarString(x.name).toLowerCase();
    if (name && who.names.includes(name)) return true;
  }
  return false;
}

// credits says whether a row lists the person. A row with no cast list at
// all is trusted to ThePornDB's own filter.
function credits(row: any, field: "performers" | "directors", who: TpdbEntity): boolean {
  const cast = row?.[field];
  if (!Array.isArray(cast)) return true;
  return cast.some((p: any) => personMatches(p, who));
}

function onSite(row: any, site: TpdbEntity): boolean {
  const ids: number[] = [Number(row?.site_id)];
  const s = row?.site;
  if (!s || typeof s !== "object") return Number.isFinite(ids[0]) ? ids[0] === site.num : true;
  ids.push(Number(s.id), Number(s.parent_id), Number(s.network_id), Number(s.parent?.id), Number(s.network?.id));
  if (ids.includes(site.num)) return true;
  return [s.name, s.parent?.name, s.network?.name].some((n) => site.names.includes(scalarString(n).toLowerCase()));
}

function fetchRecord(path: string, apiKey: string): any | null {
  try {
    const doc = tpdbGet(path, apiKey);
    const rec = doc?.data && typeof doc.data === "object" && !Array.isArray(doc.data) ? doc.data : null;
    return rec;
  } catch (err) {
    if (err instanceof TpdbHttpError && err.status === 404) return null;
    throw err;
  }
}

// tpdbList reads a filtered list; a 404 for a filter means no titles.
function tpdbList(path: string, apiKey: string): any {
  try {
    return tpdbGet(path, apiKey);
  } catch (err) {
    if (err instanceof TpdbHttpError && err.status === 404) return { data: [] };
    throw err;
  }
}

function resolvePerformer(id: string, apiKey: string): TpdbEntity | null {
  const rec = fetchRecord(`/performers/${encodeURIComponent(id)}`, apiKey);
  return rec ? entityFrom(rec, Array.isArray(rec.aliases) ? rec.aliases.slice(0, 20) : []) : null;
}

// A performer-site record is one studio's page for a performer; its parent
// is the performer every title credits.
function resolvePerformerSite(id: string, apiKey: string): TpdbEntity | null {
  const rec = fetchRecord(`/performer-sites/${encodeURIComponent(id)}`, apiKey);
  if (!rec) return null;
  if (rec.parent && typeof rec.parent === "object") {
    return entityFrom(rec.parent, Array.isArray(rec.parent.aliases) ? rec.parent.aliases.slice(0, 20) : []);
  }
  return entityFrom(rec);
}

function resolveSite(id: string, apiKey: string): TpdbEntity | null {
  const rec = fetchRecord(`/sites/${encodeURIComponent(id)}`, apiKey);
  if (!rec) return null;
  const num = Number(rec.id);
  if (!(num > 0)) return null;
  return { num: Math.trunc(num), uuid: scalarString(rec.uuid).toLowerCase(), names: [rec.name, rec.short_name].map((n) => scalarString(n).toLowerCase()).filter(Boolean) };
}

// ThePornDB has no single-director route: a numeric id filters directly, and
// a UUID or slug is looked up through the director search.
function resolveDirector(id: string, apiKey: string): TpdbEntity | null {
  if (/^\d+$/.test(id)) return { num: Number(id), uuid: "", names: [] };
  const words = UUID_RE.test(id) ? id : id.replace(/[-_]+/g, " ").trim();
  const doc = tpdbList(`/directors?q=${encodeURIComponent(words)}&per_page=10`, apiKey);
  const rows = Array.isArray(doc?.data) ? doc.data : [];
  const want = id.toLowerCase();
  const hit = rows.find((r: any) =>
    [r?.uuid, r?.slug, r?.id].some((v) => String(v ?? "").toLowerCase() === want) ||
    String(r?.name || "").toLowerCase() === words.toLowerCase()
  );
  if (!hit) return null;
  const num = Number(hit.id);
  if (!(num > 0)) return null;
  return { num, uuid: scalarString(hit.uuid).toLowerCase(), names: [scalarString(hit.name).toLowerCase()].filter(Boolean) };
}

// Name lookups made from plain search words are remembered for a week, so a
// viewer typing a name does not ask ThePornDB again on every search.
const NAME_CACHE_MS = 7 * 86_400_000;

function cachedEntity(key: string, find: () => TpdbEntity | null): TpdbEntity | null {
  const raw = kvGet(key);
  if (raw) {
    try {
      const v = JSON.parse(raw);
      if (v && Number(v.at) > Date.now() - NAME_CACHE_MS) return v.e || null;
    } catch {
      // A broken cache entry is looked up again.
    }
  }
  const e = find();
  kvPut(key, JSON.stringify({ at: Date.now(), e }));
  return e;
}

function performerByName(name: string, apiKey: string): TpdbEntity | null {
  return cachedEntity("tpdb:pname:" + name.toLowerCase(), () => {
    const doc = tpdbList(`/performers?q=${encodeURIComponent(name)}&per_page=10`, apiKey);
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    const want = name.toLowerCase();
    const hit = rows.find((r: any) => String(r?.name || "").toLowerCase() === want);
    return hit ? entityFrom(hit) : null;
  });
}

function siteByName(name: string, apiKey: string): TpdbEntity | null {
  return cachedEntity("tpdb:sname:" + name.toLowerCase(), () => {
    const doc = tpdbList(`/sites?q=${encodeURIComponent(name)}&per_page=10`, apiKey);
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    const want = name.toLowerCase();
    const hit = rows.find((r: any) => [r?.name, r?.short_name].some((n) => String(n || "").toLowerCase() === want));
    const num = Number(hit?.id);
    return num > 0 ? { num: Math.trunc(num), uuid: scalarString(hit.uuid).toLowerCase(), names: [want] } : null;
  });
}

type EntityFacet = "performer" | "site" | "director";

function entityFilter(facet: EntityFacet, e: TpdbEntity): string {
  if (facet === "performer") return `performer_id=${e.num}`;
  if (facet === "director") return `director_id=${e.num}`;
  // A network or parent site id also reaches every site under it.
  return `site_id=${e.num}&site_operation=${encodeURIComponent("Site/Parent/Network")}`;
}

function entityKeeps(facet: EntityFacet, e: TpdbEntity, row: any): boolean {
  if (facet === "performer") return credits(row, "performers", e);
  if (facet === "director") return credits(row, "directors", e);
  return onSite(row, e);
}

function newestFirst(items: Record<string, any>[]): Record<string, any>[] {
  return items.sort((a, b) => Number(b.released || 0) - Number(a.released || 0));
}

// entityTitles lists the newest titles of one performer, studio site or
// director: one filtered page per enabled collection while time allows. A
// performer whose filtered pages credit nobody (or who has no numeric id) is
// found the way the performer catalogue fill does: a name search keeping the
// titles that credit them.
function entityTitles(
  facet: EntityFacet,
  e: TpdbEntity,
  kinds: ContentKind[],
  apiKey: string,
  deadline: number,
  maxKinds = kinds.length,
): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const seen = new Set<string>();
  const add = (kind: ContentKind, rows: any[]) => {
    let n = 0;
    for (const row of rows) {
      if (!entityKeeps(facet, e, row)) continue;
      const item = normalizeRecord(kind, row);
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        out.push(item);
        n++;
      }
    }
    return n;
  };
  const n = Math.min(kinds.length, maxKinds);
  for (let i = 0; i < n && e.num > 0; i++) {
    if (i > 0 && Date.now() > deadline) break;
    const doc = tpdbList(`/${COLLECTIONS[kinds[i]]}?${entityFilter(facet, e)}&orderBy=recently_released&page=1&per_page=${BROWSE_PER_PAGE}`, apiKey);
    add(kinds[i], Array.isArray(doc?.data) ? doc.data : []);
  }
  if (out.length === 0 && facet === "performer" && e.names.length > 0) {
    for (let i = 0; i < n; i++) {
      if ((i > 0 || e.num > 0) && Date.now() > deadline) break;
      const doc = tpdbList(`/${COLLECTIONS[kinds[i]]}?q=${encodeURIComponent(e.names[0])}&orderBy=recently_released&page=1&per_page=${BROWSE_PER_PAGE}`, apiKey);
      add(kinds[i], (Array.isArray(doc?.data) ? doc.data : []).filter((r: any) => Array.isArray(r?.performers)));
    }
  }
  return newestFirst(out);
}

// listRows reads one list query across the enabled collections, stopping at
// the first collection that answers or when time is up.
function listRows(query: string, kinds: ContentKind[], apiKey: string, deadline: number): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  for (let i = 0; i < kinds.length; i++) {
    if (i > 0 && (out.length > 0 || Date.now() > deadline)) break;
    const doc = tpdbList(`/${COLLECTIONS[kinds[i]]}?${query}&page=1&per_page=${BROWSE_PER_PAGE}`, apiKey);
    for (const row of Array.isArray(doc?.data) ? doc.data : []) {
      const item = normalizeRecord(kinds[i], row);
      if (item && !out.some((x) => x.id === item.id)) out.push(item);
    }
  }
  return out;
}

// lookupExact fetches what a lookup names, through the same calls the detail
// route makes for a single title. It returns [] when nothing matches.
function lookupExact(lk: SearchLookup, settings: PluginSettings, apiKey: string, deadline: number): Record<string, any>[] {
  if (lk.source === "anilist" || lk.source === "mal") {
    if (!settings.includeHentai) return [];
    const media = lk.source === "mal" ? hentaiLookupMal(lk.malId) : hentaiLookup(lk.mediaId);
    const items = media ? hentaiEpisodeItems(media) : [];
    if (lk.source === "anilist" && lk.episode > 0) return items.filter((x) => x.id === `hentai_${lk.mediaId}-${lk.episode}`);
    return items;
  }
  const kinds = apiKey ? tpdbKinds(settings) : [];
  if (kinds.length === 0) return [];
  switch (lk.source) {
    case "tpdb": {
      if (!kinds.includes(lk.kind)) return [];
      const rec = fetchRecord(`/${COLLECTIONS[lk.kind]}/${encodeURIComponent(lk.id)}`, apiKey);
      const item = rec ? normalizeRecord(lk.kind, rec) : null;
      return item ? [item] : [];
    }
    case "performer":
    case "performerSite": {
      const who = lk.source === "performer" ? resolvePerformer(lk.id, apiKey) : resolvePerformerSite(lk.id, apiKey);
      return who ? entityTitles("performer", who, kinds, apiKey, deadline) : [];
    }
    case "site": {
      const site = resolveSite(lk.id, apiKey);
      return site ? entityTitles("site", site, kinds, apiKey, deadline) : [];
    }
    case "director": {
      const who = resolveDirector(lk.id, apiKey);
      return who ? entityTitles("director", who, kinds, apiKey, deadline) : [];
    }
    case "hash": {
      if (!kinds.includes("scene")) return [];
      let rec = fetchRecord(`/scenes/hash/${encodeURIComponent(lk.hash)}`, apiKey);
      if (!rec && Date.now() <= deadline) rec = fetchRecord(`/scenes/hash/${encodeURIComponent(lk.hash)}?type=PHASH`, apiKey);
      const item = rec ? normalizeRecord("scene", rec) : null;
      return item ? [item] : [];
    }
    case "sku": {
      // JAV codes live on JAV titles first; studios put product codes on scenes too.
      const order = (["jav", "scene", "movie"] as ContentKind[]).filter((k) => kinds.includes(k));
      return listRows(`sku=${encodeURIComponent(lk.code)}`, order, apiKey, deadline);
    }
    case "parse":
      return listRows(`parse=${encodeURIComponent(lk.text)}`, kinds, apiKey, deadline);
    case "url":
      return listRows(`url=${encodeURIComponent(lk.url)}`, kinds, apiKey, deadline);
  }
  return [];
}

// fallbackQuery says what to text-search when a lookup found nothing: a
// slug's words, a release name's words, a link's last path words, or the
// query itself. "" means nothing worth searching.
function fallbackQuery(lk: SearchLookup, query: string): string {
  const words = (s: string) => s.replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
  switch (lk.source) {
    case "anilist":
    case "mal":
    case "hash":
      return "";
    case "tpdb":
      return lk.slug ? words(lk.id) : query;
    case "performer":
      return lk.bare ? query : isSlugId(lk.id) ? words(lk.id) : "";
    case "performerSite":
    case "site":
    case "director":
      return isSlugId(lk.id) ? words(lk.id) : "";
    case "sku":
      return lk.code;
    case "parse":
      return words(lk.text);
    case "url": {
      let url: URL;
      try {
        url = new URL(lk.url);
      } catch {
        return "";
      }
      const segs = url.pathname.split("/").filter((s) => /[a-z]/i.test(s) && /[-_]/.test(s));
      const last = segs.length > 0 ? words(segs[segs.length - 1].replace(/\.[a-z0-9]{2,5}$/i, "")) : "";
      if (last.split(" ").length >= 2) return last;
      // A studio's home page: its name, as in www.brazzers.com -> brazzers.
      const labels = url.hostname.toLowerCase().replace(/^www\./, "").split(".");
      return url.pathname.replace(/\/+$/, "") === "" && labels.length >= 2 && labels[0].length >= 3 ? labels[0] : "";
    }
  }
  return "";
}

// SEARCH_BUDGET_MS keeps a live search inside Ether's two second wait: no
// further optional request starts once it is spent.
const SEARCH_BUDGET_MS = 1500;
const NAME_LOOKUP_RE = /^[\p{L}\p{M}][\p{L}\p{M}'’. &-]{1,58}[\p{L}\p{M}.]$/u;

// nameMatches adds the titles of a performer or studio site whose name is
// exactly the query: one name lookup (cached) and one newest-titles page each.
function nameMatches(query: string, kinds: ContentKind[], apiKey: string, deadline: number): Record<string, any>[] {
  if (!NAME_LOOKUP_RE.test(query) || query.split(/\s+/).length > 5 || kinds.length === 0) return [];
  const out: Record<string, any>[] = [];
  if (Date.now() <= deadline) {
    const who = performerByName(query, apiKey);
    if (who && Date.now() <= deadline) out.push(...entityTitles("performer", who, kinds, apiKey, 0, 1));
  }
  if (Date.now() <= deadline) {
    const site = siteByName(query, apiKey);
    if (site && Date.now() <= deadline) out.push(...entityTitles("site", site, kinds, apiKey, 0, 1));
  }
  return out;
}

function handleSearch(body: Record<string, any>, settings: PluginSettings) {
  const started = Date.now();
  const deadline = started + SEARCH_BUDGET_MS;
  let query = String(body.query || "").trim();
  const apiKey = getApiKey();
  const limit = Math.max(1, Math.min(100, Number(body.limit || 25)));

  // A pasted link, id, hash, code or release name names something exact:
  // answer with it alone. When it finds nothing, the normal text search runs
  // on whatever words it carries (see fallbackQuery).
  const lookup = parseSearchLookup(query);
  if (lookup) {
    if (!body.cursor) {
      const exact = lookupExact(lookup, settings, apiKey, deadline);
      // A show's episodes come whole; a performer's, studio's or director's titles stop at the limit.
      const cap = lookup.source === "anilist" || lookup.source === "mal" ? 100 : limit;
      if (exact.length > 0) return jsonResponse(200, { items: exact.slice(0, cap) });
    }
    query = fallbackQuery(lookup, query);
  }
  const kinds = apiKey ? tpdbKinds(settings) : [];
  if (!query || (kinds.length === 0 && !settings.includeHentai)) {
    return jsonResponse(200, { items: [] });
  }

  const cur = decodeCursor(body.cursor, { page: 1, off: 0 });
  const page = Math.max(1, Math.trunc(Number(cur.page) || 1));
  let off = Math.max(0, Math.trunc(Number(cur.off) || 0));
  const perKind = Math.min(BROWSE_PER_PAGE, Math.max(10, limit));

  const merged: Record<string, any>[] = [];
  const seen = new Set<string>();
  let anyHasMore = false;
  if (settings.includeHentai && page === 1) {
    for (const m of hentaiSearch(query, 10)) {
      for (const item of hentaiEpisodeItems(m)) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          merged.push(item);
        }
      }
    }
  }

  for (const kind of kinds) {
    const path = `/${COLLECTIONS[kind]}?q=${encodeURIComponent(query)}&page=${page}&per_page=${perKind}`;
    const doc = tpdbGet(path, apiKey);
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    const lastPage = extractLastPage(doc);
    if (rows.length >= perKind && (lastPage === 0 || page < lastPage)) {
      anyHasMore = true;
    }
    for (const row of rows) {
      const item = normalizeRecord(kind, row);
      if (item && !seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
  }

  // A first search for a plain name also brings that performer's or studio
  // site's newest titles, ahead of the text matches.
  let lead: Record<string, any>[] = [];
  if (!lookup && !body.cursor) {
    try {
      for (const item of nameMatches(query, kinds, apiKey, deadline)) {
        if (!lead.some((x) => x.id === item.id)) lead.push(item);
      }
    } catch {
      // The name lookup is extra: the text matches still answer.
    }
    lead = lead.slice(0, limit);
  }
  const leadIds = new Set(lead.map((x) => x.id));

  const room = limit - lead.length;
  const slice = room > 0 ? merged.slice(off, off + room) : [];
  off += slice.length;
  const items = lead.concat(slice.filter((x) => !leadIds.has(x.id)));
  if (off < merged.length) {
    return jsonResponse(200, {
      items,
      nextCursor: encodeCursor({ page, off }),
    });
  }
  if (anyHasMore && page < 20) {
    return jsonResponse(200, {
      items,
      nextCursor: encodeCursor({ page: page + 1, off: 0 }),
    });
  }
  return jsonResponse(200, { items });
}

function handleDetail(rawId: string) {
  const parsed = parseItemId(rawId);
  if (!parsed) {
    return jsonResponse(404, { error: { code: "not_found", message: "Invalid ThePornDB item identifier." } });
  }
  if (parsed.kind === "hentai") {
    const m = /^(\d+)-(\d+)$/.exec(parsed.uuid);
    const media = m ? hentaiLookup(Number(m[1])) : null;
    const item = media ? hentaiEpisodeItems(media).find((x) => x.id === `hentai_${parsed.uuid}`) : null;
    if (!item) return jsonResponse(404, { error: { code: "not_found", message: "Item not found on AniList." } });
    return jsonResponse(200, item);
  }
  const apiKey = getApiKey();
  if (!apiKey) {
    return jsonResponse(401, { error: { code: "unauthorized", message: "ThePornDB API token is not configured." } });
  }
  const doc = tpdbGet(`/${COLLECTIONS[parsed.kind]}/${encodeURIComponent(parsed.uuid)}`, apiKey);
  const record = doc?.data && typeof doc.data === "object" ? doc.data : doc;
  const item = normalizeRecord(parsed.kind, record);
  if (!item) {
    return jsonResponse(404, { error: { code: "not_found", message: "Item not found on ThePornDB." } });
  }
  return jsonResponse(200, item);
}

// barredId is the stored id of a ThePornDB record that must not be listed, or "".
function barredId(kind: ContentKind, row: any): string {
  const id = scalarString(row?.id || row?._id || row?.uuid);
  return validTpdbId(id) && barredRecord(row) ? `${kind}_${id}` : "";
}

// What ThePornDB is searched for once per version of the rules, to remove
// titles an earlier version of this plugin stored.
const PURGE_QUERIES = ["loli", "lolicon", "lolita", "lolitas", "shota", "shotacon", "underage", "preteen", "jailbait"];
// A page without a hit does not end a word: the search also returns titles
// that only resemble it, in between.
const PURGE_MIN_PAGES = 10;
const PURGE_ANIME_PAGES = 100;

function handleChanges(body: Record<string, any>, settings: PluginSettings) {
  const rawCursor = typeof body.cursor === "string" ? body.cursor.trim() : "";
  const today = todayISO();
  if (!rawCursor) {
    return jsonResponse(200, { upserts: [], deletes: [], nextCursor: today + BARRED_RULES, complete: true });
  }
  const apiKey = getApiKey();
  // Ether keeps the cursor only once it has stored a whole pass, so the
  // removal is repeated until it went through.
  const cursorPurged = rawCursor.startsWith("{") ? decodeCursor(rawCursor, { purge: 0 }).purge < 0 : rawCursor.endsWith(BARRED_RULES);
  const hadHentai = !cursorPurged && kvGet(KV_HENTAI_SEEDED) !== "";
  const kinds = enabledKinds(settings).filter((k) => k === "hentai" || Boolean(apiKey));
  if (hadHentai && !kinds.includes("hentai")) kinds.push("hentai");
  if (kinds.length === 0) {
    return jsonResponse(200, { upserts: [], deletes: [], nextCursor: rawCursor, complete: true });
  }
  // Cursor: the day of the last finished pass. Re-read one day back so
  // scenes TPDB adds a little after their release date are still picked up.
  let state = { since: rawCursor.slice(0, 10), startedAt: today, k: 0, page: 1, plain: [] as string[], skipped: false, purge: cursorPurged ? -1 : 0 };
  if (rawCursor.startsWith("{")) {
    state = decodeCursor(rawCursor, { ...state, purge: -2 });
    // A cursor from before these rules starts with the removal.
    if (state.purge === -2) Object.assign(state, { purge: 0, k: 0, page: 1 });
  }
  if (!Array.isArray(state.plain)) state.plain = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.since)) state.since = todayISO(-3);
  const from = new Date(Date.parse(state.since) - 86_400_000).toISOString().slice(0, 10);

  const upserts: Record<string, any>[] = [];
  const deletes: string[] = [];
  let fetches = 0;
  const stored = apiKey ? (["scene", "movie", "jav"] as ContentKind[]) : [];
  if (stored.length > 0 && state.purge === 0 && state.page === 1) deletes.push(...BARRED_IDS);
  while (state.purge >= 0 && state.purge < PURGE_QUERIES.length * stored.length && fetches < 25) {
    const kind = stored[state.purge % stored.length];
    const q = PURGE_QUERIES[Math.floor(state.purge / stored.length)];
    try {
      const doc = tpdbGet(`/${COLLECTIONS[kind]}?q=${encodeURIComponent(q)}&page=${state.page}&per_page=${BROWSE_PER_PAGE}`, apiKey);
      const rows = Array.isArray(doc?.data) ? doc.data : [];
      const found = rows.map((row: any) => barredId(kind, row)).filter(Boolean);
      deletes.push(...found);
      const lastPage = extractLastPage(doc);
      if ((found.length > 0 || state.page < PURGE_MIN_PAGES) && rows.length >= BROWSE_PER_PAGE && (lastPage === 0 || state.page < lastPage) && state.page < 40) state.page++;
      else {
        state.purge++;
        state.page = 1;
      }
    } catch (err) {
      if (err instanceof TpdbHttpError && err.status === 429 && fetches > 0) {
        return jsonResponse(200, { upserts, deletes, nextCursor: encodeCursor(state), complete: false });
      }
      if (!(err instanceof TpdbHttpError) || err.upstreamStatus !== 422) throw err;
      state.purge++;
      state.page = 1;
    }
    fetches++;
  }
  const purging = state.purge >= 0;
  if (purging && state.purge < PURGE_QUERIES.length * stored.length) {
    return jsonResponse(200, { upserts, deletes, nextCursor: encodeCursor(state), complete: false });
  }
  while (state.k < kinds.length && fetches < 25) {
    const kind = kinds[state.k];
    if (kind === "hentai") {
      // The first refresh after hentai is turned on (or its list settings change)
      // sends the whole list, a page at a time, so it appears without a full
      // re-walk of ThePornDB. Later refreshes cost one request: the titles
      // AniList changed since the day before the last pass.
      const seedSig = `${settings.hentaiOrder}:${settings.hentaiTitles}`;
      if (purging || kvGet(KV_HENTAI_SEEDED) !== seedSig) {
        const listed = settings.includeHentai ? Math.max(1, Math.ceil(settings.hentaiTitles / 50)) : 0;
        const maxPages = purging ? Math.max(listed, PURGE_ANIME_PAGES) : listed;
        let res: ReturnType<typeof hentaiBrowsePage>;
        try {
          res = hentaiBrowsePage(state.page, settings.hentaiOrder);
        } catch (err) {
          // Slowed down part-way: keep what this call read and go on from here.
          if (err instanceof AniListError && err.status === 429 && fetches > 0) break;
          throw err;
        }
        fetches++;
        for (const m of res.media) {
          const items = hentaiEpisodeItems(m);
          if (items.length === 0) deletes.push(...hentaiEpisodeIds(m));
          else if (state.page <= listed) upserts.push(...items);
        }
        if (!res.hasNext || state.page >= maxPages || res.media.length === 0) {
          if (settings.includeHentai) kvPut(KV_HENTAI_SEEDED, seedSig);
          state.k++;
          state.page = 1;
        } else {
          state.page++;
        }
        if (upserts.length + deletes.length >= 400) break;
        continue;
      }
      const since = Math.floor(Date.parse(from + "T00:00:00Z") / 1000);
      for (const m of hentaiRecentlyUpdated(since)) {
        const items = hentaiEpisodeItems(m);
        if (items.length === 0) deletes.push(...hentaiEpisodeIds(m));
        else upserts.push(...items);
      }
      fetches++;
      state.k++;
      state.page = 1;
      continue;
    }
    // ThePornDB answers some date-filtered listings with 422. Such a kind
    // then walks the plain newest-first list and stops at the window's start.
    const dated = !state.plain.includes(kind);
    const filter = dated ? `&date=${from}&date_operation=${encodeURIComponent(">=")}` : "";
    let doc: any;
    try {
      doc = tpdbGet(
        `/${COLLECTIONS[kind]}?orderBy=recently_released${filter}&page=${state.page}&per_page=${BROWSE_PER_PAGE}`,
        apiKey,
      );
    } catch (err) {
      fetches++;
      // Rate limited part-way: hand back what this call already read and
      // where it got to, so the next call continues instead of starting the
      // pass again from page 1 (which re-spent the limit and never got past
      // the first pages). With nothing read yet, the 429 stands and Ether
      // backs off as before.
      if (err instanceof TpdbHttpError && err.status === 429 && (upserts.length > 0 || deletes.length > 0 || fetches > 1)) {
        return jsonResponse(200, { upserts, deletes, nextCursor: encodeCursor(state), complete: false });
      }
      if (!(err instanceof TpdbHttpError) || err.upstreamStatus !== 422) throw err;
      if (dated) {
        state.plain.push(kind);
        state.page = 1;
        continue;
      }
      // Even the plain list is refused: skip this kind for this pass so the
      // other kinds still sync, and say why in the plugin log.
      try {
        console.warn(`changes: skipped ${kind}: ${err.message}`);
      } catch {
        // logging is best effort
      }
      state.skipped = true;
      state.k++;
      state.page = 1;
      continue;
    }
    fetches++;
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    let pageOldest = "";
    for (const row of rows) {
      const d = typeof row?.date === "string" ? row.date.slice(0, 10) : "";
      if (d && (!pageOldest || d < pageOldest)) pageOldest = d;
      if (!dated && d && d < from) continue;
      const barred = barredId(kind, row);
      if (barred) {
        deletes.push(barred);
        continue;
      }
      if (!settings.includeAllStudiosRecent && !inConfiguredNetworks(row, settings)) continue;
      if (!keepRecord(kind, row, settings)) continue;
      const item = normalizeRecord(kind, row);
      if (item) upserts.push(item);
    }
    const lastPage = extractLastPage(doc);
    const done = rows.length < BROWSE_PER_PAGE || (lastPage > 0 && state.page >= lastPage) || state.page >= 396 ||
      (!dated && pageOldest !== "" && pageOldest < from);
    if (done) {
      state.k++;
      state.page = 1;
    } else {
      state.page++;
    }
  }
  const finished = state.k >= kinds.length;
  return jsonResponse(200, {
    upserts,
    deletes,
    // A pass that had to skip a kind keeps its start day, so the next
    // pass reads those days again instead of losing them.
    nextCursor: finished ? (state.skipped ? state.since : state.startedAt) + BARRED_RULES : encodeCursor(state),
    complete: finished,
  });
}

// ---------------------------------------------------------------------------
// TPDB query construction and strict release identity matching
// Ported from EsmailELBoBDev2/ether internal/releaseparse/tpdb*.go
// ---------------------------------------------------------------------------

export function normalizeProviderCode(raw: string): string {
  const trimmed = String(raw || "").trim();
  if (!trimmed || trimmed.length > 80) return "";
  let out = "";
  let letters = false;
  let digits = false;
  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];
    if (ch >= "a" && ch <= "z") {
      out += ch.toUpperCase();
      letters = true;
    } else if (ch >= "A" && ch <= "Z") {
      out += ch;
      letters = true;
    } else if (ch >= "0" && ch <= "9") {
      out += ch;
      digits = true;
    } else if (ch === "-" || ch === "_" || ch === "." || ch === " ") {
      // Equivalent separator characters only.
    } else {
      return "";
    }
  }
  return letters && digits ? out : "";
}

function providerWords(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function providerContains(name: string, value: string): boolean {
  const w = providerWords(value);
  if (!w) return false;
  return (" " + providerWords(name) + " ").includes(" " + w + " ");
}

function providerSiteWords(site: string): string[] {
  const words = providerWords(site);
  if (!words) return [];
  const joined = words.replace(/\s+/g, "");
  return joined !== words ? [words, joined] : [words];
}

function providerSceneEpisode(title: string): { base: string; season: number; episode: number } | null {
  const m = SCENE_EPISODE_SUFFIX_RE.exec(title);
  if (!m || m.index === undefined) return null;
  const base = title.slice(0, m.index).trim();
  if (!base) return null;
  return { base, season: Number(m[1]), episode: Number(m[2]) };
}

function sceneReleaseEpisode(name: string, season: number, episode: number): { numbered: boolean; conflict: boolean } {
  const spaced = " " + name.replace(/[._:]/g, " ");
  let numbered = false;
  for (const re of [EP_SE_RE, EP_X_RE, EP_WORDS_RE]) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(spaced)) !== null) {
      numbered = true;
      if (Number(m[1]) !== season || Number(m[2]) !== episode) {
        return { numbered: true, conflict: true };
      }
    }
  }
  return { numbered, conflict: false };
}

function escapeRegExpChar(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function providerCodeMatch(name: string, rawCode: string): boolean {
  const code = normalizeProviderCode(rawCode);
  if (!code) return false;
  const parts = Array.from(code).map(escapeRegExpChar).join("[._ -]*");
  const re = new RegExp(`(?:^|[^a-z0-9])${parts}(?:$|[^a-z0-9])`, "i");
  return re.test(name);
}

function providerConflictingCode(name: string, rawCode: string): boolean {
  const code = normalizeProviderCode(rawCode);
  let end = code.length;
  while (end > 0 && (code[end - 1] < "0" || code[end - 1] > "9")) end--;
  let start = end;
  while (start > 0 && code[start - 1] >= "0" && code[start - 1] <= "9") start--;
  if (start === 0 || end === start) return false;

  const prefixPattern = Array.from(code.slice(0, start)).map(escapeRegExpChar).join("[._ -]*");
  const re = new RegExp(`(?:^|[^a-z0-9])${prefixPattern}[._ -]*([0-9]+)([a-z]{0,8})`, "gi");
  const wantDigits = code.slice(start, end);
  const wantSuffix = code.slice(end);
  let m: RegExpExecArray | null;
  while ((m = re.exec(name)) !== null) {
    const digits = m[1];
    const suffix = m[2] || "";
    if (digits !== wantDigits || (wantSuffix && suffix && suffix.toLowerCase() !== wantSuffix.toLowerCase())) {
      return true;
    }
  }
  return false;
}

function onlyCreditedNames(segment: string, cast: string[]): boolean {
  let remaining = segment.trim();
  while (remaining) {
    let longest = "";
    for (const name of cast) {
      if (name.length > longest.length && (remaining + " ").startsWith(name + " ")) {
        longest = name;
      }
    }
    if (!longest) return false;
    remaining = remaining.slice(longest.length).trim();
  }
  return true;
}

function releaseTagFollows(token: string): boolean {
  const t = token.toLowerCase();
  if (RELEASE_BOUNDARY_TAGS.has(t)) return true;
  return /^\d{3,4}p$/.test(t) || /^\d{2,3}fps$/.test(t);
}

function stripKnownExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0) return name;
  const ext = name.slice(dot + 1).toLowerCase();
  return VIDEO_CONTAINERS.has(ext) ? name.slice(0, dot) : name;
}

function unnumberedSceneIdentity(target: TpdbTarget, rawName: string, base: string): string {
  const normalized = rawName.replace(/_/g, ".");
  PROVIDER_DATE_RE.lastIndex = 0;
  const dateMatch = PROVIDER_DATE_RE.exec(normalized);
  if (!dateMatch || dateMatch.index === undefined || !target.date || !target.site) {
    return "Scene release requires studio and release date";
  }
  const sitePart = providerWords(normalized.slice(0, dateMatch.index));
  if (!providerSiteWords(target.site).includes(sitePart)) {
    return "Studio site does not match";
  }
  const bodyRaw = stripKnownExtension(normalized.slice(dateMatch.index + dateMatch[0].length));
  const hay = " " + providerWords(bodyRaw) + " ";
  const needle = " " + providerWords(base) + " ";
  const idx = hay.indexOf(needle);
  if (idx < 0) return "Scene title does not match";

  const prefix = hay.slice(0, idx);
  const suffix = hay.slice(idx + needle.length);
  let tags = suffix.trim().split(/\s+/).filter(Boolean);
  if (tags[0] === "xxx") tags = tags.slice(1);
  if (tags.length > 0 && (tags[0] === "end" || tags[0] === "final" || !releaseTagFollows(tags[0]))) {
    return "Scene title has unverified trailing text";
  }
  const cast = target.performers.map(providerWords).filter(Boolean);
  if (!onlyCreditedNames(prefix, cast)) {
    return "Scene title lacks performer corroboration";
  }
  return "";
}

function parseReleaseRoughTitleAndYear(rawName: string): { titlePart: string; year: number; episodic: boolean } {
  const baseName = stripKnownExtension(rawName.replace(/\\/g, "/").split("/").pop() || rawName);
  const episodic = /\bS\d{1,3}\s*E\d{1,4}\b|\bS\d{1,3}\b|\b\d{1,2}x\d{2,3}\b/i.test(baseName);
  const tokens = baseName.replace(/[._-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const titleTokens: string[] = [];
  let year = 0;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    if (i > 0 && /^(?:19\d{2}|20\d{2})$/.test(tok)) {
      year = Number(tok);
      break;
    }
    if (i > 0 && releaseTagFollows(tok)) {
      break;
    }
    titleTokens.push(tok);
  }
  return { titlePart: titleTokens.join(" "), year, episodic };
}

function undatedSceneMatches(target: TpdbTarget, releaseName: string, wantYear: number): boolean {
  if (target.kind !== "scene" || !target.site || target.performers.length === 0) return false;
  const parsed = parseReleaseRoughTitleAndYear(releaseName);
  if ((parsed.year > 0 && parsed.year !== wantYear) || parsed.episodic) return false;

  let name = providerWords(parsed.titlePart);
  if (name.endsWith(" xxx")) name = name.slice(0, -4);

  let body = "";
  for (const site of providerSiteWords(target.site)) {
    if (name.startsWith(site + " ")) {
      body = name.slice(site.length + 1);
      break;
    }
  }
  if (!body) return false;

  const cast = target.performers
    .map(providerWords)
    .filter((w) => w.includes(" "));

  for (const candidateTitle of [target.title, ...target.aliases]) {
    const words = providerWords(candidateTitle);
    if (!words.includes(" ")) continue;
    const hay = " " + body + " ";
    const needle = " " + words + " ";
    const idx = hay.indexOf(needle);
    if (idx < 0) continue;
    const before = hay.slice(0, idx);
    const after = hay.slice(idx + needle.length);
    if ((before.trim() || after.trim()) && onlyCreditedNames(before, cast) && onlyCreditedNames(after, cast)) {
      return true;
    }
  }
  return false;
}

export function tpdbQueries(target: TpdbTarget): string[] {
  if (target.kind === "hentai") {
    return hentaiQueries({ title: target.title, aliases: target.aliases, year: target.year, episode: target.episode || 1, episodes: target.episodes || 1 });
  }
  const out: string[] = [];
  const seen = new Set<string>();
  const add = (raw: string) => {
    const s = String(raw || "").trim().replace(/\s+/g, " ");
    if (!s) return;
    const lower = s.toLowerCase();
    if (!seen.has(lower) && out.length < 4) {
      seen.add(lower);
      out.push(s);
    }
  };

  if (target.kind === "movie") {
    if (normalizeProviderCode(target.sku)) add(target.sku);
    if (target.title && target.year > 0) add(`${target.title} ${target.year}`);
    if (target.site && target.title) add(`${target.site} ${target.title}`);
    if (target.title) add(target.title);
    return out;
  }

  if (normalizeProviderCode(target.sku)) {
    add(target.sku);
    add(normalizeProviderCode(target.sku));
  }
  if (!target.title.trim()) return out;

  // Scene releases are named "Site.YY.MM.DD.Performer.Name.Title.XXX…", so
  // search the way they are named: site + date first, then site + lead
  // performer, then the title on its own. Long "site date title" strings
  // match nothing on most indexers.
  const compactSite = target.site ? providerWords(target.site).replace(/\s+/g, "") : "";
  if (compactSite && /^\d{4}-\d{2}-\d{2}$/.test(target.date)) {
    add(`${compactSite} ${target.date.slice(2, 4)} ${target.date.slice(5, 7)} ${target.date.slice(8, 10)}`);
  }
  const lead = target.performers.find((p) => p && p.trim());
  if (compactSite && lead) add(`${compactSite} ${lead}`);
  if (target.kind === "scene") {
    const ep = providerSceneEpisode(target.title);
    if (ep) add(ep.base);
  }
  add(target.title);
  for (const alias of target.aliases) add(alias);
  return out;
}

export function matchTpdbRelease(target: TpdbTarget, releaseName: string): string {
  const name = String(releaseName || "").trim();
  if (!name) return "Empty release title";
  if (IMAGE_SET_RE.test(name)) return "Image set is not a playable video";
  if (target.kind === "hentai") {
    return matchHentaiRelease({ title: target.title, aliases: target.aliases, year: target.year, episode: target.episode || 1, episodes: target.episodes || 1 }, name);
  }

  if (target.kind === "movie") {
    if (target.sku && normalizeProviderCode(target.sku)) {
      if (providerCodeMatch(name, target.sku) && !providerConflictingCode(name, target.sku)) {
        return "";
      }
    }
    const parsed = parseReleaseRoughTitleAndYear(name);
    if (parsed.episodic) return "Episodic release does not match movie";
    const titles = [target.title, ...target.aliases].filter(Boolean);
    const parsedWords = providerWords(parsed.titlePart).replace(/\s+xxx$/, "");
    let titleMatches = titles.some((t) => providerWords(t) === parsedWords || providerContains(name, t));
    if (!titleMatches && target.site) {
      for (const prefix of providerSiteWords(target.site)) {
        if (parsedWords.startsWith(prefix + " ")) {
          const rem = parsedWords.slice(prefix.length + 1);
          if (titles.some((t) => providerWords(t) === rem)) {
            titleMatches = true;
            break;
          }
        }
      }
    }
    if (!titleMatches) return "Movie title does not match";
    if (target.year > 0 && parsed.year > 0 && Math.abs(parsed.year - target.year) > 1) {
      return "Movie release year does not match";
    }
    if (target.year > 0 && parsed.year === 0 && target.site) {
      const siteOk = providerSiteWords(target.site).some((s) => providerContains(name, s));
      if (!siteOk) return "Movie release lacks year or studio corroboration";
    }
    return "";
  }

  // Scene and JAV matching.
  if (target.sku) {
    if (!normalizeProviderCode(target.sku)) {
      return "Unsupported product code format";
    }
    if (!providerCodeMatch(name, target.sku)) {
      return "Product code does not match";
    }
    if (providerConflictingCode(name, target.sku)) {
      return "Release lists conflicting product codes";
    }
    return "";
  }

  let titleOk = providerContains(name, target.title)
    || target.aliases.some((alias) => providerContains(name, alias));
  let needsSceneDate = false;

  if (target.kind === "scene") {
    const ep = providerSceneEpisode(target.title);
    if (ep) {
      const hasBase = providerContains(name, ep.base);
      if (!hasBase && !titleOk) {
        return "Scene title does not match";
      }
      const epCheck = sceneReleaseEpisode(name, ep.season, ep.episode);
      if (epCheck.conflict) {
        return "Scene episode number conflicts";
      }
      if (!epCheck.numbered) {
        const unnumberedErr = unnumberedSceneIdentity(target, name, ep.base);
        if (unnumberedErr) return unnumberedErr;
        needsSceneDate = true;
      }
      titleOk = true;
    }
  }

  if (!titleOk) {
    // Scene releases often carry only site, date and performers
    // ("Danejones.22.03.10.Lexi.Dona.XXX…"). Accept that when a credited
    // performer is named and the exact date and studio match below.
    const performerOk = target.kind === "scene" && target.performers.some((p) => p && providerContains(name, p));
    if (!performerOk) return "Title does not match";
    needsSceneDate = true;
  }

  let corroborated = false;
  if (target.site) {
    corroborated = providerSiteWords(target.site).some((s) => providerContains(name, s));
    if (!corroborated) return "Studio site does not match";
  }

  if (target.date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(target.date)) {
      return "Invalid item release date";
    }
    const wantYear = Number(target.date.slice(0, 4));
    const dotted = name.replace(/_/g, ".");
    PROVIDER_DATE_RE.lastIndex = 0;
    let matchedDate = false;
    let m: RegExpExecArray | null;
    while ((m = PROVIDER_DATE_RE.exec(dotted)) !== null) {
      const y = m[1].length === 2 ? target.date.slice(0, 2) + m[1] : m[1];
      const candidateIso = `${y}-${m[2]}-${m[3]}`;
      const ms = Date.parse(candidateIso + "T00:00:00Z");
      if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== candidateIso) {
        continue;
      }
      if (candidateIso !== target.date) {
        return "Release date does not match";
      }
      matchedDate = true;
    }
    if (!matchedDate && (needsSceneDate || !undatedSceneMatches(target, name, wantYear))) {
      return "Release date is missing from candidate";
    }
    corroborated = true;
  }

  if (!corroborated) {
    return "Identity requires studio, release date, or product code";
  }
  return "";
}

export function targetFromItem(item: Record<string, any>): TpdbTarget {
  const hints = item?.hints && typeof item.hints === "object" ? item.hints : {};
  const fields = item?.fields && typeof item.fields === "object" ? item.fields : {};
  const parsedId = parseItemId(String(item?.id || ""));
  const rawKind = String(hints.kind || fields.content_type || parsedId?.kind || "scene").toLowerCase();
  const kind: ContentKind = rawKind === "movie" || rawKind === "jav" || rawKind === "hentai" ? rawKind : "scene";

  const studiosField = Array.isArray(fields.studios) ? fields.studios : [];
  const performersField = Array.isArray(fields.performers)
    ? fields.performers.map((p: any) => (typeof p === "string" ? p : scalarString(p?.name))).filter(Boolean)
    : [];

  let date = scalarString(hints.date);
  if (!date && Number(item?.released) > 0) {
    date = new Date(Number(item.released) * 1000).toISOString().slice(0, 10);
  }

  const rawDuration = Number(fields.duration || hints.duration || item?.duration || 0);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;

  if (kind === "hentai") {
    // Releases carry the series title, not "Series - Episode N".
    return {
      kind,
      tpdbId: scalarString(hints.anilistId || ""),
      title: scalarString(hints.title || item?.title),
      year: Number(item?.year) || (date ? Number(date.slice(0, 4)) : 0),
      sku: "",
      site: scalarString(studiosField[0] || ""),
      date: "",
      durationSec,
      aliases: Array.isArray(hints.aliases) ? hints.aliases.map(scalarString).filter(Boolean) : [],
      performers: [],
      episode: Number(hints.episode) || 1,
      episodes: Number(hints.episodes) || 1,
    };
  }
  return {
    kind,
    tpdbId: scalarString(hints.tpdbId || parsedId?.uuid || ""),
    title: scalarString(item?.title),
    year: Number(item?.year) || (date ? Number(date.slice(0, 4)) : 0),
    sku: scalarString(hints.sku || fields.sku || "") ||
      (kind === "jav" ? javCode(scalarString(hints.externalId), scalarString(item?.title)) : ""),
    site: scalarString(hints.site || fields.site || studiosField[0] || ""),
    date,
    durationSec,
    aliases: Array.isArray(hints.aliases) ? hints.aliases.map(scalarString).filter(Boolean) : [],
    performers: Array.isArray(hints.performers) && hints.performers.length > 0
      ? hints.performers.map(scalarString).filter(Boolean)
      : performersField,
  };
}

// JAV releases are named by their product code ("ACHJ-106"). ThePornDB leaves
// sku empty on some JAV rows and keeps the code in external_id and at the start
// of the title instead, so take it from there.
const JAV_CODE_PREFIX_RE = /^([A-Za-z]{2,6})[-_ ]?(\d{2,5})(?![\dA-Za-z])/;
export function javCode(externalId: string, title: string): string {
  for (const raw of [externalId, title]) {
    const m = JAV_CODE_PREFIX_RE.exec(String(raw || "").trim());
    if (m) return `${m[1].toUpperCase()}-${m[2]}`;
  }
  return "";
}

function candidateRef(c: SourceCandidate): string {
  if (c.infoHash) return "infohash:" + String(c.infoHash).toLowerCase();
  if (c.magnet) return "magnet:" + c.magnet;
  if (c.nzbUrl) return "nzb:" + c.nzbUrl;
  return String(c.title || "");
}

// searchIndexerCandidates runs the release searches. With a deadline (a viewer
// pressed play, and Ether gives the call five seconds) it stops starting new
// searches once the deadline has passed and reports that it was cut short.
function searchIndexerCandidates(target: TpdbTarget, settings: PluginSettings, deadline = 0, cut?: { short: boolean }): SourceCandidate[] {
  if (typeof ether === "undefined" || !ether.sources) return [];
  const queries = tpdbQueries(target);
  const byRef = new Map<string, SourceCandidate>();

  for (let qi = 0; qi < queries.length; qi++) {
    const query = queries[qi];
    if (deadline > 0 && qi > 0 && Date.now() > deadline) {
      if (cut) cut.short = true;
      break;
    }
    const res = ether.sources.resolve({
      kind: "indexer_search",
      query,
      category: target.kind === "hentai" ? settings.hentaiCategory : settings.indexerCategory || "adult",
    });
    const list: SourceCandidate[] = Array.isArray(res?.candidates) ? res.candidates : [];
    for (const c of list) {
      if (!c || (!c.infoHash && !c.magnet && !c.nzbUrl && !c.title)) continue;
      const ref = candidateRef(c);
      if (!ref) continue;
      const prev = byRef.get(ref);
      if (!prev) {
        byRef.set(ref, { ...c });
      } else {
        if (c.cached && !prev.cached) prev.cached = true;
        if (!prev.resolution && c.resolution) prev.resolution = c.resolution;
        if (!prev.size && c.size) prev.size = c.size;
        if ((c.seeders || 0) > (prev.seeders || 0)) prev.seeders = c.seeders;
      }
    }
  }

  const uncachedHashes: string[] = [];
  if (deadline > 0 && Date.now() > deadline + 500) return Array.from(byRef.values());
  for (const c of byRef.values()) {
    if (c.infoHash && !c.cached) {
      uncachedHashes.push(c.infoHash.toLowerCase());
    }
  }
  if (uncachedHashes.length > 0) {
    try {
      const checkRes = ether.sources.resolve({
        kind: "debrid_check",
        infoHashes: uncachedHashes.slice(0, 100),
      });
      const checked: SourceCandidate[] = Array.isArray(checkRes?.candidates) ? checkRes.candidates : [];
      const cachedSet = new Set(
        checked.filter((x) => x && x.cached && x.infoHash).map((x) => String(x.infoHash).toLowerCase()),
      );
      for (const c of byRef.values()) {
        if (c.infoHash && cachedSet.has(c.infoHash.toLowerCase())) {
          c.cached = true;
        }
      }
    } catch {
      // Debrid cache check is opportunistic when no debrid provider is configured.
    }
  }

  return Array.from(byRef.values());
}

interface CandidateQuality {
  explicitRes: number;
  effectiveRes: number;
  explicitConfirmed: boolean;
  oversized: boolean;
  kbps: number;
}

function normalizeResolutionTier(raw: number): number {
  if (!Number.isFinite(raw) || raw < 240) return 0;
  if (raw >= 2000) return 2160;
  if (raw >= 1350) return 1440;
  if (raw >= 1000) return 1080;
  if (raw >= 680) return 720;
  if (raw >= 500) return 540;
  return 480;
}

function parseTitleResolution(title: string): number {
  const s = String(title || "");
  if (/\b(?:2160p|4k|uhd)\b/i.test(s)) return 2160;
  if (/\b(?:1440p|2k)\b/i.test(s)) return 1440;
  if (/\b(?:1080p|fhd)\b/i.test(s)) return 1080;
  if (/\b720p\b/i.test(s)) return 720;
  if (/\b540p\b/i.test(s)) return 540;
  if (/\b(?:480p|360p|240p|sd)\b/i.test(s)) return 480;
  return 0;
}

function candidateQuality(target: TpdbTarget, cand: SourceCandidate): CandidateQuality {
  const fromField = normalizeResolutionTier(Number(cand.resolution || 0));
  const fromTitle = parseTitleResolution(String(cand.title || ""));
  const explicitRes = Math.max(fromField, fromTitle);

  const size = Number(cand.size || 0);
  const dur = Number(target.durationSec || 0);
  const kbps = size > 0 && dur >= 180 ? (size * 8) / (dur * 1000) : 0;

  // Guard against multi-scene site packs masquerading as a single scene.
  const oversized =
    (dur >= 180 && kbps > 140_000) ||
    (dur < 180 && target.kind !== "movie" && size > 30_000_000_000) ||
    (dur < 180 && target.kind === "movie" && size > 90_000_000_000);

  if (explicitRes > 0) {
    let effectiveRes = explicitRes;
    let explicitConfirmed = true;
    // Demote severely starved micro-re-encodes so a genuine full-bitrate release wins.
    if (dur >= 300 && kbps > 0) {
      if (effectiveRes >= 2160 && kbps < 5000) {
        effectiveRes = 1080;
        explicitConfirmed = false;
      } else if (effectiveRes >= 1080 && kbps < 1800) {
        effectiveRes = 720;
        explicitConfirmed = false;
      } else if (effectiveRes >= 720 && kbps < 1200) {
        effectiveRes = 480;
        explicitConfirmed = false;
      }
    }
    return { explicitRes, effectiveRes, explicitConfirmed, oversized, kbps };
  }

  let inferred = 0;
  if (!oversized && size > 0) {
    if (dur >= 180) {
      if (kbps >= 15_000 && size >= 1_500_000_000) inferred = 2160;
      else if (kbps >= 6000 && size >= 700_000_000) inferred = 1080;
      else if (kbps >= 2500 && size >= 350_000_000) inferred = 720;
      else inferred = 480;
    } else if (target.kind === "movie") {
      if (size >= 10_000_000_000) inferred = 2160;
      else if (size >= 3_500_000_000) inferred = 1080;
      else if (size >= 1_500_000_000) inferred = 720;
      else if (size >= 500_000_000) inferred = 480;
    } else {
      if (size >= 4_500_000_000) inferred = 2160;
      else if (size >= 1_800_000_000) inferred = 1080;
      else if (size >= 750_000_000) inferred = 720;
      else if (size >= 250_000_000) inferred = 480;
    }
  }
  return {
    explicitRes: 0,
    effectiveRes: inferred,
    explicitConfirmed: false,
    oversized,
    kbps,
  };
}

function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  return `${Math.round(bytes / 1_000_000)} MB`;
}

function formatSourceLabel(cand: SourceCandidate, q: CandidateQuality, idx: number): string {
  const base = String(cand.title || `Release ${idx + 1}`).trim();
  const tags: string[] = [];
  if (q.explicitRes === 0 && q.effectiveRes > 0) {
    tags.push(q.effectiveRes >= 2160 ? "~4K" : `~${q.effectiveRes}p`);
  }
  const sz = formatByteSize(Number(cand.size || 0));
  if (sz) tags.push(sz);
  if (cand.cached) tags.push("Cached");
  else if (cand.nzbUrl) tags.push("Usenet");
  if (tags.length === 0) return clip(base, 160);
  const suffix = ` [${tags.join(" · ")}]`;
  return clip(base, Math.max(40, 160 - suffix.length)) + suffix;
}

function scoreCandidate(target: TpdbTarget, cand: SourceCandidate): {
  matched: boolean;
  score: number;
  reasons: string[];
  quality: CandidateQuality;
} {
  const title = String(cand.title || "");
  const quality = candidateQuality(target, cand);
  const mismatch = matchTpdbRelease(target, title);
  if (mismatch) {
    return { matched: false, score: 0.05, reasons: [mismatch], quality };
  }

  let score = 0.72;
  const reasons: string[] = [];
  if (target.sku && normalizeProviderCode(target.sku)) {
    score += 0.08;
    reasons.push(`Product code matches ${normalizeProviderCode(target.sku)}`);
  } else {
    if (target.site) {
      score += 0.04;
      reasons.push(`Studio matches ${target.site}`);
    }
    if (target.date) {
      score += 0.04;
      reasons.push(`Release date corroborated (${target.date})`);
    } else if (target.year > 0) {
      score += 0.02;
      reasons.push(`Release year corroborated (${target.year})`);
    }
  }

  // Quality dominates ranking among matched releases so 4K/1080p always beat 720p/480p.
  if (quality.effectiveRes >= 2160) {
    score += quality.explicitConfirmed ? 0.14 : 0.13;
    reasons.push(quality.explicitConfirmed ? "2160p UHD" : "Inferred 2160p UHD from bitrate/size");
  } else if (quality.effectiveRes >= 1440) {
    score += quality.explicitConfirmed ? 0.11 : 0.10;
    reasons.push(quality.explicitConfirmed ? "1440p QHD" : "Inferred 1440p from bitrate/size");
  } else if (quality.effectiveRes >= 1080) {
    score += quality.explicitConfirmed ? 0.09 : 0.08;
    reasons.push(quality.explicitConfirmed ? "1080p HD" : "Inferred 1080p HD from bitrate/size");
  } else if (quality.effectiveRes >= 720) {
    score += quality.explicitConfirmed ? 0.04 : 0.03;
    reasons.push(quality.explicitConfirmed ? "720p HD" : "Inferred 720p from bitrate/size");
  } else if (quality.effectiveRes >= 540) {
    score += 0.02;
    reasons.push("540p");
  }

  if (cand.cached) {
    score += 0.04;
    reasons.push("Cached on debrid");
  } else if (cand.nzbUrl) {
    score += 0.035;
    reasons.push("Usenet NZB release");
  } else if ((cand.seeders || 0) >= 5) {
    score += 0.01;
    reasons.push(`${cand.seeders} seeders`);
  }

  if (quality.oversized) {
    score -= 0.15;
    reasons.push("Suspected multi-scene pack");
  }

  return {
    matched: true,
    score: Math.max(0.05, Math.min(0.99, Math.round(score * 1000) / 1000)),
    reasons,
    quality,
  };
}

function compareRankedCandidates(
  a: { cand: SourceCandidate; eval: { score: number; quality: CandidateQuality } },
  b: { cand: SourceCandidate; eval: { score: number; quality: CandidateQuality } },
): number {
  // Both cached debrid torrents and Usenet NZBs stream immediately; uncached torrents come last.
  const instantA = a.cand.cached || a.cand.nzbUrl ? 0 : 1;
  const instantB = b.cand.cached || b.cand.nzbUrl ? 0 : 1;
  if (instantA !== instantB) return instantA - instantB;

  // Prefer single-scene releases over suspected multi-scene packs.
  const overA = a.eval.quality.oversized ? 1 : 0;
  const overB = b.eval.quality.oversized ? 1 : 0;
  if (overA !== overB) return overA - overB;

  // Highest effective resolution ALWAYS wins (explicit or inferred from bitrate/size).
  if (b.eval.quality.effectiveRes !== a.eval.quality.effectiveRes) {
    return b.eval.quality.effectiveRes - a.eval.quality.effectiveRes;
  }

  // Within the same resolution tier, prefer an explicit confirmed tag over size-inferred.
  const expA = a.eval.quality.explicitConfirmed ? 0 : 1;
  const expB = b.eval.quality.explicitConfirmed ? 0 : 1;
  if (expA !== expB) return expA - expB;

  // Within identical quality tier, cached debrid starts fastest, then Usenet, then uncached.
  const protoA = a.cand.cached ? 0 : a.cand.nzbUrl ? 1 : 2;
  const protoB = b.cand.cached ? 0 : b.cand.nzbUrl ? 1 : 2;
  if (protoA !== protoB) return protoA - protoB;

  // Higher bitrate / larger file size wins within the same tier.
  const sizeDiff = Number(b.cand.size || 0) - Number(a.cand.size || 0);
  if (sizeDiff !== 0) return sizeDiff;

  if (b.eval.score !== a.eval.score) return b.eval.score - a.eval.score;
  return Number(b.cand.seeders || 0) - Number(a.cand.seeders || 0);
}

function mimeForTitle(title: string): string {
  const lower = String(title || "").toLowerCase();
  if (lower.endsWith(".mkv") || /\bmkv\b/.test(lower)) return "video/x-matroska";
  return "video/mp4";
}

// barredItem checks a title Ether has stored, before anything is searched or
// played for it. Titles from AniList carry a mark since the rules exist.
function barredItem(item: Record<string, any>): boolean {
  const anime = /^hentai[_:]/i.test(String(item?.id || "")) || item?.hints?.kind === "hentai" || item?.fields?.content_type === "hentai";
  return barredRecord(item) || (anime && item?.hints?.adultCast !== true);
}

function handleMatch(body: Record<string, any>, settings: PluginSettings) {
  const item = body.item && typeof body.item === "object" ? body.item : {};
  if (barredItem(item)) return jsonResponse(200, { matches: [] });
  const target = targetFromItem(item);
  const supplied: SourceCandidate[] = Array.isArray(body.candidates) ? body.candidates : [];
  const candidates = supplied.length > 0 ? supplied : searchIndexerCandidates(target, settings);

  const matches = candidates
    .map((c) => {
      const res = scoreCandidate(target, c);
      return {
        cand: c,
        eval: res,
        out: {
          candidateRef: candidateRef(c),
          score: res.score,
          reasons: res.reasons,
        },
      };
    })
    .sort((a, b) => {
      if (a.eval.matched !== b.eval.matched) return a.eval.matched ? -1 : 1;
      if (a.eval.matched && b.eval.matched) {
        const cmp = compareRankedCandidates(a, b);
        if (cmp !== 0) return cmp;
      }
      return b.eval.score - a.eval.score;
    })
    .map((x) => x.out);

  return jsonResponse(200, { matches });
}

const KV_RESOLVED = "res:";
const RESOLVE_BUDGET_MS = 1500;

function resolvedKey(item: Record<string, any>): string {
  return KV_RESOLVED + String(item?.id || "");
}

function loadResolved(item: Record<string, any>): any | null {
  try {
    const doc = JSON.parse(kvGet(resolvedKey(item)) || "null");
    return doc && doc.exp > Date.now() ? doc.v : null;
  } catch {
    return null;
  }
}

function storeResolved(item: Record<string, any>, value: unknown, ttlSec: number): void {
  kvPut(resolvedKey(item), JSON.stringify({ exp: Date.now() + ttlSec * 1000, v: value }));
}

// handleResolve answers within Ether's five seconds. Indexers often take
// several seconds a search, so when the searches would run past that, the
// rest run as a preparation job (/ether/job/prepare, minutes long) and Ether
// asks again; the job's answer is then served from KV.
function handleResolve(body: Record<string, any>, settings: PluginSettings) {
  const item = body.item && typeof body.item === "object" ? body.item : {};
  if (barredItem(item)) return jsonResponse(200, { sources: [], ttlSec: 900 });
  const ready = loadResolved(item);
  if (ready) return jsonResponse(200, ready);
  const cut = { short: false };
  const answer = resolveAnswer(item, settings, Date.now() + RESOLVE_BUDGET_MS, cut);
  if (answer.sources.length === 0 && cut.short) {
    return jsonResponse(200, { pending: true, retryInMs: 2000, job: "/ether/job/prepare", sources: [] });
  }
  storeResolved(item, answer, answer.sources.length > 0 ? 900 : 180);
  return jsonResponse(200, answer);
}

function handlePrepareJob(body: Record<string, any>, settings: PluginSettings) {
  const item = body.item && typeof body.item === "object" ? body.item : {};
  if (!item.id || barredItem(item)) return jsonResponse(200, { ok: true, prepared: 0 });
  const answer = resolveAnswer(item, settings, 0);
  storeResolved(item, answer, answer.sources.length > 0 ? 900 : 180);
  return jsonResponse(200, { ok: true, prepared: answer.sources.length });
}

function resolveAnswer(item: Record<string, any>, settings: PluginSettings, deadline: number, cut?: { short: boolean }) {
  const target = targetFromItem(item);
  const candidates = searchIndexerCandidates(target, settings, deadline, cut);

  const ranked = candidates
    .map((cand) => ({ cand, eval: scoreCandidate(target, cand) }))
    .filter((entry) => {
      if (!entry.eval.matched) return false;
      if (!entry.cand.infoHash && !entry.cand.magnet && !entry.cand.nzbUrl) return false;
      if (settings.cachedOnly && !entry.cand.cached && !entry.cand.nzbUrl) return false;
      return true;
    })
    .sort(compareRankedCandidates);

  const sources = ranked.slice(0, 12).map((entry, idx) => {
    const c = entry.cand;
    const candCopy: SourceCandidate =
      !c.resolution && entry.eval.quality.effectiveRes > 0
        ? { ...c, resolution: entry.eval.quality.effectiveRes }
        : c;
    const release: Record<string, unknown> = {
      candidate: candCopy,
    };
    if (c.infoHash) release.infoHash = c.infoHash;
    if (c.magnet) release.magnet = c.magnet;
    if (c.nzbUrl) release.nzbUrl = c.nzbUrl;
    if (typeof c.fileIndex === "number") release.fileIndex = c.fileIndex;
    return {
      id: `rel-${idx + 1}`,
      label: formatSourceLabel(c, entry.eval.quality, idx),
      pattern: "release",
      mime: mimeForTitle(c.title || ""),
      size: c.size || undefined,
      release,
    };
  });

  const debug = {
    queries: tpdbQueries(target),
    candidates: candidates.length,
    top: ranked.slice(0, 8).map((e) => ({
      t: e.cand.title,
      res: e.eval.quality.effectiveRes,
      exp: e.eval.quality.explicitConfirmed,
      sz: e.cand.size || 0,
      cached: Boolean(e.cand.cached),
      nzb: Boolean(e.cand.nzbUrl),
      score: e.eval.score,
    })),
  };
  return { sources, ttlSec: 900, debug };
}

function verifyAccountConnection(apiKey: string): { ok: boolean; detail: string } {
  if (!apiKey) {
    return { ok: false, detail: "Save your personal API token from ThePornDB first." };
  }
  try {
    const doc = tpdbGet("/auth/user", apiKey);
    const id = scalarString(doc?.id || doc?.data?.id);
    if (!id) {
      return { ok: false, detail: "ThePornDB answered without a valid account profile." };
    }
    return { ok: true, detail: "Connected to ThePornDB." };
  } catch (err: any) {
    if (err instanceof TpdbHttpError || err instanceof AniListError) {
      return { ok: false, detail: err.message };
    }
    return { ok: false, detail: "Could not reach ThePornDB." };
  }
}

function handleStatusView(settings: PluginSettings) {
  const hasKey = Boolean(getApiKey());
  const coolingMs = cooldownRemainingMs();
  const kinds = enabledKinds(settings);
  const collectionNames = kinds.map((k) => (k === "jav" ? "JAV" : k === "movie" ? "Movies" : "Scenes"));

  return jsonResponse(200, {
    title: "$t:page_label",
    spec: {
      specVersion: 1,
      layout: "detail",
      header: [{ kind: "page-header", title: "$t:page_label", description: "$t:summary" }],
      body: [
        { kind: "stat-tile", iconKey: "key", accent: "primary", label: "$t:state_label", value: { $: "state" } },
        { kind: "stat-tile", iconKey: "film", accent: "neutral", label: "$t:collections_label", value: { $: "collections" } },
        { kind: "stat-tile", iconKey: "clock", accent: "neutral", label: "$t:cooldown_label", value: { $: "cooldown" } },
        {
          kind: "panel",
          title: "$t:connection_label",
          blocks: [
            { kind: "text", content: "$t:setup_guide" },
            { kind: "widget", widget: "ether.actionButton", props: { label: "$t:test_action", action: "test" } },
          ],
        },
      ],
    },
    data: {
      state: hasKey ? "Token configured" : "Token required in Setup",
      collections: collectionNames.length > 0 ? collectionNames.join(", ") : "None enabled",
      cooldown: coolingMs > 0 ? `Cooling down (${Math.ceil(coolingMs / 1000)}s left)` : "Ready",
    },
  });
}

// handleExpand fills one studio's or performer's whole catalogue when a viewer
// opens it. Ether calls it in the background, stores every page and walks the
// cursor; a studio pages ThePornDB's site filter, a performer pages a name
// search and keeps only titles that credit them.
function handleExpand(body: Record<string, any>, settings: PluginSettings) {
  const facet = String(body.facet || "");
  const value = String(body.value || "").trim();
  const apiKey = getApiKey();
  const kinds = tpdbKinds(settings);
  if (!value || !apiKey || kinds.length === 0 || (facet !== "studios" && facet !== "performers")) {
    return jsonResponse(200, { items: [] });
  }
  const cur = decodeCursor(body.cursor, { k: 0, page: 1 });
  let k = Math.max(0, Math.trunc(Number(cur.k) || 0));
  let page = Math.max(1, Math.trunc(Number(cur.page) || 1));
  const out: Record<string, any>[] = [];
  let siteId = 0;
  if (facet === "studios") {
    siteId = siteIdFor(value, apiKey);
    if (siteId <= 0) return jsonResponse(200, { items: [] });
  }
  const want = value.toLowerCase();
  let fetches = 0;
  // Ether stops a fill at a page with no items, so keep reading until this
  // call has items to return (a performer search page may credit nobody).
  while (k < kinds.length && fetches < 6) {
    const kind = kinds[k];
    const query =
      facet === "studios"
        ? `site_id=${siteId}&site_operation=${encodeURIComponent("Site/Parent")}&orderBy=recently_released`
        : `q=${encodeURIComponent(value)}&orderBy=recently_released`;
    const doc = tpdbGet(`/${COLLECTIONS[kind]}?${query}&page=${page}&per_page=${BROWSE_PER_PAGE}`, apiKey);
    fetches++;
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    for (const row of rows) {
      if (facet === "performers") {
        const cast = Array.isArray(row?.performers) ? row.performers : [];
        const credited = cast.some((p: any) => {
          const names = [p?.name, p?.parent?.name].map((n: any) => String(n || "").toLowerCase());
          return names.includes(want);
        });
        if (!credited) continue;
      }
      if (!keepRecord(kind, row, settings)) continue;
      const item = normalizeRecord(kind, row);
      if (item) out.push(item);
    }
    const lastPage = extractLastPage(doc);
    if (rows.length < BROWSE_PER_PAGE || (lastPage > 0 && page >= lastPage) || page >= 80) {
      k++;
      page = 1;
    } else {
      page++;
      if (out.length > 0) break;
    }
  }
  return jsonResponse(200, k < kinds.length ? { items: out, cursor: encodeCursor({ k, page }) } : { items: out });
}

export function handle(req: PluginRequest) {
  const body = parseBody(req);
  const settings = getSettings(req);

  try {
    if (req.path === "/ether/configure") {
      const errors: Record<string, string> = {};
      if (!settings.includeScenes && !settings.includeMovies && !settings.includeJav && !settings.includeHentai) {
        errors.includeScenes = "Enable at least one collection to sync.";
      }
      if (tpdbKinds(settings).length > 0 && !settings.syncMajorNetworks && settings.extraStudios.length === 0 && !settings.includeAllStudiosRecent) {
        errors.syncMajorNetworks = "Enable major networks, add extra studios, or include recent releases from all studios.";
      }
      return jsonResponse(200, { errors });
    }

    if (req.path === "/ether/health") {
      const hasKey = Boolean(getApiKey());
      const coolingMs = cooldownRemainingMs();
      if (!hasKey && tpdbKinds(settings).length > 0) {
        return jsonResponse(200, {
          status: "attention",
          reason: "Add a personal API token from ThePornDB in Setup.",
        });
      }
      if (coolingMs > 0) {
        return jsonResponse(200, {
          status: "attention",
          reason: `ThePornDB rate limit is cooling down (${Math.ceil(coolingMs / 1000)}s remaining).`,
        });
      }
      return jsonResponse(200, { status: "ok", reason: "" });
    }

    if (req.path === "/ether/v1/setup/account/test") {
      const apiKey = getApiKey(body?.fields?.apiKey);
      return jsonResponse(200, verifyAccountConnection(apiKey));
    }

    if (req.path === "/ether/test") {
      const res = verifyAccountConnection(getApiKey());
      return jsonResponse(200, { ok: res.ok, message: res.detail });
    }

    if (req.path === "/ether/action/test") {
      const res = verifyAccountConnection(getApiKey());
      return jsonResponse(200, { toast: res.detail, refresh: true });
    }

    if (req.path === "/ether/view/status") {
      return handleStatusView(settings);
    }

    if (req.path === "/ether/v1/kinds/adult/browse") {
      return runInBackground(() => handleBrowse(body, settings));
    }
    if (req.path === "/ether/v1/kinds/adult/search") {
      return handleSearch(body, settings);
    }
    if (req.path === "/ether/v1/kinds/adult/expand") {
      // A viewer opening a performer, studio or tag page waits for this, so
      // it is not held to the background share.
      return handleExpand(body, settings);
    }
    if (req.path === "/ether/v1/kinds/adult/changes") {
      return runInBackground(() => handleChanges(body, settings));
    }
    if (req.path.startsWith("/ether/v1/kinds/adult/items/")) {
      const rawId = req.path.slice("/ether/v1/kinds/adult/items/".length);
      return handleDetail(rawId);
    }
    if (req.path === "/ether/v1/kinds/adult/match") {
      return handleMatch(body, settings);
    }
    if (req.path === "/ether/v1/kinds/adult/resolve") {
      return handleResolve(body, settings);
    }
    if (req.path === "/ether/job/prepare") {
      return handlePrepareJob(body, settings);
    }

    return jsonResponse(404, { error: { code: "not_found", message: "Route not found." } });
  } catch (err: any) {
    if (err instanceof TpdbHttpError || err instanceof AniListError) {
      const headers = err.retryAfterSec > 0 ? { "Retry-After": String(err.retryAfterSec) } : undefined;
      return jsonResponse(
        err.status,
        { error: { code: err.status === 429 ? "rate_limited" : "upstream_error", message: err.message } },
        headers,
      );
    }
    return jsonResponse(502, {
      error: { code: "plugin_error", message: `Unexpected error: ${clip(String(err?.message || err), 300)} ${clip(String(err?.stack || ""), 600)}` },
    });
  }
}

(globalThis as any).handle = handle;
