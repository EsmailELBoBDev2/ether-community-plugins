// Dragon Ball Z Recut for Ether.
//
// Dragon Ball Z Recut is Team Kienzan's fan edit of Dragon Ball Z, cut to
// follow the manga (filler removed, padding shortened, Japanese broadcast
// audio and Shunsuke Kikuchi's score kept). It isn't on TMDB or TheTVDB, so
// this plugin adds it as its own library: the show, its four arcs as seasons
// (Saiyan, Freeza, Cell, Buu), the "Best of Filler" extras as Specials, and
// 128 episodes.
//
// The episode list is fixed (Team Kienzan's spreadsheet: arc, manga chapters
// and original episodes covered), so it ships with the plugin. Artwork comes
// from Ether's own TMDB catalogue (Dragon Ball Z, TMDB 12971); the plugin
// makes no outbound requests of its own.
//
// Playback works like the One Pace plugin (willych/ether-plugin-one-pace,
// MIT), whose approach this follows: episodes play from releases the owner's
// own indexers find (Usenet, or torrents through the owner's debrid
// service), through Ether's usual pipeline. The plugin ships no torrent
// hashes or links. Team Kienzan releases the whole show as one pack per
// quality ("[Team Kienzan] Dragon Ball Z Recut [480p-Lite][x264][V3]"), with
// every episode named "Dragon Ball Z Recut - 001 [V3][480p-Lite].mkv", so one
// search and one file listing cover every episode. Indexer search is too slow
// for Ether's 5 s resolve budget: the first play answers "pending" and starts
// the preparation job /ether/job/search; later plays read what it stored.

const KIND = "dbzrecut";
const SHOW_ID = "dbz-recut";
const DBZ_TMDB = 12971;
const DAY_MS = 24 * 60 * 60 * 1000;
const ITEMS_VERSION = 1;

// Team Kienzan's arcs, from the project's spreadsheet.
const ARCS = [
  { arc: 1, title: "Saiyan", first: 1, last: 16, chapters: "195-243", anime: "1-8, 11, 14, 17-36", ogMinutes: 740, minutes: 443, art: ["saiyan"] },
  { arc: 2, title: "Freeza", first: 17, last: 50, chapters: "243-329", anime: "37-40, 42-107", ogMinutes: 1728, minutes: 929, art: ["frieza", "freeza", "namek"] },
  { arc: 3, title: "Cell", first: 51, last: 87, chapters: "329-420", anime: "118-123, 125-169, 172-194", ogMinutes: 1827, minutes: 1034, art: ["cell", "android"] },
  { arc: 4, title: "Buu", first: 88, last: 128, chapters: "421-519", anime: "200-201, 204-287, 289-291", ogMinutes: 2198, minutes: 1248, art: ["buu", "majin", "boo"] },
];

// Specials (season 0): the five "Best of Filler" episodes, each watched right
// after the episode before it, and the alternate cut of episode 49.
const EXTRAS = [
  { tag: "005.5", after: 5, title: "Best of Filler: after episode 5" },
  { tag: "026.5", after: 26, title: "Best of Filler: after episode 26" },
  { tag: "049alt", after: 49, alt: true, title: "Episode 49 (alternate cut)" },
  { tag: "050.5", after: 50, title: "Best of Filler: after episode 50" },
  { tag: "054.5", after: 54, title: "Best of Filler: after episode 54" },
  { tag: "078.5", after: 78, title: "Best of Filler: after episode 78" },
];

const SHOW_SUMMARY =
  "Team Kienzan's fan edit of Dragon Ball Z, aligned with the manga: filler scenes removed, padding shortened and scenes put back in the manga's order, while keeping the Japanese broadcast audio, the Japanese cast and Shunsuke Kikuchi's score. 128 episodes over four arcs, about 61 hours against the original's 120.";

// ---------- small helpers ----------

const ok = (body) => ({ status: 200, body });
const fail = (status, code, message) => ({ status, body: { error: { code, message } } });
const text = (v) => (typeof v === "string" ? v.trim() : "");
const pad3 = (n) => String(n).padStart(3, "0");

function bodyOf(req) {
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body || "{}");
    } catch {
      return {};
    }
  }
  return req.body || {};
}

function settings(req) {
  if (req.settings && typeof req.settings === "object") return req.settings;
  try {
    return ether.settings.get() || {};
  } catch {
    return {};
  }
}

function kvGet(key) {
  try {
    const raw = ether.kv.get(key);
    if (raw === null || raw === undefined || raw === "") return undefined;
    return typeof raw === "string" ? JSON.parse(raw) : raw;
  } catch {
    return undefined;
  }
}

function kvPut(key, value) {
  ether.kv.put(key, JSON.stringify(value));
}

function kvDelete(key) {
  try {
    ether.kv.delete(key);
  } catch {
    /* already gone */
  }
}

// FNV-1a over the JSON, so unchanged items keep their etag (no Web Crypto in the runtime).
function etagOf(value) {
  const s = JSON.stringify(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function withEtag(item) {
  item.etag = etagOf({ v: ITEMS_VERSION, item });
  return item;
}

function basename(path) {
  const parts = String(path).split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/** Lower case letters and digits only, single spaced. */
function norm(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

// ---------- artwork (Ether's TMDB catalogue) ----------

// Ether catalogue keys: kind * 10^15 + payload (show: TMDB id; season: show * 10^4 + season).
const showKey = () => String(2 * 1e15 + DBZ_TMDB);
const seasonKey = (s) => String(3 * 1e15 + DBZ_TMDB * 1e4 + s);
const TMDB_IMG = (size, path) => `https://image.tmdb.org/t/p/${size}${path}`;
const IMG_PATH = /^\/[\w.-]+\.(jpe?g|png|webp)$/i;
const ART_KEY = "art2";

function catalogueGet(key) {
  try {
    const t = ether.catalog.get(key);
    return t && typeof t === "object" ? t : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The show's poster and backdrop, and a season poster per arc (the first TMDB
 * season whose name names the arc: "Saiyan Saga", "Frieza Saga"...). Looked
 * up once and kept for a week; a lookup that finds nothing (catalogue not
 * loaded yet, TMDB turned off) is tried again the next day.
 */
function artwork() {
  const stored = kvGet(ART_KEY);
  if (stored && Date.now() - stored.at < (stored.poster ? 7 * DAY_MS : DAY_MS)) return stored;
  const art = { at: Date.now(), arcs: {} };
  const show = catalogueGet(showKey());
  if (show) {
    const p = text(show.posterPath);
    const b = text(show.backdropPath || show.artPath);
    if (IMG_PATH.test(p)) art.poster = p;
    if (IMG_PATH.test(b)) art.backdrop = b;
    for (let s = 1; s <= 12; s++) {
      const season = catalogueGet(seasonKey(s));
      if (!season) break;
      const name = norm(season.title || season.name || "");
      const poster = text(season.posterPath);
      if (!IMG_PATH.test(poster)) continue;
      for (const a of ARCS) {
        if (!art.arcs[a.arc] && a.art.some((w) => name.includes(w))) art.arcs[a.arc] = poster;
      }
    }
  }
  kvPut(ART_KEY, art);
  return art;
}

function artOf(poster, backdrop) {
  const out = [];
  if (poster) out.push({ role: "poster", url: TMDB_IMG("w500", poster) });
  if (backdrop) out.push({ role: "backdrop", url: TMDB_IMG("w1280", backdrop) });
  return out;
}

// ---------- items ----------

const arcId = (arc) => `arc-${arc}`;
const episodeId = (tag) => `ep-${tag}`;

function arcOfEpisode(n) {
  return ARCS.find((a) => n >= a.first && n <= a.last);
}

/** Every episode as the plugin knows it: tag ("001", "005.5", "049alt"), season and index. */
function episodes() {
  const out = [];
  for (const a of ARCS) {
    for (let n = a.first; n <= a.last; n++) {
      out.push({ tag: pad3(n), arc: a.arc, index: n - a.first + 1, number: n, title: `Episode ${n}` });
    }
  }
  EXTRAS.forEach((x, i) => out.push({ tag: x.tag, arc: 0, index: i + 1, number: x.after, title: x.title, extra: x }));
  return out;
}

// Credits of Dragon Ball Z itself; the recut has no TMDB entry to take them from.
const CREDITS = {
  studios: ["Toei Animation"],
  cast: [
    { name: "Masako Nozawa", role: "Goku / Gohan / Goten (voice)" },
    { name: "Ryo Horikawa", role: "Vegeta (voice)" },
    { name: "Toshio Furukawa", role: "Piccolo (voice)" },
    { name: "Mayumi Tanaka", role: "Krillin (voice)" },
    { name: "Hiromi Tsuru", role: "Bulma (voice)" },
    { name: "Ryusei Nakao", role: "Freeza (voice)" },
    { name: "Norio Wakamoto", role: "Cell (voice)" },
    { name: "Kozo Shioya", role: "Majin Buu (voice)" },
  ],
  directors: ["Daisuke Nishio"],
  writers: ["Akira Toriyama"],
};

function showItem(art) {
  return withEtag({
    id: SHOW_ID,
    level: "show",
    title: "Dragon Ball Z Recut",
    summary: SHOW_SUMMARY,
    sortTitle: "Dragon Ball Z Recut",
    year: 2025,
    playable: false,
    childCount: ARCS.length + 1,
    leafCount: episodes().length,
    fields: {
      genres: ["Animation", "Action & Adventure", "Sci-Fi & Fantasy"],
      ...CREDITS,
      editor: "Team Kienzan",
      contentRating: "TV-PG",
    },
    art: artOf(art.poster, art.backdrop),
  });
}

function arcItem(a, art) {
  if (a === 0) {
    return withEtag({
      id: arcId(0),
      level: "arc",
      parentId: SHOW_ID,
      index: 0,
      title: "Specials",
      playable: false,
      childCount: EXTRAS.length,
      leafCount: EXTRAS.length,
      summary: "Five \"Best of Filler\" episodes, each meant to be watched right after the episode it follows (5.5 after 5), and the alternate cut of episode 49. Skip them for the version closest to the manga.",
      art: artOf(art.poster, art.backdrop),
    });
  }
  const saved = Math.round((1 - a.minutes / a.ogMinutes) * 100);
  return withEtag({
    id: arcId(a.arc),
    level: "arc",
    parentId: SHOW_ID,
    index: a.arc,
    title: `${a.title} Arc`,
    playable: false,
    childCount: a.last - a.first + 1,
    leafCount: a.last - a.first + 1,
    summary: `Recut episodes ${a.first}-${a.last}: manga chapters ${a.chapters}, from anime episodes ${a.anime}. ${a.minutes} minutes instead of ${a.ogMinutes} (${saved}% shorter).`,
    fields: { mangaChapters: a.chapters, animeEpisodes: a.anime },
    art: artOf(art.arcs[a.arc] || art.poster, art.backdrop),
  });
}

function episodeItem(e, art) {
  const a = arcOfEpisode(e.number);
  let summary;
  if (e.extra && e.extra.alt) summary = "An alternate cut of episode 49 from Team Kienzan's Extras folder.";
  else if (e.extra) summary = `A "Best of Filler" episode from Team Kienzan's Extras folder, meant to be watched right after episode ${e.extra.after}.`;
  else summary = a ? `${a.title} arc, covering manga chapters ${a.chapters}.` : "";
  return withEtag({
    id: episodeId(e.tag),
    level: "episode",
    parentId: arcId(e.arc),
    index: e.index,
    title: e.title,
    summary,
    playable: true,
    hints: { tag: e.tag },
    art: artOf((a && art.arcs[a.arc]) || art.poster, art.backdrop),
  });
}

function childrenOf(parentId) {
  const art = artwork();
  if (!parentId) return [showItem(art)];
  if (parentId === SHOW_ID) return [...ARCS.map((a) => arcItem(a, art)), arcItem(0, art)];
  const m = /^arc-(\d+)$/.exec(parentId);
  if (m) {
    const arc = Number(m[1]);
    return episodes()
      .filter((e) => e.arc === arc)
      .map((e) => episodeItem(e, art));
  }
  return [];
}

function allItems() {
  const arcs = childrenOf(SHOW_ID);
  return [...childrenOf(""), ...arcs, ...arcs.flatMap((a) => childrenOf(a.id))];
}

function detail(id) {
  return allItems().find((i) => i.id === id);
}

function page(items, body) {
  const limit = Math.max(1, Math.min(1000, Number(body.limit) || 200));
  const offset = Math.max(0, Number(body.cursor) || 0);
  const out = { items: items.slice(offset, offset + limit), total: items.length };
  if (offset + limit < items.length) out.nextCursor = String(offset + limit);
  return ok(out);
}

function browse(body) {
  const parentId = text(body.parentId);
  const level = text(body.level);
  if (!parentId && level === "arc") return page(childrenOf(SHOW_ID), body);
  if (!parentId && level === "episode") return page(allItems().filter((i) => i.level === "episode"), body);
  const expected = !parentId ? "show" : parentId === SHOW_ID ? "arc" : "episode";
  if (level && level !== expected) return page([], body);
  return page(childrenOf(parentId), body);
}

/**
 * The change feed. The library only changes when the plugin is updated or
 * its artwork turns up, so a cursor is the etag of every item: the same
 * cursor means nothing changed, any other gets every item once.
 */
function changes(body) {
  const items = allItems();
  const token = etagOf(items.map((i) => [i.id, i.etag]));
  const cursor = text(body.cursor);
  const next = `v1.${token}`;
  if (!cursor || cursor === next) return ok({ upserts: [], deletes: [], nextCursor: next, complete: true });
  const known = kvGet("ids") || [];
  const ids = new Set(items.map((i) => i.id));
  kvPut("ids", [...ids]);
  return ok({ upserts: items, deletes: known.filter((id) => !ids.has(id)), nextCursor: next, complete: true });
}

// ---------- playback ----------

// Team Kienzan's qualities, as their file names tag them.
const QUALITIES = ["lite", "hq", "1080p"];
const QUALITY_LABEL = { lite: "480p Lite", hq: "480p HQ", "1080p": "1080p" };
const SOURCE_MODES = ["ether_order", "usenet_first", "torrent_first", "always_usenet", "always_cached"];

// "Dragon Ball Z Recut - 001 [V3][480p-Lite].mkv", "... - 005.5 [V3]...", "... - 049 Alt [V3]...".
const FILE_RE = /dragon ball z recut\s*-\s*(\d{3})(\.5)?(\s+alt)?\s*\[v(\d+)\]([^/\\]*?)\.(mkv|mp4|m4v)$/i;

/** What a file is: the episode tag, its version (V3) and its quality, or undefined. */
function parseFile(path) {
  const m = FILE_RE.exec(basename(path));
  if (!m) return undefined;
  const tag = m[1] + (m[2] || "") + (m[3] ? "alt" : "");
  const rest = m[5].toLowerCase();
  const quality = /1080/.test(rest) ? "1080p" : /lite/.test(rest) ? "lite" : /480/.test(rest) ? "hq" : "";
  return { tag, version: Number(m[4]), quality };
}

/** The quality a pack is, from its title: "[480p-Lite]", "[480p]", "[1080p]". */
function packQuality(title) {
  const t = title.toLowerCase();
  if (/1080/.test(t)) return "1080p";
  if (/lite/.test(t)) return "lite";
  if (/480/.test(t)) return "hq";
  return "";
}

/**
 * Whether a search result is Team Kienzan's Dragon Ball Z Recut. Other
 * projects share the name ("Dragon Ball Z Manga Recut", an older dual-audio
 * "Dragon Ball Z Recut") but number their episodes differently, so a result
 * must be Team Kienzan's or be one of its episode files by name.
 */
function isRecutRelease(title) {
  const n = norm(title);
  if (!n.includes("dragon ball z recut")) return false;
  if (/\b(kai|manga|abridged|daima)\b/.test(n)) return false;
  return n.includes("kienzan") || FILE_RE.test(title.trim() + (/\.(mkv|mp4|m4v)$/i.test(title) ? "" : ".mkv"));
}

function sourceMode(req) {
  const v = text(settings(req).sources);
  return SOURCE_MODES.includes(v) ? v : "ether_order";
}

function qualityOrder(req) {
  const v = text(settings(req).quality);
  const first = QUALITIES.includes(v) ? v : "lite";
  return [first, ...QUALITIES.filter((q) => q !== first)];
}

/** An indexer result's NZB reference (opaque nzbRef from Ether 0.3.22, else nzbUrl). */
function nzbRefOf(c) {
  if (typeof c?.nzbRef === "string" && c.nzbRef) return c.nzbRef;
  return typeof c?.nzbUrl === "string" ? c.nzbUrl : "";
}

const HASH_RE = /^[0-9a-f]{40}$/;

function torrentOf(c) {
  const h = text(c?.infoHash).toLowerCase();
  if (HASH_RE.test(h)) return h;
  for (const k of ["magnet", "torrentRef", "torrentUrl"]) if (typeof c?.[k] === "string" && c[k]) return c[k];
  return "";
}

function kindOf(c) {
  if (nzbRefOf(c)) return "usenet";
  if (torrentOf(c)) return "torrent";
  return undefined;
}

function releaseOf(found) {
  const c = found.candidate;
  const release = { candidate: c };
  if (found.kind === "usenet") {
    if (typeof c.nzbRef === "string" && c.nzbRef) release.nzbRef = c.nzbRef;
    else release.nzbUrl = c.nzbUrl;
    return release;
  }
  const h = text(c.infoHash).toLowerCase();
  if (HASH_RE.test(h)) release.infoHash = h;
  if (typeof c.magnet === "string" && c.magnet) release.magnet = c.magnet;
  if (typeof c.torrentRef === "string" && c.torrentRef) release.torrentRef = c.torrentRef;
  return release;
}

const SEARCH_KEY = "search1";
const ASKED_KEY = "search1:asked";
// A search that hasn't stored anything after this long has stopped; plays
// stay pending until then, and the next day's play searches again.
const SEARCH_GIVE_UP_MS = 10 * 60 * 1000;
// release_files may fetch the torrent or NZB through its indexer, which
// counts against the indexer's limits: only this many packs are listed.
const MAX_LISTINGS = 4;
const QUERIES = ["Dragon Ball Z Recut", "Team Kienzan Dragon Ball Z Recut"];

function searchCache() {
  const c = kvGet(SEARCH_KEY);
  return c && Date.now() - c.at < DAY_MS ? c : undefined;
}

function searchIndexers(query, category) {
  const q = { kind: "indexer_search", query };
  if (category) q.category = category;
  const r = ether.sources.resolve(q);
  const list = Array.isArray(r) ? r : r?.candidates || [];
  const count = (k) => list.filter((c) => kindOf(c) === k).length;
  ether.log(`DBZ Recut: search "${query}"${category ? ` in ${category}` : ""}: ${count("usenet")} Usenet and ${count("torrent")} torrent results`);
  return list.filter((c) => kindOf(c));
}

function indexerKinds() {
  try {
    const list = ether.sources.resolve({ kind: "indexers" })?.indexers;
    if (!Array.isArray(list)) return undefined;
    const kinds = list.map((x) => text(x?.kind));
    return { usenet: kinds.some((k) => k === "newznab" || k === "builtin"), torrent: kinds.some((k) => k !== "newznab") };
  } catch {
    return undefined;
  }
}

function debridEnabled() {
  try {
    const r = ether.sources.resolve({ kind: "debrid" });
    return typeof r?.enabled === "boolean" ? r.enabled : undefined;
  } catch {
    return undefined;
  }
}

function playableKinds(debrid = debridEnabled()) {
  const ix = indexerKinds();
  if (!ix && debrid === undefined) return undefined;
  return { usenet: ix ? ix.usenet : true, torrent: (ix ? ix.torrent : true) && debrid !== false };
}

/** Lists a pack's files, keeping only Recut episode files. */
function listFiles(c, kind) {
  const q = { kind: "release_files", candidate: c };
  if (kind === "usenet") q.skipProbe = true;
  const r = ether.sources.resolve(q);
  const list = Array.isArray(r) ? r : r?.candidates || [];
  const out = [];
  for (const y of list[0]?.files || []) {
    const path = text(y.path);
    const p = parseFile(path);
    if (!p) continue;
    const f = { index: Number(y.index), path, tag: p.tag, version: p.version, quality: p.quality };
    if (typeof y.size === "number") f.size = y.size;
    out.push(f);
  }
  return out;
}

/**
 * Searches the owner's indexers once for the whole show and stores the
 * releases that hold Recut episodes: single-episode releases by name, packs
 * with their episode files listed.
 */
function discoverReleases(req) {
  const have = playableKinds();
  const wantKinds = ["usenet", "torrent"].filter((k) => !have || have[k]);
  const seen = new Set();
  const candidates = [];
  let lastError = "";
  for (const [i, query] of QUERIES.entries()) {
    for (const category of i === 0 ? ["tv", ""] : [""]) {
      try {
        for (const c of searchIndexers(query, category)) {
          const id = nzbRefOf(c) || torrentOf(c);
          if (seen.has(id) || !isRecutRelease(text(c.title))) continue;
          seen.add(id);
          candidates.push(c);
        }
      } catch (e) {
        lastError = String(e?.message || e);
        ether.log(`DBZ Recut: search "${query}" failed: ${lastError}`);
      }
    }
    if (candidates.some((c) => norm(text(c.title)).includes("kienzan"))) break;
  }

  const found = [];
  const packs = { usenet: [], torrent: [] };
  const packTitles = new Set();
  for (const c of candidates) {
    const kind = kindOf(c);
    const title = text(c.title);
    const single = parseFile(/\.(mkv|mp4|m4v)$/i.test(title) ? title : title + ".mkv");
    if (single) {
      found.push({ kind, candidate: c, title, files: [{ index: -1, path: "", tag: single.tag, version: single.version, quality: single.quality || packQuality(title) }] });
    } else if (!packTitles.has(kind + norm(title))) {
      packTitles.add(kind + norm(title));
      packs[kind].push(c);
    }
  }
  // Packs of the preferred quality first, then the newest version, then the best seeded.
  const order = qualityOrder(req);
  const rank = (c) => {
    const q = order.indexOf(packQuality(text(c.title)));
    const v = Number((/\[v(\d+)\]/i.exec(text(c.title)) || [])[1] || 0);
    return (q < 0 ? 9 : q) * 1000 - v * 100 - Math.min(99, Number(c.seeders) || 0);
  };
  for (const kind of wantKinds) {
    for (const c of packs[kind].sort((a, b) => rank(a) - rank(b)).slice(0, MAX_LISTINGS)) {
      try {
        const files = listFiles(c, kind);
        if (!files.length) continue;
        const q = packQuality(text(c.title));
        for (const f of files) if (!f.quality) f.quality = q;
        found.push({ kind, candidate: c, title: text(c.title), files });
      } catch (e) {
        lastError = String(e?.message || e);
        ether.log(`DBZ Recut: could not list "${text(c.title)}": ${lastError}`);
      }
    }
  }
  const cache = { at: Date.now(), found };
  if (!found.length && lastError) cache.error = lastError;
  kvPut(SEARCH_KEY, cache);
  const count = (k) => found.filter((x) => x.kind === k).length;
  ether.log(`DBZ Recut: ${count("usenet")} Usenet and ${count("torrent")} torrent releases from ${candidates.length} search results`);
  return cache;
}

function searchJob(req) {
  if (!searchCache()) discoverReleases(req);
  return ok({ done: true });
}

const sourceId = (kind, quality, n) => `${kind === "usenet" ? "usenet-" : ""}${quality}${n ? `-alt${n}` : ""}`;
const MAX_ALTERNATIVES = 4;

/** The episode's sources of one kind: per quality, the best copy Ether hasn't refused. */
function sourcesFor(tag, kind, exclude) {
  const found = ((searchCache() || kvGet(SEARCH_KEY))?.found || []).filter((x) => x.kind === kind);
  const byQuality = {};
  for (const x of found) {
    for (const f of x.files) {
      if (f.tag !== tag || !f.quality) continue;
      (byQuality[f.quality] = byQuality[f.quality] || []).push({ x, f });
    }
  }
  const out = [];
  for (const [quality, copies] of Object.entries(byQuality)) {
    copies.sort((a, b) => b.f.version - a.f.version);
    const list = copies.slice(0, MAX_ALTERNATIVES);
    const n = list.findIndex((_, i) => !exclude.has(sourceId(kind, quality, i)));
    if (n < 0) continue;
    const { x, f } = list[n];
    const release = releaseOf(x);
    if (f.path) release.file = f.path;
    const name = (f.path || x.title).toLowerCase();
    const source = {
      id: sourceId(kind, quality, n),
      label: `DBZ Recut ${QUALITY_LABEL[quality]}`,
      pattern: "release",
      mime: name.endsWith(".mp4") || name.endsWith(".m4v") ? "video/mp4" : "video/x-matroska",
      release,
    };
    if (f.size) source.size = f.size;
    out.push(source);
  }
  return out;
}

function tagOf(item) {
  if (typeof item?.hints?.tag === "string") return item.hints.tag;
  const m = /^ep-(\d{3}(?:\.5|alt)?)$/.exec(text(item?.id));
  return m ? m[1] : undefined;
}

function resolve(req, body) {
  const tag = tagOf(body.item || {});
  if (!tag || !episodes().some((e) => e.tag === tag)) return fail(404, "not_found", "Item not found.");

  const wanted = text(body.source);
  const mode = sourceMode(req);
  let kinds = ["usenet", "torrent"];
  if (wanted) kinds = kinds.filter((k) => (k === "usenet") === wanted.startsWith("usenet-"));
  const debrid = debridEnabled();
  if (debrid === false) {
    kinds = kinds.filter((k) => k !== "torrent");
    if (!kinds.length) return fail(502, "no_debrid", "No debrid service is enabled in Ether, so torrents can't play.");
  }
  if (kinds.length && !searchCache()) {
    const have = playableKinds(debrid);
    if (have && !kinds.some((k) => have[k])) {
      return fail(502, "no_indexers", "Nothing to search: plays need a Usenet indexer, or a torrent indexer and a debrid service, enabled in Ether.");
    }
    const asked = kvGet(ASKED_KEY);
    if (!asked || Date.now() - asked > DAY_MS) {
      kvPut(ASKED_KEY, Date.now());
      return ok({ pending: true, retryInMs: 3000, job: "/ether/job/search" });
    }
    if (Date.now() - asked < SEARCH_GIVE_UP_MS) return ok({ pending: true, retryInMs: 3000, job: "/ether/job/search" });
    if (!kvGet(SEARCH_KEY)) return fail(502, "search_failed", "The search for Dragon Ball Z Recut releases didn't finish. It runs again tomorrow.");
  }

  const order = qualityOrder(req);
  const qualityOf = (s) => String(s.id).replace(/^usenet-/, "").replace(/-alt\d+$/, "");
  const usenetFirst = mode !== "torrent_first" && mode !== "always_cached";
  const kindFirst = mode === "always_usenet" || mode === "always_cached";
  const kindRank = (s) => (String(s.id).startsWith("usenet-") === usenetFirst ? 0 : 1);
  const rank = (s) => (kindFirst ? kindRank(s) * 10 + order.indexOf(qualityOf(s)) : order.indexOf(qualityOf(s)) * 2 + kindRank(s));
  const exclude = new Set(Array.isArray(body.client?.exclude) ? body.client.exclude.map((x) => text(x)) : []);
  let sources = kinds.flatMap((k) => sourcesFor(tag, k, exclude)).sort((a, b) => rank(a) - rank(b));
  // "Follow Ether's source order": a quality's Usenet and torrent copies share
  // a tier, so Ether's own source order picks between them.
  if (mode === "ether_order") for (const s of sources) s.tier = order.indexOf(qualityOf(s));
  if (mode === "always_cached") for (const s of sources) if (!String(s.id).startsWith("usenet-")) s.release.cachedOnly = true;
  if (wanted) sources = sources.filter((s) => s.id === wanted || String(s.id).replace(/-alt\d+$/, "") === wanted);
  if (!sources.length) {
    const error = kvGet(SEARCH_KEY)?.error;
    if (error) return fail(502, "search_failed", `The search for Dragon Ball Z Recut releases failed: ${error}. It runs again tomorrow.`);
    return fail(404, "no_release_found", "Your indexers have no Dragon Ball Z Recut release with this episode.");
  }
  return ok({ sources, ttlSec: 15 * 60 });
}

// ---------- console page and refresh ----------

function refreshAction() {
  kvDelete(SEARCH_KEY);
  kvDelete(ASKED_KEY);
  kvDelete(ART_KEY);
  return ok({ toast: "Dragon Ball Z Recut: the next play searches your indexers again, and artwork is looked up again at the next library sync.", refresh: true });
}

const formatTime = (ms) => (ms ? new Date(ms).toISOString().replace("T", " ").replace(/:\d\d\.\d+Z$/, " UTC") : "Never");

function statusView() {
  const cache = kvGet(SEARCH_KEY);
  const found = cache?.found || [];
  const tags = new Set(found.flatMap((x) => x.files.map((f) => f.tag)));
  const total = episodes().length;
  return ok({
    title: "Dragon Ball Z Recut",
    spec: {
      specVersion: 1,
      layout: "detail",
      header: [{ kind: "page-header", title: { $: "title" }, description: { $: "subtitle" } }],
      body: [
        {
          kind: "grid",
          blocks: [
            { kind: "stat-tile", iconKey: "film", accent: "primary", label: "$t:status_releases", value: { $: "releases" } },
            { kind: "stat-tile", iconKey: "list", accent: "primary", label: "$t:status_playable", value: { $: "playable" } },
          ],
        },
        {
          kind: "panel",
          title: "$t:status_search",
          blocks: [
            { kind: "text", content: { $: "searched" } },
            { kind: "text", content: { $: "packs" } },
            { kind: "widget", widget: "ether.actionButton", props: { label: "$t:status_again", action: "refresh" } },
          ],
        },
      ],
    },
    data: {
      title: "Dragon Ball Z Recut",
      subtitle: "Team Kienzan's manga-accurate edit of Dragon Ball Z: 128 episodes and 6 specials, played through your indexers.",
      releases: String(found.length),
      playable: `${tags.size} / ${total}`,
      searched: "Last searched: " + formatTime(cache?.at) + (cache?.error ? ` (error: ${cache.error})` : ""),
      packs: found.length ? "Found: " + found.map((x) => `${x.title} (${x.kind}, ${x.files.length} files)`).join("; ") : "Found: nothing yet. The first play of an episode searches your indexers.",
    },
  });
}

// ---------- routes ----------

function handle(req) {
  const path = req.path || "";
  const body = bodyOf(req);
  try {
    if (path === "/ether/configure") return ok({ errors: {} });
    if (path === "/ether/health") return ok({ status: "ok" });
    if (path === "/ether/test") return ok({ ok: true, message: `Dragon Ball Z Recut: ${ARCS.length} arcs, ${episodes().length} episodes.` });
    if (path === "/ether/job/search") return searchJob(req);
    if (path === "/ether/action/refresh") return refreshAction();
    if (path === "/ether/view/status") return statusView();

    const base = `/ether/v1/kinds/${KIND}/`;
    if (!path.startsWith(base)) return fail(404, "not_found", "Route not found.");
    const route = path.slice(base.length);
    if (route === "browse") return browse(body);
    if (route === "changes") return changes(body);
    if (route.startsWith("items/")) {
      const item = detail(decodeURIComponent(route.slice("items/".length)));
      return item ? ok(item) : fail(404, "not_found", "Item not found.");
    }
    if (route === "resolve") return resolve(req, body);
    return fail(404, "not_found", "Route not found.");
  } catch (e) {
    const message = String(e?.message || e);
    ether.log("DBZ Recut: " + path + ": " + message);
    return { status: 502, body: { error: { code: "upstream_unavailable", message: "Dragon Ball Z Recut is unavailable: " + message, retryable: true } } };
  }
}

globalThis.handle = handle;
