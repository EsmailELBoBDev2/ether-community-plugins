// Public live-cam site client (Chaturbate + CamSoda), favourites store, and
// Live TV lineup/stream/guide builders.
//
// Kept cleanly separated from src/plugin.ts and src/livecams_ui.ts so the same
// listing, search, and on-demand HLS resolution functions can back both the
// Live TV integration + picker UI now and a library live sub-tab in 0.3.17.

declare const ether: any;

export type CamSite = "chaturbate" | "camsoda";
export type CamGenderFilter = "f" | "fc" | "all";

export interface LiveCamSettings {
  enableChaturbate: boolean;
  enableCamSoda: boolean;
  camGenderFilter: CamGenderFilter;
  camTopLimit: number;
  camLiveTvIncludeTop: number;
}

export interface LiveCamRoom {
  id: string;
  site: CamSite;
  siteLabel: string;
  username: string;
  displayName: string;
  subject: string;
  tags: string[];
  viewers: number;
  gender: string;
  thumb: string;
  live: boolean;
  roomUrl: string;
}

export interface PinnedCamModel {
  id: string;
  site: CamSite;
  username: string;
  displayName: string;
  thumb?: string;
  pinnedAt: number;
}

export interface ResolvedLiveStream {
  url: string;
  headers?: Record<string, string>;
  site: CamSite;
  username: string;
  roomStatus: string;
}

export interface ListRoomsOptions {
  site?: "all" | CamSite;
  query?: string;
  limit?: number;
  forceRefresh?: boolean;
  viewBudget?: boolean;
  timeoutMs?: number;
}

export interface ListRoomsResult {
  rooms: LiveCamRoom[];
  fetchedAt: number;
  stale: boolean;
  warnings: string[];
  siteCounts: Record<CamSite, number>;
}

const KV_PINNED_KEY = "livecams:pinned";
const KV_CACHE_PREFIX = "livecams:cache:";
const CACHE_TTL_MS = 60_000;
const MAX_CACHED_ROOMS_PER_SITE = 80;
const MAX_PINNED = 100;
const CHANNEL_NUMBER_START = 901;

const BROWSER_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const VALID_USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;

export function siteLabelFor(site: CamSite): string {
  return site === "chaturbate" ? "Chaturbate" : "CamSoda";
}

export function channelIdFor(site: CamSite, username: string): string {
  const clean = normalizeUsername(username);
  return `${site === "chaturbate" ? "cb" : "cs"}_${clean}`;
}

export function normalizeUsername(raw: string): string {
  return String(raw || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
}

export function isValidUsername(raw: string): boolean {
  const clean = normalizeUsername(raw);
  return clean.length > 0 && VALID_USERNAME_RE.test(clean);
}

export function parseChannelId(rawId: string): { site: CamSite; username: string } | null {
  const clean = String(rawId || "").trim().toLowerCase();
  if (clean.startsWith("cb_")) {
    const u = clean.slice(3);
    return isValidUsername(u) ? { site: "chaturbate", username: u } : null;
  }
  if (clean.startsWith("cs_")) {
    const u = clean.slice(3);
    return isValidUsername(u) ? { site: "camsoda", username: u } : null;
  }
  return null;
}

export function roomUrlFor(site: CamSite, username: string): string {
  const u = encodeURIComponent(normalizeUsername(username));
  return site === "chaturbate"
    ? `https://chaturbate.com/${u}/`
    : `https://www.camsoda.com/${u}`;
}

function kvGetStr(key: string): string {
  if (typeof ether === "undefined" || !ether.kv) return "";
  try {
    const v = ether.kv.get(key);
    return typeof v === "string" ? v : "";
  } catch {
    return "";
  }
}

function kvPutStr(key: string, value: string): void {
  if (typeof ether === "undefined" || !ether.kv) return;
  try {
    ether.kv.put(key, value);
  } catch {
    // Ignore KV persistence errors in read-only checks.
  }
}

function clipText(s: string, max: number): string {
  const clean = String(s || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(0, max - 1)).trimEnd() + "...";
}

function normalizeThumb(raw: unknown): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("https://")) return s;
  if (s.startsWith("//")) return "https:" + s;
  if (s.startsWith("http://")) return "https://" + s.slice("http://".length);
  return "";
}

function fetchJson(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
): { ok: boolean; status: number; data: any; error: string } {
  if (typeof ether === "undefined" || !ether.http || typeof ether.http.fetch !== "function") {
    return { ok: false, status: 0, data: null, error: "HTTP client unavailable" };
  }
  try {
    const resp = ether.http.fetch({
      method: "GET",
      url,
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "application/json, text/plain, */*",
        ...headers,
      },
      timeoutMs,
    });
    const status = Number(resp?.status || 0);
    const body = typeof resp?.body === "string" ? resp.body : "";
    if (status < 200 || status >= 300) {
      return { ok: false, status, data: null, error: `HTTP ${status}` };
    }
    try {
      return { ok: true, status, data: body ? JSON.parse(body) : null, error: "" };
    } catch {
      return { ok: false, status, data: null, error: "Invalid JSON response" };
    }
  } catch (err: any) {
    const msg = String(err?.message || err || "Network error");
    return { ok: false, status: 0, data: null, error: msg };
  }
}

// ---------------------------------------------------------------------------
// Pinned favourites store (persisted in plugin KV)
// ---------------------------------------------------------------------------

export function getPinnedModels(): PinnedCamModel[] {
  const raw = kvGetStr(KV_PINNED_KEY);
  if (!raw) return [];
  try {
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: PinnedCamModel[] = [];
    const seen = new Set<string>();
    for (const item of arr) {
      if (!item || typeof item !== "object") continue;
      const site: CamSite | null =
        item.site === "chaturbate" ? "chaturbate" : item.site === "camsoda" ? "camsoda" : null;
      const username = normalizeUsername(item.username);
      if (!site || !isValidUsername(username)) continue;
      const id = channelIdFor(site, username);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({
        id,
        site,
        username,
        displayName: String(item.displayName || username).trim() || username,
        thumb: normalizeThumb(item.thumb) || undefined,
        pinnedAt: Number(item.pinnedAt) || 0,
      });
    }
    return out;
  } catch {
    return [];
  }
}

function savePinnedModels(models: PinnedCamModel[]): void {
  kvPutStr(KV_PINNED_KEY, JSON.stringify(models.slice(0, MAX_PINNED)));
}

export function pinModel(input: {
  site: CamSite;
  username: string;
  displayName?: string;
  thumb?: string;
}): { ok: boolean; model?: PinnedCamModel; error?: string } {
  const username = normalizeUsername(input.username);
  if (!isValidUsername(username)) {
    return { ok: false, error: "Enter a valid model username." };
  }
  const site: CamSite = input.site === "camsoda" ? "camsoda" : "chaturbate";
  const id = channelIdFor(site, username);
  const existing = getPinnedModels();
  const idx = existing.findIndex((m) => m.id === id);
  const next: PinnedCamModel = {
    id,
    site,
    username,
    displayName: String(input.displayName || username).trim() || username,
    thumb: normalizeThumb(input.thumb) || (idx >= 0 ? existing[idx].thumb : undefined),
    pinnedAt: idx >= 0 ? existing[idx].pinnedAt || Date.now() : Date.now(),
  };
  if (idx >= 0) {
    existing[idx] = next;
  } else {
    if (existing.length >= MAX_PINNED) {
      return { ok: false, error: `Maximum of ${MAX_PINNED} pinned models reached.` };
    }
    existing.push(next);
  }
  savePinnedModels(existing);
  return { ok: true, model: next };
}

export function unpinModel(id: string): { ok: boolean; removed: boolean } {
  const target = String(id || "").trim().toLowerCase();
  const existing = getPinnedModels();
  const filtered = existing.filter((m) => m.id !== target);
  if (filtered.length !== existing.length) {
    savePinnedModels(filtered);
    return { ok: true, removed: true };
  }
  return { ok: true, removed: false };
}

// ---------------------------------------------------------------------------
// Site adapters: Chaturbate & CamSoda public endpoints
// ---------------------------------------------------------------------------

function fetchChaturbateRooms(
  gender: CamGenderFilter,
  query: string,
  limit: number,
  timeoutMs: number,
): { rooms: LiveCamRoom[]; totalCount: number; error: string } {
  const capped = Math.max(1, Math.min(90, Math.trunc(limit || 60)));
  const params = [`limit=${capped}`, "offset=0"];
  if (gender === "f") params.push("genders=f");
  else if (gender === "fc") params.push("genders=f,c");
  if (query) params.push(`keywords=${encodeURIComponent(query)}`);

  const url = `https://chaturbate.com/api/ts/roomlist/room-list/?${params.join("&")}`;
  const res = fetchJson(url, { Referer: "https://chaturbate.com/" }, timeoutMs);
  if (!res.ok) {
    return { rooms: [], totalCount: 0, error: res.error };
  }
  const rawRooms = Array.isArray(res.data?.rooms) ? res.data.rooms : [];
  const rooms: LiveCamRoom[] = [];
  for (const r of rawRooms) {
    if (!r || typeof r !== "object") continue;
    const show = String(r.current_show || "public").toLowerCase();
    if (show && show !== "public") continue;
    const username = normalizeUsername(r.username);
    if (!isValidUsername(username)) continue;
    const tags = Array.isArray(r.tags)
      ? r.tags
          .map((t: any) => String(t || "").trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 6)
      : [];
    rooms.push({
      id: channelIdFor("chaturbate", username),
      site: "chaturbate",
      siteLabel: "Chaturbate",
      username,
      displayName: String(r.username || username).trim() || username,
      subject: clipText(String(r.room_subject || ""), 120),
      tags,
      viewers: Math.max(0, Math.trunc(Number(r.num_users) || 0)),
      gender: String(r.gender || "").toLowerCase(),
      thumb: `https://jpeg.live.mmcdn.com/stream?room=${encodeURIComponent(username)}&f=${Math.floor(Date.now() / 180000)}`,
      live: true,
      roomUrl: roomUrlFor("chaturbate", username),
    });
  }
  return {
    rooms,
    totalCount: Math.max(rooms.length, Math.trunc(Number(res.data?.total_count) || 0)),
    error: "",
  };
}

function matchesCamSodaGender(g: string, filter: CamGenderFilter): boolean {
  const gl = g.toLowerCase();
  if (filter === "all") return true;
  if (filter === "fc") return gl === "f" || gl === "c" || gl === "";
  return gl === "f" || gl === "";
}

function fetchCamSodaBrowseReact(
  gender: CamGenderFilter,
  limit: number,
  timeoutMs: number,
): { rooms: LiveCamRoom[]; totalCount: number; error: string } {
  const params = ["p=1"];
  if (gender === "f") params.push("gender-hide=c,t,m");
  else if (gender === "fc") params.push("gender-hide=t,m");
  const url = `https://www.camsoda.com/api/v1/browse/react?${params.join("&")}`;
  const res = fetchJson(url, { Referer: "https://www.camsoda.com/" }, timeoutMs);
  if (!res.ok) {
    return { rooms: [], totalCount: 0, error: res.error };
  }
  const list = Array.isArray(res.data?.userList) ? res.data.userList : [];
  const rooms: LiveCamRoom[] = [];
  for (const r of list) {
    if (!r || typeof r !== "object") continue;
    const status = String(r.status || "").toLowerCase();
    if (status !== "online") continue;
    if (!r.streamEdgeUrl || !r.streamName) continue;
    const username = normalizeUsername(r.username);
    if (!isValidUsername(username)) continue;
    const tags = Array.isArray(r.flagList)
      ? r.flagList
          .map((t: any) => String(t || "").trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 6)
      : [];
    rooms.push({
      id: channelIdFor("camsoda", username),
      site: "camsoda",
      siteLabel: "CamSoda",
      username,
      displayName: String(r.displayName || r.username || username).trim() || username,
      subject: clipText(String(r.subjectText || ""), 120),
      tags,
      viewers: Math.max(0, Math.trunc(Number(r.connectionCount) || 0)),
      gender: gender === "f" ? "f" : "",
      thumb: normalizeThumb(r.thumbUrl),
      live: true,
      roomUrl: roomUrlFor("camsoda", username),
    });
    if (rooms.length >= limit) break;
  }
  return {
    rooms,
    totalCount: Math.max(rooms.length, Math.trunc(Number(res.data?.totalCount) || 0)),
    error: "",
  };
}

function fetchCamSodaSearchFast(
  gender: CamGenderFilter,
  query: string,
  limit: number,
  timeoutMs: number,
): { rooms: LiveCamRoom[]; totalCount: number; error: string } {
  const q = query.trim().toLowerCase();
  // Use cached or page-1 browse/react (58 KB, ~200ms in QuickJS) rather than
  // parsing the 855 KB browse/online dump inside the 2s view-route budget.
  let pool: LiveCamRoom[] = [];
  const cached = readSiteCache("camsoda", gender);
  if (cached && cached.rooms.length > 0 && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    pool = cached.rooms;
  } else {
    const p1 = fetchCamSodaBrowseReact(gender, 98, Math.min(timeoutMs, 1100));
    if (p1.error) return p1;
    writeSiteCache("camsoda", gender, p1.rooms, p1.totalCount);
    pool = p1.rooms;
  }

  const matched = filterRoomsByQuery(pool, q);
  const seen = new Set(matched.map((r) => r.id));

  // If the query looks like a model handle and wasn't in the top-98 page,
  // probe vtoken (~70ms) so exact handle lookups always find live models.
  const candHandle = normalizeUsername(q);
  if (isValidUsername(candHandle) && !seen.has(channelIdFor("camsoda", candHandle))) {
    const probe = resolveCamSodaStream(candHandle, Math.min(timeoutMs, 800));
    if (probe.url) {
      matched.unshift({
        id: channelIdFor("camsoda", candHandle),
        site: "camsoda",
        siteLabel: "CamSoda",
        username: candHandle,
        displayName: candHandle,
        subject: "Live public room on CamSoda",
        tags: [],
        viewers: 0,
        gender: "",
        thumb: "",
        live: true,
        roomUrl: roomUrlFor("camsoda", candHandle),
      });
    }
  }

  const rooms = matched.slice(0, limit);
  return { rooms, totalCount: matched.length, error: "" };
}

function filterRoomsByQuery(rooms: LiveCamRoom[], query: string): LiveCamRoom[] {
  const q = query.trim().toLowerCase();
  if (!q) return rooms;
  return rooms.filter((r) => {
    if (r.username.includes(q)) return true;
    if (r.displayName.toLowerCase().includes(q)) return true;
    if (r.subject.toLowerCase().includes(q)) return true;
    return r.tags.some((t) => t.includes(q));
  });
}

// ---------------------------------------------------------------------------
// Short-TTL KV cache for fast browse & 2s view-route compliance
// ---------------------------------------------------------------------------

interface CachedSiteRooms {
  fetchedAt: number;
  totalCount: number;
  rooms: LiveCamRoom[];
}

function cacheKey(site: CamSite, gender: CamGenderFilter): string {
  return `${KV_CACHE_PREFIX}${site}:${gender}`;
}

function readSiteCache(site: CamSite, gender: CamGenderFilter): CachedSiteRooms | null {
  const raw = kvGetStr(cacheKey(site, gender));
  if (!raw) return null;
  try {
    const doc = JSON.parse(raw);
    if (!doc || !Array.isArray(doc.rooms)) return null;
    return {
      fetchedAt: Number(doc.fetchedAt) || 0,
      totalCount: Number(doc.totalCount) || doc.rooms.length,
      rooms: doc.rooms,
    };
  } catch {
    return null;
  }
}

function writeSiteCache(
  site: CamSite,
  gender: CamGenderFilter,
  rooms: LiveCamRoom[],
  totalCount: number,
): void {
  const compact: CachedSiteRooms = {
    fetchedAt: Date.now(),
    totalCount,
    rooms: rooms.slice(0, MAX_CACHED_ROOMS_PER_SITE),
  };
  kvPutStr(cacheKey(site, gender), JSON.stringify(compact));
}

// ---------------------------------------------------------------------------
// Unified listing + search API (reusable by 0.3.17 live tab)
// ---------------------------------------------------------------------------

export function listLiveRooms(
  settings: LiveCamSettings,
  opts: ListRoomsOptions = {},
): ListRoomsResult {
  const siteFilter = opts.site || "all";
  const query = String(opts.query || "").trim();
  const limit = Math.max(1, Math.min(100, Math.trunc(opts.limit || settings.camTopLimit || 30)));
  const forceRefresh = Boolean(opts.forceRefresh);
  const viewBudget = Boolean(opts.viewBudget);

  const activeSites: CamSite[] = [];
  if (settings.enableChaturbate && (siteFilter === "all" || siteFilter === "chaturbate")) {
    activeSites.push("chaturbate");
  }
  if (settings.enableCamSoda && (siteFilter === "all" || siteFilter === "camsoda")) {
    activeSites.push("camsoda");
  }

  const perSiteTimeout =
    opts.timeoutMs ||
    (viewBudget ? (activeSites.length > 1 ? 850 : 1400) : 8000);

  const bySite: Record<CamSite, LiveCamRoom[]> = { chaturbate: [], camsoda: [] };
  const warnings: string[] = [];
  const siteCounts: Record<CamSite, number> = { chaturbate: 0, camsoda: 0 };
  let latestFetched = 0;
  let stale = false;
  const now = Date.now();

  for (const site of activeSites) {
    if (query) {
      // Live search bypasses default top-N cache (falls back to cache on error).
      const fetched =
        site === "chaturbate"
          ? fetchChaturbateRooms(settings.camGenderFilter, query, Math.min(limit, 60), perSiteTimeout)
          : fetchCamSodaSearchFast(settings.camGenderFilter, query, Math.min(limit, 60), perSiteTimeout);
      if (!fetched.error) {
        bySite[site].push(...fetched.rooms);
        siteCounts[site] = fetched.rooms.length;
        latestFetched = Math.max(latestFetched, now);
      } else {
        const cached = readSiteCache(site, settings.camGenderFilter);
        if (cached && cached.rooms.length > 0) {
          const matched = filterRoomsByQuery(cached.rooms, query);
          bySite[site].push(...matched);
          siteCounts[site] = matched.length;
          latestFetched = Math.max(latestFetched, cached.fetchedAt);
          stale = true;
        }
        warnings.push(`${siteLabelFor(site)}: ${fetched.error}`);
      }
      continue;
    }

    const cached = readSiteCache(site, settings.camGenderFilter);
    const cacheFresh = cached !== null && now - cached.fetchedAt < CACHE_TTL_MS && !forceRefresh;
    if (cacheFresh && cached) {
      bySite[site].push(...cached.rooms);
      siteCounts[site] = cached.rooms.length;
      latestFetched = Math.max(latestFetched, cached.fetchedAt);
      continue;
    }

    const fetchLimit = Math.max(limit, 60);
    const fetched =
      site === "chaturbate"
        ? fetchChaturbateRooms(settings.camGenderFilter, "", fetchLimit, perSiteTimeout)
        : fetchCamSodaBrowseReact(settings.camGenderFilter, fetchLimit, perSiteTimeout);

    if (!fetched.error) {
      writeSiteCache(site, settings.camGenderFilter, fetched.rooms, fetched.totalCount);
      bySite[site].push(...fetched.rooms);
      siteCounts[site] = fetched.rooms.length;
      latestFetched = Math.max(latestFetched, now);
    } else if (cached && cached.rooms.length > 0) {
      bySite[site].push(...cached.rooms);
      siteCounts[site] = cached.rooms.length;
      latestFetched = Math.max(latestFetched, cached.fetchedAt);
      stale = true;
      warnings.push(`${siteLabelFor(site)}: showing cached snapshot (${fetched.error})`);
    } else {
      warnings.push(`${siteLabelFor(site)}: ${fetched.error}`);
    }
  }

  for (const s of activeSites) {
    bySite[s].sort((a, b) => b.viewers - a.viewers);
  }

  let merged: LiveCamRoom[] = [];
  if (activeSites.length > 1) {
    // Interleave across sites so Chaturbate's higher raw viewer scale does not
    // crowd out CamSoda's top rooms in the combined view.
    let i = 0;
    while (merged.length < limit) {
      let addedAny = false;
      for (const s of activeSites) {
        if (i < bySite[s].length && merged.length < limit) {
          merged.push(bySite[s][i]);
          addedAny = true;
        }
      }
      if (!addedAny) break;
      i++;
    }
  } else if (activeSites.length === 1) {
    merged = bySite[activeSites[0]].slice(0, limit);
  }

  return {
    rooms: merged,
    fetchedAt: latestFetched,
    stale,
    warnings,
    siteCounts,
  };
}

// ---------------------------------------------------------------------------
// On-demand public HLS stream resolution (runs under 3s tune-time deadline)
// ---------------------------------------------------------------------------

function fetchText(
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
): { ok: boolean; status: number; body: string; error: string } {
  if (typeof ether === "undefined" || !ether.http || typeof ether.http.fetch !== "function") {
    return { ok: false, status: 0, body: "", error: "HTTP client unavailable" };
  }
  try {
    const resp = ether.http.fetch({
      method: "GET",
      url,
      headers: {
        "User-Agent": BROWSER_UA,
        ...headers,
      },
      timeoutMs,
    });
    const status = Number(resp?.status || 0);
    const body = typeof resp?.body === "string" ? resp.body : "";
    if (status < 200 || status >= 300) {
      return { ok: false, status, body: "", error: `HTTP ${status}` };
    }
    return { ok: true, status, body, error: "" };
  } catch (err: any) {
    return { ok: false, status: 0, body: "", error: String(err?.message || err || "Network error") };
  }
}

function resolveAbsoluteUrl(baseUrl: string, ref: string): string {
  const trimmed = ref.trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) return trimmed;
  const origMatch = baseUrl.match(/^(https?:\/\/[^/]+)/i);
  if (!origMatch) return "";
  if (trimmed.startsWith("/")) return origMatch[1] + trimmed;
  const dir = baseUrl.split("?")[0].replace(/\/[^/]*$/, "/");
  return dir + trimmed;
}

function exchangeChaturbateMasterForSessionPlaylist(masterUrl: string, timeoutMs: number): string {
  // Chaturbate's llhls.m3u8?token=... uses a single-use bootstrap token;
  // fetching it once yields reusable ?session=<uuid> variant chunklists so
  // multi-pass HLS sniff + probe + ingest never hit 403 on the second read.
  const res = fetchText(
    masterUrl,
    { Referer: "https://chaturbate.com/", Accept: "application/vnd.apple.mpegurl, */*" },
    timeoutMs,
  );
  if (!res.ok || !res.body.includes("#EXTM3U")) {
    return masterUrl;
  }
  let bestUrl = "";
  let bestBw = -1;
  const lines = res.body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line.startsWith("#EXT-X-STREAM-INF:")) continue;
    const bwMatch = line.match(/BANDWIDTH=(\d+)/i);
    const bw = bwMatch ? Number(bwMatch[1]) : 0;
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j].trim();
      if (!next || next.startsWith("#")) continue;
      if (bw >= bestBw) {
        bestBw = bw;
        bestUrl = resolveAbsoluteUrl(masterUrl, next);
      }
      break;
    }
  }
  return bestUrl || masterUrl;
}

function resolveChaturbateStream(username: string, timeoutMs: number): ResolvedLiveStream {
  const clean = normalizeUsername(username);
  const url = `https://chaturbate.com/api/chatvideocontext/${encodeURIComponent(clean)}/`;
  const res = fetchJson(
    url,
    { Referer: `https://chaturbate.com/${encodeURIComponent(clean)}/` },
    Math.min(timeoutMs, 1400),
  );
  if (!res.ok || !res.data || typeof res.data !== "object") {
    return {
      url: "",
      site: "chaturbate",
      username: clean,
      roomStatus: res.error || "unavailable",
    };
  }
  const status = String(res.data.room_status || "offline").toLowerCase();
  const hls = typeof res.data.hls_source === "string" ? res.data.hls_source.trim() : "";
  if (status === "public" && hls.startsWith("https://")) {
    // Ether 0.3.17+ reuses the sniffed master playlist, so returning the master
    // llhls.m3u8?token=... directly preserves both HD video and AAC audio.
    return {
      url: hls,
      headers: {
        Referer: "https://chaturbate.com/",
        "User-Agent": BROWSER_UA,
      },
      site: "chaturbate",
      username: clean,
      roomStatus: "public",
    };
  }
  return {
    url: "",
    site: "chaturbate",
    username: clean,
    roomStatus: status || "offline",
  };
}

function resolveCamSodaStream(username: string, timeoutMs: number): ResolvedLiveStream {
  const clean = normalizeUsername(username);
  const guestId = 10000 + Math.floor(Math.random() * 89999);
  const url = `https://www.camsoda.com/api/v1/video/vtoken/${encodeURIComponent(clean)}?username=guest_${guestId}`;
  const res = fetchJson(
    url,
    { Referer: `https://www.camsoda.com/${encodeURIComponent(clean)}` },
    timeoutMs,
  );
  if (!res.ok || !res.data || typeof res.data !== "object") {
    return {
      url: "",
      site: "camsoda",
      username: clean,
      roomStatus: res.error || "unavailable",
    };
  }
  const edges = Array.isArray(res.data.edge_servers) ? res.data.edge_servers : [];
  const streamName = typeof res.data.stream_name === "string" ? res.data.stream_name.trim() : "";
  const token = typeof res.data.token === "string" ? res.data.token.trim() : "";
  const statusStr = String(res.data.status ?? "").toLowerCase();

  if (edges.length > 0 && streamName && token && statusStr !== "private" && statusStr !== "offline") {
    const edge = String(edges[0]).replace(/^https?:\/\//, "").replace(/\/+$/, "");
    const encTok = encodeURIComponent(token);
    const streamHeaders = {
      Referer: "https://www.camsoda.com/",
      Origin: "https://www.camsoda.com",
      "User-Agent": BROWSER_UA,
    };
    // Probe Flussonic's index.m3u8 to select the highest-resolution video track
    // + audio track (e.g. tracks-v4a2/mono.m3u8) instead of bare mono.m3u8 which
    // packs 144p..720p into a single MPEG-TS with 144p first.
    let trackPrefix = "";
    try {
      const masterUrl = `https://${edge}/${streamName}_v1/index.m3u8?token=${encTok}`;
      const mRes = ether.http.fetch({
        method: "GET",
        url: masterUrl,
        headers: streamHeaders,
        timeoutMs: Math.min(timeoutMs, 1000),
      });
      if (mRes && mRes.status >= 200 && mRes.status < 300 && typeof mRes.body === "string") {
        const lines = mRes.body.split(/\r?\n/);
        let bestVideo = "";
        let bestPixels = -1;
        let audioTrack = "";
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim();
          if (line.startsWith("#EXT-X-MEDIA:") && line.includes("TYPE=AUDIO")) {
            const am = line.match(/tracks-(a\d+)\//);
            if (am && (!audioTrack || line.includes("DEFAULT=YES"))) {
              audioTrack = am[1];
            }
          } else if (line.startsWith("#EXT-X-STREAM-INF:")) {
            const rm = line.match(/RESOLUTION=(\d+)x(\d+)/);
            const pixels = rm ? Number(rm[1]) * Number(rm[2]) : 0;
            const nextLine = (lines[i + 1] || "").trim();
            const vm = nextLine.match(/tracks-(v\d+)\//);
            if (vm && pixels >= bestPixels) {
              bestPixels = pixels;
              bestVideo = vm[1];
            }
          }
        }
        if (bestVideo) {
          trackPrefix = `tracks-${bestVideo}${audioTrack}/`;
        }
      }
    } catch {
      // Fall back to bare mono.m3u8 if master probe fails or edge host differs.
    }
    const hlsUrl = `https://${edge}/${streamName}_v1/${trackPrefix}mono.m3u8?token=${encTok}`;
    return {
      url: hlsUrl,
      headers: streamHeaders,
      site: "camsoda",
      username: clean,
      roomStatus: "public",
    };
  }

  return {
    url: "",
    site: "camsoda",
    username: clean,
    roomStatus: statusStr || "offline",
  };
}

export function resolveLiveStream(channelId: string, timeoutMs = 3600): ResolvedLiveStream | null {
  const parsed = parseChannelId(channelId);
  if (!parsed) return null;
  if (parsed.site === "chaturbate") {
    return resolveChaturbateStream(parsed.username, timeoutMs);
  }
  return resolveCamSodaStream(parsed.username, timeoutMs);
}

// ---------------------------------------------------------------------------
// Library "live" sub-tab handlers (/ether/v1/kinds/adult/live & /live/resolve)
// ---------------------------------------------------------------------------

export function buildLiveTabPage(
  body: Record<string, any>,
  settings: LiveCamSettings,
): {
  items: Array<Record<string, unknown>>;
  filters: Array<{ key: string; label: string }>;
  nextCursor?: string;
} {
  const rawFilter = String(body?.filter || "all").trim().toLowerCase();
  const siteFilter: "all" | CamSite =
    rawFilter === "chaturbate" ? "chaturbate" : rawFilter === "camsoda" ? "camsoda" : "all";
  const query = String(body?.q || "").trim();
  const limitRaw = Number(body?.limit);
  const pageLimit =
    Number.isFinite(limitRaw) && limitRaw > 0 ? Math.max(1, Math.min(60, Math.trunc(limitRaw))) : 30;
  const cursorRaw = Number(body?.cursor);
  const offset = Number.isFinite(cursorRaw) && cursorRaw > 0 ? Math.trunc(cursorRaw) : 0;

  const poolTarget = Math.min(120, Math.max(offset + pageLimit + 1, 80));
  const listed = listLiveRooms(settings, {
    site: siteFilter,
    query,
    limit: poolTarget,
    timeoutMs: 3800,
  });

  const slice = listed.rooms.slice(offset, offset + pageLimit);
  const items = slice.map((room) => {
    const out: Record<string, unknown> = {
      id: room.id,
      title: room.displayName || room.username,
      badge: room.siteLabel,
      viewers: room.viewers,
      live: true,
    };
    if (room.subject) out.subtitle = room.subject.slice(0, 140);
    if (room.tags.length > 0) out.tags = room.tags.slice(0, 6);
    if (room.thumb) out.thumb = room.thumb;
    return out;
  });

  const filters: Array<{ key: string; label: string }> = [{ key: "all", label: "All Sites" }];
  if (settings.enableChaturbate) filters.push({ key: "chaturbate", label: "Chaturbate" });
  if (settings.enableCamSoda) filters.push({ key: "camsoda", label: "CamSoda" });

  const nextOffset = offset + slice.length;
  const resp: {
    items: Array<Record<string, unknown>>;
    filters: Array<{ key: string; label: string }>;
    nextCursor?: string;
  } = { items, filters };
  if (nextOffset < listed.rooms.length && slice.length === pageLimit) {
    resp.nextCursor = String(nextOffset);
  }
  return resp;
}

export function buildLiveTabResolve(body: Record<string, any>): {
  status: number;
  body: Record<string, unknown>;
} {
  const id = String(body?.id || "").trim();
  const resolved = resolveLiveStream(id, 3600);
  if (!resolved) {
    return {
      status: 404,
      body: { error: { code: "not_found", message: "Unknown live cam room." } },
    };
  }
  if (!resolved.url) {
    return {
      status: 404,
      body: {
        error: {
          code: "offline",
          message: `${resolved.username} is not streaming publicly (${resolved.roomStatus}).`,
        },
      },
    };
  }
  return {
    status: 200,
    body: {
      url: resolved.url,
      headers: resolved.headers,
      mime: "application/vnd.apple.mpegurl",
      title: `${resolved.username} · ${siteLabelFor(resolved.site)}`,
    },
  };
}

// ---------------------------------------------------------------------------
// Live TV adapter helpers (/ether/channels.json, /ether/guide/{id}.json, /ether/test)
// ---------------------------------------------------------------------------

function buildProgrammesForChannel(
  displayName: string,
  siteLabel: string,
  liveRoom: LiveCamRoom | undefined,
  fromMs?: number,
  toMs?: number,
) {
  const now = Date.now();
  const slotMs = 30 * 60 * 1000;
  const start = fromMs && fromMs > 0 ? Math.floor(fromMs / slotMs) * slotMs : Math.floor(now / slotMs) * slotMs;
  const endLimit = toMs && toMs > start ? toMs : start + 2 * 60 * 60 * 1000;
  const title = liveRoom
    ? `${displayName} (Live · ${formatViewers(liveRoom.viewers)} viewers)`
    : `${displayName} (Offline)`;
  const summary = liveRoom
    ? liveRoom.subject || `Public live room on ${siteLabel}.`
    : `Pinned ${siteLabel} channel. Tune when live to start playback.`;

  const out: Record<string, unknown>[] = [];
  let cur = start;
  const blockMs = 60 * 60 * 1000;
  for (let i = 0; i < 6 && cur < endLimit; i++) {
    const next = cur + blockMs;
    const entry: Record<string, unknown> = {
      title,
      summary,
      start: new Date(cur).toISOString(),
      end: new Date(next).toISOString(),
    };
    if (liveRoom?.thumb) entry.thumb = liveRoom.thumb;
    out.push(entry);
    cur = next;
  }
  return out;
}

export function formatViewers(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  return Math.trunc(n).toLocaleString("en-US");
}

export function buildLiveTvChannels(settings: LiveCamSettings): Record<string, unknown>[] {
  const pinned = getPinnedModels();
  const wantTop = Math.max(0, Math.min(50, Math.trunc(settings.camLiveTvIncludeTop || 0)));

  // Refresh live room map (catches offline check_dependency cleanly).
  const liveFetchLimit = Math.max(60, wantTop + 20);
  const liveResult = listLiveRooms(settings, {
    site: "all",
    limit: liveFetchLimit,
    timeoutMs: 6000,
  });
  const liveById = new Map<string, LiveCamRoom>();
  for (const room of liveResult.rooms) {
    liveById.set(room.id, room);
  }

  const channels: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  let num = CHANNEL_NUMBER_START;

  // 1. Pinned favourites always come first (even if currently offline).
  for (const pin of pinned) {
    if (pin.site === "chaturbate" && !settings.enableChaturbate) continue;
    if (pin.site === "camsoda" && !settings.enableCamSoda) continue;
    if (seen.has(pin.id)) continue;
    seen.add(pin.id);
    const live = liveById.get(pin.id);
    const sLabel = siteLabelFor(pin.site);
    const thumb = live?.thumb || pin.thumb || "";
    const ch: Record<string, unknown> = {
      id: pin.id,
      name: live?.displayName || pin.displayName,
      number: num++,
      group: `Live Cams · ${sLabel}`,
      guideId: pin.id,
      rating: "NC-17",
      openId: pin.id,
      streams: [
        {
          id: pin.id,
          name: `${sLabel} public HLS`,
          openId: pin.id,
          priority: 0,
        },
      ],
      programmes: buildProgrammesForChannel(
        live?.displayName || pin.displayName,
        sLabel,
        live,
      ),
    };
    if (thumb) ch.logo = thumb;
    channels.push(ch);
  }

  // 2. Optionally include Top N live rooms across enabled sites.
  if (wantTop > 0) {
    let added = 0;
    for (const room of liveResult.rooms) {
      if (added >= wantTop) break;
      if (seen.has(room.id)) continue;
      seen.add(room.id);
      const ch: Record<string, unknown> = {
        id: room.id,
        name: room.displayName,
        number: num++,
        group: `Live Cams · Top ${room.siteLabel}`,
        guideId: room.id,
        rating: "NC-17",
        openId: room.id,
        streams: [
          {
            id: room.id,
            name: `${room.siteLabel} public HLS`,
            openId: room.id,
            priority: 0,
          },
        ],
        programmes: buildProgrammesForChannel(room.displayName, room.siteLabel, room),
      };
      if (room.thumb) ch.logo = room.thumb;
      channels.push(ch);
      added++;
    }
  }

  return channels;
}

export function buildChannelGuide(
  channelId: string,
  fromIso: string,
  toIso: string,
  settings: LiveCamSettings,
): Record<string, unknown>[] {
  const parsed = parseChannelId(channelId);
  if (!parsed) return [];

  const fromMs = fromIso ? Date.parse(fromIso) : 0;
  const toMs = toIso ? Date.parse(toIso) : 0;

  // Look up cached live info first so guide calls are instantaneous.
  const cached = readSiteCache(parsed.site, settings.camGenderFilter);
  const id = channelIdFor(parsed.site, parsed.username);
  const liveRoom = cached?.rooms.find((r) => r.id === id);
  const pinned = getPinnedModels().find((p) => p.id === id);
  const displayName = liveRoom?.displayName || pinned?.displayName || parsed.username;

  return buildProgrammesForChannel(
    displayName,
    siteLabelFor(parsed.site),
    liveRoom,
    Number.isFinite(fromMs) ? fromMs : 0,
    Number.isFinite(toMs) ? toMs : 0,
  );
}

export function testLiveCamSites(settings: LiveCamSettings): { ok: boolean; message: string } {
  const parts: string[] = [];
  let anyOk = false;
  let anyEnabled = false;

  if (settings.enableChaturbate) {
    anyEnabled = true;
    const cb = fetchChaturbateRooms(settings.camGenderFilter, "", 3, 5000);
    if (!cb.error) {
      anyOk = true;
      parts.push(`Chaturbate ok (${formatViewers(cb.totalCount)} live)`);
    } else {
      parts.push(`Chaturbate failed (${cb.error})`);
    }
  }

  if (settings.enableCamSoda) {
    anyEnabled = true;
    const cs = fetchCamSodaBrowseReact(settings.camGenderFilter, 3, 5000);
    if (!cs.error) {
      anyOk = true;
      parts.push(`CamSoda ok (${formatViewers(cs.totalCount)} live)`);
    } else {
      parts.push(`CamSoda failed (${cs.error})`);
    }
  }

  if (!anyEnabled) {
    return { ok: true, message: "No live cam sites are enabled in plugin settings." };
  }
  return { ok: anyOk, message: parts.join("; ") + "." };
}
