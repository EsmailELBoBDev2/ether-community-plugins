// Hentai (adult anime) for the Adult library, from AniList.
//
// ThePornDB has no real hentai listings: its "Hentai" tag is used for live-action
// cosplay studios and 3D animation. AniList lists adult anime (isAdult) with
// episodes, dates, studios and genres, free and without an account.
//
// Each episode becomes one playable video in the flat Adult library, typed
// content_type "hentai". Releases are matched by series title and episode number.

import { barredAnime } from "./barred";

declare const ether: any;

export interface HentaiSettings {
  includeHentai: boolean;
  hentaiTitles: number;
  hentaiOrder: "popular" | "newest";
  hentaiCategory: string;
}

export interface HentaiTarget {
  title: string;
  aliases: string[];
  year: number;
  episode: number;
  episodes: number;
}

const ANILIST = "https://graphql.anilist.co";
const PER_PAGE = 50;
const MAX_EPISODES_PER_TITLE = 26;
// AniList allows 90 requests a minute and drops to 30 when it is under load.
const PER_MINUTE = 25;
const KV_WINDOW = "anilist:window";
const KV_UNTIL = "anilist:until";

export class AniListError extends Error {
  status: number;
  retryAfterSec: number;
  constructor(status: number, message: string, retryAfterSec = 0) {
    super(message);
    this.name = "AniListError";
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

const MEDIA_FIELDS = `id title{romaji english native} synonyms format status episodes duration
  startDate{year month day} description(asHtml:false) coverImage{extraLarge large}
  bannerImage genres tags{name rank isMediaSpoiler} averageScore
  studios(isMain:true){nodes{name}} nextAiringEpisode{episode} updatedAt`;

function kvGet(key: string): string {
  try {
    const v = ether.kv.get(key);
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function kvPut(key: string, value: string): void {
  try {
    ether.kv.put(key, value);
  } catch {
    // KV is an optimisation here.
  }
}

function gate(): void {
  const now = Date.now();
  const until = Number(kvGet(KV_UNTIL)) || 0;
  if (until > now) {
    throw new AniListError(429, "AniList asked us to slow down. Retrying shortly.", Math.ceil((until - now) / 1000));
  }
  const win = Math.floor(now / 60000);
  let st = { w: win, n: 0 };
  try {
    const p = JSON.parse(kvGet(KV_WINDOW) || "null");
    if (p && p.w === win) st = p;
  } catch {
    // start a new window
  }
  if (st.n >= PER_MINUTE) {
    throw new AniListError(429, "Pacing requests to AniList.", Math.ceil(60 - (now % 60000) / 1000) + 1);
  }
  st.n++;
  kvPut(KV_WINDOW, JSON.stringify(st));
}

function headerValue(headers: unknown, name: string): string {
  if (!headers || typeof headers !== "object") return "";
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (k.toLowerCase() === name) return String(Array.isArray(v) ? v[0] : v);
  }
  return "";
}

export function anilist(query: string, variables: Record<string, unknown>): any {
  gate();
  let resp: any;
  try {
    resp = ether.http.fetch({
      method: "POST",
      url: ANILIST,
      headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "Ether/AdultPlugin" },
      body: JSON.stringify({ query, variables }),
      timeoutMs: 15000,
    });
  } catch (err: any) {
    throw new AniListError(503, "AniList could not be reached.", 20);
  }
  const status = Number(resp?.status || 0);
  if (status === 429) {
    const wait = Math.max(5, Math.min(120, Number(headerValue(resp?.headers, "retry-after")) || 60));
    kvPut(KV_UNTIL, String(Date.now() + wait * 1000));
    throw new AniListError(429, "AniList asked us to slow down. Retrying shortly.", wait + 1);
  }
  if (status < 200 || status >= 300) {
    throw new AniListError(status === 404 ? 404 : 502, `AniList answered HTTP ${status}.`, status >= 500 ? 30 : 0);
  }
  let doc: any;
  try {
    doc = typeof resp.body === "string" ? JSON.parse(resp.body) : resp.body;
  } catch {
    throw new AniListError(502, "AniList sent an answer that could not be read.", 30);
  }
  if (doc?.errors?.length && !doc?.data) {
    throw new AniListError(502, `AniList: ${String(doc.errors[0]?.message || "query failed").slice(0, 200)}`);
  }
  return doc?.data || {};
}

function clip(s: string, max: number): string {
  return s.length > max ? s.slice(0, max) : s;
}

function stripHtml(s: unknown): string {
  return String(s || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function fnv(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function httpsImage(u: unknown): string {
  const s = String(u || "");
  return /^https:\/\/[^\s"']+$/.test(s) ? s : "";
}

function episodeCount(m: any): number {
  let n = Number(m?.episodes) || 0;
  if (!n && m?.nextAiringEpisode?.episode) n = Number(m.nextAiringEpisode.episode) - 1;
  if (!n && (m?.status === "FINISHED" || m?.format === "MOVIE")) n = 1;
  return Math.max(0, Math.min(MAX_EPISODES_PER_TITLE, n));
}

function seriesTitle(m: any): string {
  return String(m?.title?.romaji || m?.title?.english || m?.title?.native || "").trim();
}

// episodeIds are the ids the episodes of a title are stored under.
export function episodeIds(m: any): string[] {
  const id = Number(m?.id) || 0;
  return id ? Array.from({ length: episodeCount(m) }, (_, i) => `hentai_${id}-${i + 1}`) : [];
}

// episodeItems turns one AniList title into its playable episode videos. A
// title that must not be listed has none.
export function episodeItems(m: any): Record<string, any>[] {
  const id = Number(m?.id) || 0;
  const title = seriesTitle(m);
  if (!id || !title || barredAnime(m)) return [];
  const count = episodeCount(m);
  if (count <= 0) return [];

  const y = Number(m?.startDate?.year) || 0;
  const mo = Number(m?.startDate?.month) || 1;
  const d = Number(m?.startDate?.day) || 1;
  const date = y ? `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
  const released = date ? Math.floor(Date.parse(date + "T00:00:00Z") / 1000) : 0;

  const aliases: string[] = [];
  for (const a of [m?.title?.english, ...(Array.isArray(m?.synonyms) ? m.synonyms : [])]) {
    const s = String(a || "").trim();
    if (s && s.toLowerCase() !== title.toLowerCase() && !aliases.some((x) => x.toLowerCase() === s.toLowerCase()) && aliases.length < 8) {
      aliases.push(clip(s, 300));
    }
  }

  const tags: string[] = [];
  for (const g of Array.isArray(m?.genres) ? m.genres : []) {
    const s = String(g || "").trim();
    if (s && !tags.includes(s)) tags.push(s);
  }
  for (const t of Array.isArray(m?.tags) ? m.tags : []) {
    if (!t || t.isMediaSpoiler || Number(t.rank) < 60) continue;
    const s = String(t.name || "").trim();
    if (s && !tags.includes(s) && tags.length < 25) tags.push(s);
  }
  if (!tags.includes("Hentai")) tags.unshift("Hentai");

  const studios: string[] = [];
  for (const s of Array.isArray(m?.studios?.nodes) ? m.studios.nodes : []) {
    const name = String(s?.name || "").trim();
    if (name && !studios.includes(name)) studios.push(name);
  }

  const poster = httpsImage(m?.coverImage?.extraLarge) || httpsImage(m?.coverImage?.large);
  const backdrop = httpsImage(m?.bannerImage);
  const art: Array<{ role: string; url: string }> = [];
  if (poster) art.push({ role: "poster", url: poster });
  if (backdrop) art.push({ role: "backdrop", url: backdrop });

  const summary = clip(stripHtml(m?.description), 20000);
  const score = Number(m?.averageScore) || 0;
  const durationSec = Math.max(0, Math.min(4 * 3600, (Number(m?.duration) || 0) * 60));

  const out: Record<string, any>[] = [];
  for (let ep = 1; ep <= count; ep++) {
    const itemTitle = count > 1 ? `${title} - Episode ${ep}` : title;
    const fields: Record<string, unknown> = { content_type: "hentai", tags };
    if (date) fields.release_date = date;
    if (studios.length) fields.studios = studios;
    if (durationSec) fields.duration = durationSec;
    const item: Record<string, any> = {
      id: `hentai_${id}-${ep}`,
      level: "video",
      playable: true,
      title: clip(itemTitle, 1000),
      etag: fnv(`adult-cast|${id}|${ep}|${m?.updatedAt || ""}|${title}|${count}|${poster}`),
      externalIds: { anilist: String(id) },
      fields,
      hints: { kind: "hentai", adultCast: true, anilistId: id, title, aliases, episode: ep, episodes: count, date, format: String(m?.format || "") },
    };
    if (summary) item.summary = summary;
    if (y) item.year = y;
    if (released > 0) item.released = released;
    if (score > 0) item.rating = Math.round(score) / 10;
    if (art.length) item.art = art;
    out.push(item);
  }
  return out;
}

// browsePage reads one AniList page (50 titles) of adult anime.
export function browsePage(page: number, order: "popular" | "newest"): { media: any[]; hasNext: boolean } {
  const sort = order === "newest" ? "START_DATE_DESC" : "POPULARITY_DESC";
  const data = anilist(
    `query($page:Int,$per:Int,$sort:[MediaSort]){Page(page:$page,perPage:$per){pageInfo{hasNextPage}
      media(type:ANIME,isAdult:true,sort:$sort,status_in:[FINISHED,RELEASING]){${MEDIA_FIELDS}}}}`,
    { page, per: PER_PAGE, sort: [sort] },
  );
  const media = Array.isArray(data?.Page?.media) ? data.Page.media : [];
  return { media, hasNext: Boolean(data?.Page?.pageInfo?.hasNextPage) };
}

// recentlyUpdated lists titles AniList changed since the given unix time, newest first.
export function recentlyUpdated(sinceSec: number): any[] {
  const data = anilist(
    `query($per:Int){Page(page:1,perPage:$per){media(type:ANIME,isAdult:true,sort:[UPDATED_AT_DESC],status_in:[FINISHED,RELEASING]){${MEDIA_FIELDS}}}}`,
    { per: PER_PAGE },
  );
  const media = Array.isArray(data?.Page?.media) ? data.Page.media : [];
  return media.filter((m: any) => Number(m?.updatedAt) >= sinceSec);
}

export function search(query: string, limit: number): any[] {
  const data = anilist(
    `query($q:String,$per:Int){Page(page:1,perPage:$per){media(type:ANIME,isAdult:true,search:$q){${MEDIA_FIELDS}}}}`,
    { q: query, per: Math.max(1, Math.min(25, limit)) },
  );
  return Array.isArray(data?.Page?.media) ? data.Page.media : [];
}

// lookupMal finds a show by its MyAnimeList id (AniList stores it as idMal).
export function lookupMal(idMal: number): any | null {
  const data = anilist(`query($id:Int){Media(idMal:$id,type:ANIME){${MEDIA_FIELDS} isAdult}}`, { id: idMal });
  const m = data?.Media;
  return m && m.isAdult ? m : null;
}

export function lookup(id: number): any | null {
  const data = anilist(`query($id:Int){Media(id:$id,type:ANIME){${MEDIA_FIELDS} isAdult}}`, { id });
  const m = data?.Media;
  return m && m.isAdult ? m : null;
}

// ---------------------------------------------------------------------------
// Release matching
// ---------------------------------------------------------------------------

function words(s: string): string {
  return String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function hentaiQueries(t: HentaiTarget): string[] {
  const out: string[] = [];
  const add = (s: string) => {
    const q = String(s || "").replace(/[!?:"()[\]]/g, " ").replace(/\s+/g, " ").trim();
    // Indexers search Latin release names; a Japanese or Chinese title finds nothing.
    if (!/[a-z]{3}/i.test(q)) return;
    if (q && !out.some((x) => x.toLowerCase() === q.toLowerCase()) && out.length < 4) out.push(q);
  };
  add(t.title);
  if (t.episodes > 1) add(`${t.title} ${String(t.episode).padStart(2, "0")}`);
  for (const a of t.aliases) add(a);
  return out;
}

// numbersAfter returns the numbers that follow the matched title in a release
// name, skipping resolution, codec and year tokens.
function numbersAfter(rest: string): number[] {
  const nums: number[] = [];
  const toks = rest.split(" ").filter(Boolean);
  for (let i = 0; i < toks.length && nums.length < 3; i++) {
    let tok = toks[i];
    if (/^(ep|e|episode|vol|volume|part|pt|ova|no)$/.test(tok)) continue;
    const m = /^(?:ep|e|vol|v|ova|pt)?(\d{1,3})$/.exec(tok);
    if (m) {
      nums.push(Number(m[1]));
      continue;
    }
    if (/^(19|20)\d{2}$/.test(tok) || /^\d{3,4}p$/.test(tok)) break;
    break;
  }
  return nums;
}

// matchHentaiRelease returns "" when releaseName is this episode, otherwise the reason it is not.
export function matchHentaiRelease(t: HentaiTarget, releaseName: string): string {
  const raw = String(releaseName || "");
  // Drop a leading [Group] tag and anything in brackets, which never carries the title.
  const name = " " + words(raw.replace(/\[[^\]]*\]/g, " ").replace(/\([^)]*\)/g, " ")) + " ";
  if (!name.trim()) return "Empty release title";
  if (/\b(batch|complete|collection)\b/.test(name) && t.episodes > 1) {
    return "Batch release of several episodes";
  }

  let rest = "";
  let matched = "";
  for (const title of [t.title, ...t.aliases]) {
    const w = words(title);
    if (!w) continue;
    const at = name.indexOf(" " + w + " ");
    if (at >= 0) {
      matched = w;
      rest = name.slice(at + w.length + 2);
      break;
    }
  }
  if (!matched) return "Title does not match";

  const yearHit = /\b(19|20)(\d{2})\b/.exec(rest);
  if (yearHit && t.year > 0 && Math.abs(Number(yearHit[1] + yearHit[2]) - t.year) > 1) {
    return "Release year does not match";
  }

  const nums = numbersAfter(rest);
  if (t.episodes <= 1) {
    // A single-episode title: a following number is a sequel or another
    // episode, unless it is 1.
    if (nums.length > 0 && nums[0] !== 1) return "Different episode or sequel";
    return "";
  }
  if (nums.length === 0) return "Episode number missing";
  // "Title 2 - 01" is the second series, not episode 2 of the first.
  if (nums.length >= 2 && !/\d$/.test(matched)) return "Sequel series, not this one";
  if (nums[0] !== t.episode) return `Different episode (${nums[0]})`;
  return "";
}
