var __plugin = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __defNormalProp = (obj, key, value) => key in obj ? __defProp(obj, key, { enumerable: true, configurable: true, writable: true, value }) : obj[key] = value;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
  var __publicField = (obj, key, value) => __defNormalProp(obj, typeof key !== "symbol" ? key + "" : key, value);

  // theporndb/src/plugin.ts
  var plugin_exports = {};
  __export(plugin_exports, {
    handle: () => handle,
    javCode: () => javCode,
    matchTpdbRelease: () => matchTpdbRelease,
    normalizeProviderCode: () => normalizeProviderCode,
    parseSearchLookup: () => parseSearchLookup,
    targetFromItem: () => targetFromItem,
    tpdbQueries: () => tpdbQueries
  });

  // theporndb/src/livecams.ts
  var KV_CACHE_PREFIX = "livecams:cache:";
  var CACHE_TTL_MS = 6e4;
  var MAX_CACHED_ROOMS_PER_SITE = 80;
  var BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
  var VALID_USERNAME_RE = /^[a-z0-9][a-z0-9_.-]{0,63}$/i;
  function siteLabelFor(site) {
    return site === "chaturbate" ? "Chaturbate" : "CamSoda";
  }
  function channelIdFor(site, username) {
    const clean = normalizeUsername(username);
    return `${site === "chaturbate" ? "cb" : "cs"}_${clean}`;
  }
  function normalizeUsername(raw) {
    return String(raw || "").trim().replace(/^@+/, "").toLowerCase();
  }
  function isValidUsername(raw) {
    const clean = normalizeUsername(raw);
    return clean.length > 0 && VALID_USERNAME_RE.test(clean);
  }
  function parseChannelId(rawId) {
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
  function roomUrlFor(site, username) {
    const u = encodeURIComponent(normalizeUsername(username));
    return site === "chaturbate" ? `https://chaturbate.com/${u}/` : `https://www.camsoda.com/${u}`;
  }
  function kvGetStr(key) {
    if (typeof ether === "undefined" || !ether.kv) return "";
    try {
      const v = ether.kv.get(key);
      return typeof v === "string" ? v : "";
    } catch {
      return "";
    }
  }
  function kvPutStr(key, value) {
    if (typeof ether === "undefined" || !ether.kv) return;
    try {
      ether.kv.put(key, value);
    } catch {
    }
  }
  function clipText(s, max) {
    const clean = String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, Math.max(0, max - 1)).trimEnd() + "...";
  }
  function normalizeThumb(raw) {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (s.startsWith("https://")) return s;
    if (s.startsWith("//")) return "https:" + s;
    if (s.startsWith("http://")) return "https://" + s.slice("http://".length);
    return "";
  }
  function fetchJson(url, headers, timeoutMs) {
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
          ...headers
        },
        timeoutMs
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
    } catch (err) {
      const msg = String(err?.message || err || "Network error");
      return { ok: false, status: 0, data: null, error: msg };
    }
  }
  function fetchChaturbateRooms(gender, query, limit, timeoutMs) {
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
    const rooms = [];
    for (const r of rawRooms) {
      if (!r || typeof r !== "object") continue;
      const show = String(r.current_show || "public").toLowerCase();
      if (show && show !== "public") continue;
      const username = normalizeUsername(r.username);
      if (!isValidUsername(username)) continue;
      const tags = Array.isArray(r.tags) ? r.tags.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean).slice(0, 6) : [];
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
        thumb: `https://jpeg.live.mmcdn.com/stream?room=${encodeURIComponent(username)}&f=${Math.floor(Date.now() / 18e4)}`,
        live: true,
        roomUrl: roomUrlFor("chaturbate", username)
      });
    }
    return {
      rooms,
      totalCount: Math.max(rooms.length, Math.trunc(Number(res.data?.total_count) || 0)),
      error: ""
    };
  }
  function fetchCamSodaBrowseReact(gender, limit, timeoutMs) {
    const params = ["p=1"];
    if (gender === "f") params.push("gender-hide=c,t,m");
    else if (gender === "fc") params.push("gender-hide=t,m");
    const url = `https://www.camsoda.com/api/v1/browse/react?${params.join("&")}`;
    const res = fetchJson(url, { Referer: "https://www.camsoda.com/" }, timeoutMs);
    if (!res.ok) {
      return { rooms: [], totalCount: 0, error: res.error };
    }
    const list = Array.isArray(res.data?.userList) ? res.data.userList : [];
    const rooms = [];
    for (const r of list) {
      if (!r || typeof r !== "object") continue;
      const status = String(r.status || "").toLowerCase();
      if (status !== "online") continue;
      if (!r.streamEdgeUrl || !r.streamName) continue;
      const username = normalizeUsername(r.username);
      if (!isValidUsername(username)) continue;
      const tags = Array.isArray(r.flagList) ? r.flagList.map((t) => String(t || "").trim().toLowerCase()).filter(Boolean).slice(0, 6) : [];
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
        roomUrl: roomUrlFor("camsoda", username)
      });
      if (rooms.length >= limit) break;
    }
    return {
      rooms,
      totalCount: Math.max(rooms.length, Math.trunc(Number(res.data?.totalCount) || 0)),
      error: ""
    };
  }
  function fetchCamSodaSearchFast(gender, query, limit, timeoutMs) {
    const q = query.trim().toLowerCase();
    let pool = [];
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
          roomUrl: roomUrlFor("camsoda", candHandle)
        });
      }
    }
    const rooms = matched.slice(0, limit);
    return { rooms, totalCount: matched.length, error: "" };
  }
  function filterRoomsByQuery(rooms, query) {
    const q = query.trim().toLowerCase();
    if (!q) return rooms;
    return rooms.filter((r) => {
      if (r.username.includes(q)) return true;
      if (r.displayName.toLowerCase().includes(q)) return true;
      if (r.subject.toLowerCase().includes(q)) return true;
      return r.tags.some((t) => t.includes(q));
    });
  }
  function cacheKey(site, gender) {
    return `${KV_CACHE_PREFIX}${site}:${gender}`;
  }
  function readSiteCache(site, gender) {
    const raw = kvGetStr(cacheKey(site, gender));
    if (!raw) return null;
    try {
      const doc = JSON.parse(raw);
      if (!doc || !Array.isArray(doc.rooms)) return null;
      return {
        fetchedAt: Number(doc.fetchedAt) || 0,
        totalCount: Number(doc.totalCount) || doc.rooms.length,
        rooms: doc.rooms
      };
    } catch {
      return null;
    }
  }
  function writeSiteCache(site, gender, rooms, totalCount) {
    const compact = {
      fetchedAt: Date.now(),
      totalCount,
      rooms: rooms.slice(0, MAX_CACHED_ROOMS_PER_SITE)
    };
    kvPutStr(cacheKey(site, gender), JSON.stringify(compact));
  }
  function listLiveRooms(settings, opts = {}) {
    const siteFilter = opts.site || "all";
    const query = String(opts.query || "").trim();
    const limit = Math.max(1, Math.min(100, Math.trunc(opts.limit || settings.camTopLimit || 30)));
    const forceRefresh = Boolean(opts.forceRefresh);
    const viewBudget = Boolean(opts.viewBudget);
    const activeSites = [];
    if (settings.enableChaturbate && (siteFilter === "all" || siteFilter === "chaturbate")) {
      activeSites.push("chaturbate");
    }
    if (settings.enableCamSoda && (siteFilter === "all" || siteFilter === "camsoda")) {
      activeSites.push("camsoda");
    }
    const perSiteTimeout = opts.timeoutMs || (viewBudget ? activeSites.length > 1 ? 850 : 1400 : 8e3);
    const bySite = { chaturbate: [], camsoda: [] };
    const warnings = [];
    const siteCounts = { chaturbate: 0, camsoda: 0 };
    let latestFetched = 0;
    let stale = false;
    const now = Date.now();
    for (const site of activeSites) {
      if (query) {
        const fetched2 = site === "chaturbate" ? fetchChaturbateRooms(settings.camGenderFilter, query, Math.min(limit, 60), perSiteTimeout) : fetchCamSodaSearchFast(settings.camGenderFilter, query, Math.min(limit, 60), perSiteTimeout);
        if (!fetched2.error) {
          bySite[site].push(...fetched2.rooms);
          siteCounts[site] = fetched2.rooms.length;
          latestFetched = Math.max(latestFetched, now);
        } else {
          const cached2 = readSiteCache(site, settings.camGenderFilter);
          if (cached2 && cached2.rooms.length > 0) {
            const matched = filterRoomsByQuery(cached2.rooms, query);
            bySite[site].push(...matched);
            siteCounts[site] = matched.length;
            latestFetched = Math.max(latestFetched, cached2.fetchedAt);
            stale = true;
          }
          warnings.push(`${siteLabelFor(site)}: ${fetched2.error}`);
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
      const fetched = site === "chaturbate" ? fetchChaturbateRooms(settings.camGenderFilter, "", fetchLimit, perSiteTimeout) : fetchCamSodaBrowseReact(settings.camGenderFilter, fetchLimit, perSiteTimeout);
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
    let merged = [];
    if (activeSites.length > 1) {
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
      siteCounts
    };
  }
  function resolveChaturbateStream(username, timeoutMs) {
    const clean = normalizeUsername(username);
    const url = `https://chaturbate.com/api/chatvideocontext/${encodeURIComponent(clean)}/`;
    const res = fetchJson(
      url,
      { Referer: `https://chaturbate.com/${encodeURIComponent(clean)}/` },
      Math.min(timeoutMs, 1400)
    );
    if (!res.ok || !res.data || typeof res.data !== "object") {
      return {
        url: "",
        site: "chaturbate",
        username: clean,
        roomStatus: res.error || "unavailable"
      };
    }
    const status = String(res.data.room_status || "offline").toLowerCase();
    const hls = typeof res.data.hls_source === "string" ? res.data.hls_source.trim() : "";
    if (status === "public" && hls.startsWith("https://")) {
      return {
        url: hls,
        headers: {
          Referer: "https://chaturbate.com/",
          "User-Agent": BROWSER_UA
        },
        site: "chaturbate",
        username: clean,
        roomStatus: "public"
      };
    }
    return {
      url: "",
      site: "chaturbate",
      username: clean,
      roomStatus: status || "offline"
    };
  }
  function resolveCamSodaStream(username, timeoutMs) {
    const clean = normalizeUsername(username);
    const guestId = 1e4 + Math.floor(Math.random() * 89999);
    const url = `https://www.camsoda.com/api/v1/video/vtoken/${encodeURIComponent(clean)}?username=guest_${guestId}`;
    const res = fetchJson(
      url,
      { Referer: `https://www.camsoda.com/${encodeURIComponent(clean)}` },
      timeoutMs
    );
    if (!res.ok || !res.data || typeof res.data !== "object") {
      return {
        url: "",
        site: "camsoda",
        username: clean,
        roomStatus: res.error || "unavailable"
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
        "User-Agent": BROWSER_UA
      };
      let trackPrefix = "";
      try {
        const masterUrl = `https://${edge}/${streamName}_v1/index.m3u8?token=${encTok}`;
        const mRes = ether.http.fetch({
          method: "GET",
          url: masterUrl,
          headers: streamHeaders,
          timeoutMs: Math.min(timeoutMs, 1e3)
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
      }
      const hlsUrl = `https://${edge}/${streamName}_v1/${trackPrefix}mono.m3u8?token=${encTok}`;
      return {
        url: hlsUrl,
        headers: streamHeaders,
        site: "camsoda",
        username: clean,
        roomStatus: "public"
      };
    }
    return {
      url: "",
      site: "camsoda",
      username: clean,
      roomStatus: statusStr || "offline"
    };
  }
  function resolveLiveStream(channelId, timeoutMs = 3600) {
    const parsed = parseChannelId(channelId);
    if (!parsed) return null;
    if (parsed.site === "chaturbate") {
      return resolveChaturbateStream(parsed.username, timeoutMs);
    }
    return resolveCamSodaStream(parsed.username, timeoutMs);
  }
  function buildLiveTabPage(body, settings) {
    const rawFilter = String(body?.filter || "all").trim().toLowerCase();
    const siteFilter = rawFilter === "chaturbate" ? "chaturbate" : rawFilter === "camsoda" ? "camsoda" : "all";
    const query = String(body?.q || "").trim();
    const limitRaw = Number(body?.limit);
    const pageLimit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.max(1, Math.min(60, Math.trunc(limitRaw))) : 30;
    const cursorRaw = Number(body?.cursor);
    const offset = Number.isFinite(cursorRaw) && cursorRaw > 0 ? Math.trunc(cursorRaw) : 0;
    const poolTarget = Math.min(120, Math.max(offset + pageLimit + 1, 80));
    const listed = listLiveRooms(settings, {
      site: siteFilter,
      query,
      limit: poolTarget,
      timeoutMs: 3800
    });
    const slice = listed.rooms.slice(offset, offset + pageLimit);
    const items = slice.map((room) => {
      const out = {
        id: room.id,
        title: room.displayName || room.username,
        badge: room.siteLabel,
        viewers: room.viewers,
        live: true
      };
      if (room.subject) out.subtitle = room.subject.slice(0, 140);
      if (room.tags.length > 0) out.tags = room.tags.slice(0, 6);
      if (room.thumb) out.thumb = room.thumb;
      return out;
    });
    const filters = [{ key: "all", label: "All Sites" }];
    if (settings.enableChaturbate) filters.push({ key: "chaturbate", label: "Chaturbate" });
    if (settings.enableCamSoda) filters.push({ key: "camsoda", label: "CamSoda" });
    const nextOffset = offset + slice.length;
    const resp = { items, filters };
    if (nextOffset < listed.rooms.length && slice.length === pageLimit) {
      resp.nextCursor = String(nextOffset);
    }
    return resp;
  }
  function buildLiveTabResolve(body) {
    const id = String(body?.id || "").trim();
    const resolved = resolveLiveStream(id, 3600);
    if (!resolved) {
      return {
        status: 404,
        body: { error: { code: "not_found", message: "Unknown live cam room." } }
      };
    }
    if (!resolved.url) {
      return {
        status: 404,
        body: {
          error: {
            code: "offline",
            message: `${resolved.username} is not streaming publicly (${resolved.roomStatus}).`
          }
        }
      };
    }
    return {
      status: 200,
      body: {
        url: resolved.url,
        headers: resolved.headers,
        mime: "application/vnd.apple.mpegurl",
        title: `${resolved.username} \xB7 ${siteLabelFor(resolved.site)}`
      }
    };
  }

  // theporndb/src/hentai.ts
  var ANILIST = "https://graphql.anilist.co";
  var PER_PAGE = 50;
  var MAX_EPISODES_PER_TITLE = 26;
  var PER_MINUTE = 25;
  var KV_WINDOW = "anilist:window";
  var KV_UNTIL = "anilist:until";
  var AniListError = class extends Error {
    constructor(status, message, retryAfterSec = 0) {
      super(message);
      __publicField(this, "status");
      __publicField(this, "retryAfterSec");
      this.name = "AniListError";
      this.status = status;
      this.retryAfterSec = retryAfterSec;
    }
  };
  var MEDIA_FIELDS = `id title{romaji english native} synonyms format status episodes duration
  startDate{year month day} description(asHtml:false) coverImage{extraLarge large}
  bannerImage genres tags{name rank isMediaSpoiler} averageScore
  studios(isMain:true){nodes{name}} nextAiringEpisode{episode} updatedAt`;
  function kvGet(key) {
    try {
      const v = ether.kv.get(key);
      return typeof v === "string" ? v : "";
    } catch {
      return "";
    }
  }
  function kvPut(key, value) {
    try {
      ether.kv.put(key, value);
    } catch {
    }
  }
  function gate() {
    const now = Date.now();
    const until = Number(kvGet(KV_UNTIL)) || 0;
    if (until > now) {
      throw new AniListError(429, "AniList asked us to slow down. Retrying shortly.", Math.ceil((until - now) / 1e3));
    }
    const win = Math.floor(now / 6e4);
    let st = { w: win, n: 0 };
    try {
      const p = JSON.parse(kvGet(KV_WINDOW) || "null");
      if (p && p.w === win) st = p;
    } catch {
    }
    if (st.n >= PER_MINUTE) {
      throw new AniListError(429, "Pacing requests to AniList.", Math.ceil(60 - now % 6e4 / 1e3) + 1);
    }
    st.n++;
    kvPut(KV_WINDOW, JSON.stringify(st));
  }
  function headerValue(headers, name) {
    if (!headers || typeof headers !== "object") return "";
    for (const [k, v] of Object.entries(headers)) {
      if (k.toLowerCase() === name) return String(Array.isArray(v) ? v[0] : v);
    }
    return "";
  }
  function anilist(query, variables) {
    gate();
    let resp;
    try {
      resp = ether.http.fetch({
        method: "POST",
        url: ANILIST,
        headers: { "Content-Type": "application/json", Accept: "application/json", "User-Agent": "Ether/AdultPlugin" },
        body: JSON.stringify({ query, variables }),
        timeoutMs: 15e3
      });
    } catch (err) {
      throw new AniListError(503, "AniList could not be reached.", 20);
    }
    const status = Number(resp?.status || 0);
    if (status === 429) {
      const wait = Math.max(5, Math.min(120, Number(headerValue(resp?.headers, "retry-after")) || 60));
      kvPut(KV_UNTIL, String(Date.now() + wait * 1e3));
      throw new AniListError(429, "AniList asked us to slow down. Retrying shortly.", wait + 1);
    }
    if (status < 200 || status >= 300) {
      throw new AniListError(status === 404 ? 404 : 502, `AniList answered HTTP ${status}.`, status >= 500 ? 30 : 0);
    }
    let doc;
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
  function clip(s, max) {
    return s.length > max ? s.slice(0, max) : s;
  }
  function stripHtml(s) {
    return String(s || "").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/\n{3,}/g, "\n\n").trim();
  }
  function fnv(input) {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h.toString(16).padStart(8, "0");
  }
  function httpsImage(u) {
    const s = String(u || "");
    return /^https:\/\/[^\s"']+$/.test(s) ? s : "";
  }
  function episodeCount(m) {
    let n = Number(m?.episodes) || 0;
    if (!n && m?.nextAiringEpisode?.episode) n = Number(m.nextAiringEpisode.episode) - 1;
    if (!n && (m?.status === "FINISHED" || m?.format === "MOVIE")) n = 1;
    return Math.max(0, Math.min(MAX_EPISODES_PER_TITLE, n));
  }
  function seriesTitle(m) {
    return String(m?.title?.romaji || m?.title?.english || m?.title?.native || "").trim();
  }
  function episodeItems(m) {
    const id = Number(m?.id) || 0;
    const title = seriesTitle(m);
    if (!id || !title) return [];
    const count = episodeCount(m);
    if (count <= 0) return [];
    const y = Number(m?.startDate?.year) || 0;
    const mo = Number(m?.startDate?.month) || 1;
    const d = Number(m?.startDate?.day) || 1;
    const date = y ? `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : "";
    const released = date ? Math.floor(Date.parse(date + "T00:00:00Z") / 1e3) : 0;
    const aliases = [];
    for (const a of [m?.title?.english, ...Array.isArray(m?.synonyms) ? m.synonyms : []]) {
      const s = String(a || "").trim();
      if (s && s.toLowerCase() !== title.toLowerCase() && !aliases.some((x) => x.toLowerCase() === s.toLowerCase()) && aliases.length < 8) {
        aliases.push(clip(s, 300));
      }
    }
    const tags = [];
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
    const studios = [];
    for (const s of Array.isArray(m?.studios?.nodes) ? m.studios.nodes : []) {
      const name = String(s?.name || "").trim();
      if (name && !studios.includes(name)) studios.push(name);
    }
    const poster = httpsImage(m?.coverImage?.extraLarge) || httpsImage(m?.coverImage?.large);
    const backdrop = httpsImage(m?.bannerImage);
    const art = [];
    if (poster) art.push({ role: "poster", url: poster });
    if (backdrop) art.push({ role: "backdrop", url: backdrop });
    const summary = clip(stripHtml(m?.description), 2e4);
    const score = Number(m?.averageScore) || 0;
    const durationSec = Math.max(0, Math.min(4 * 3600, (Number(m?.duration) || 0) * 60));
    const out = [];
    for (let ep = 1; ep <= count; ep++) {
      const itemTitle = count > 1 ? `${title} - Episode ${ep}` : title;
      const fields = { content_type: "hentai", tags };
      if (date) fields.release_date = date;
      if (studios.length) fields.studios = studios;
      if (durationSec) fields.duration = durationSec;
      const item = {
        id: `hentai_${id}-${ep}`,
        level: "video",
        playable: true,
        title: clip(itemTitle, 1e3),
        etag: fnv(`${id}|${ep}|${m?.updatedAt || ""}|${title}|${count}|${poster}`),
        externalIds: { anilist: String(id) },
        fields,
        hints: { kind: "hentai", anilistId: id, title, aliases, episode: ep, episodes: count, date, format: String(m?.format || "") }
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
  function browsePage(page, order) {
    const sort = order === "newest" ? "START_DATE_DESC" : "POPULARITY_DESC";
    const data = anilist(
      `query($page:Int,$per:Int,$sort:[MediaSort]){Page(page:$page,perPage:$per){pageInfo{hasNextPage}
      media(type:ANIME,isAdult:true,sort:$sort,status_in:[FINISHED,RELEASING]){${MEDIA_FIELDS}}}}`,
      { page, per: PER_PAGE, sort: [sort] }
    );
    const media = Array.isArray(data?.Page?.media) ? data.Page.media : [];
    return { media, hasNext: Boolean(data?.Page?.pageInfo?.hasNextPage) };
  }
  function recentlyUpdated(sinceSec) {
    const data = anilist(
      `query($per:Int){Page(page:1,perPage:$per){media(type:ANIME,isAdult:true,sort:[UPDATED_AT_DESC],status_in:[FINISHED,RELEASING]){${MEDIA_FIELDS}}}}`,
      { per: PER_PAGE }
    );
    const media = Array.isArray(data?.Page?.media) ? data.Page.media : [];
    return media.filter((m) => Number(m?.updatedAt) >= sinceSec);
  }
  function search(query, limit) {
    const data = anilist(
      `query($q:String,$per:Int){Page(page:1,perPage:$per){media(type:ANIME,isAdult:true,search:$q){${MEDIA_FIELDS}}}}`,
      { q: query, per: Math.max(1, Math.min(25, limit)) }
    );
    return Array.isArray(data?.Page?.media) ? data.Page.media : [];
  }
  function lookupMal(idMal) {
    const data = anilist(`query($id:Int){Media(idMal:$id,type:ANIME){${MEDIA_FIELDS} isAdult}}`, { id: idMal });
    const m = data?.Media;
    return m && m.isAdult ? m : null;
  }
  function lookup(id) {
    const data = anilist(`query($id:Int){Media(id:$id,type:ANIME){${MEDIA_FIELDS} isAdult}}`, { id });
    const m = data?.Media;
    return m && m.isAdult ? m : null;
  }
  function words(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  }
  function hentaiQueries(t) {
    const out = [];
    const add = (s) => {
      const q = String(s || "").replace(/[!?:"()[\]]/g, " ").replace(/\s+/g, " ").trim();
      if (!/[a-z]{3}/i.test(q)) return;
      if (q && !out.some((x) => x.toLowerCase() === q.toLowerCase()) && out.length < 4) out.push(q);
    };
    add(t.title);
    if (t.episodes > 1) add(`${t.title} ${String(t.episode).padStart(2, "0")}`);
    for (const a of t.aliases) add(a);
    return out;
  }
  function numbersAfter(rest) {
    const nums = [];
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
  function matchHentaiRelease(t, releaseName) {
    const raw = String(releaseName || "");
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
      if (nums.length > 0 && nums[0] !== 1) return "Different episode or sequel";
      return "";
    }
    if (nums.length === 0) return "Episode number missing";
    if (nums.length >= 2 && !/\d$/.test(matched)) return "Sequel series, not this one";
    if (nums[0] !== t.episode) return `Different episode (${nums[0]})`;
    return "";
  }

  // theporndb/src/plugin.ts
  var TPDB_BASE = "https://api.theporndb.net";
  var KV_RATELIMIT_UNTIL = "tpdb:ratelimit:until";
  var KV_RATELIMIT_LAST = "tpdb:ratelimit:last";
  var KV_BACKGROUND_WINDOW = "tpdb:background:window";
  var BACKGROUND_PER_MINUTE = 14;
  var KV_LAST_BROWSE_ITEM = "tpdb:browse:last";
  var KV_HENTAI_SEEDED = "hentai:seeded";
  var DEFAULT_COOLDOWN_MS = 6e4;
  var MAX_COOLDOWN_MS = 36e5;
  var BROWSE_PER_PAGE = 25;
  var COLLECTIONS = {
    scene: "scenes",
    movie: "movies",
    jav: "jav",
    hentai: "hentai"
    // AniList, never sent to ThePornDB
  };
  var UNSAFE_QUERY_KEYS = /* @__PURE__ */ new Set([
    "api_key",
    "apikey",
    "token",
    "authorization",
    "password",
    "access_token"
  ]);
  var VIDEO_CONTAINERS = /* @__PURE__ */ new Set([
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
    "flv"
  ]);
  var RELEASE_BOUNDARY_TAGS = /* @__PURE__ */ new Set([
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
    "60fps"
  ]);
  var IMAGE_SET_RE = /\b(?:imageset|image[._ -]?set|picset|pic[._ -]?set|photoset|photo[._ -]?set|galleries)\b/i;
  var PROVIDER_DATE_RE = /\b(\d{4}|\d{2})[._ -](\d{2})[._ -](\d{2})\b/g;
  var SCENE_EPISODE_SUFFIX_RE = /\s+(?:[-–—]\s*)?S(\d{1,3})\s*:?\s*E(\d{1,4})\s*$/i;
  var EP_SE_RE = /\bS(\d{1,3})\s*E(\d{1,4})\b/gi;
  var EP_X_RE = /\b(\d{1,3})x(\d{2,4})\b/gi;
  var EP_WORDS_RE = /\bseason\s+(\d{1,3})\s+episode\s+(\d{1,4})\b/gi;
  var VALID_ID_RE = /^[a-z0-9][a-z0-9-]{1,127}$/i;
  function jsonResponse(status, body, headers) {
    return headers ? { status, headers, body } : { status, body };
  }
  function parseBody(req) {
    if (!req.body) return {};
    if (typeof req.body === "string") {
      try {
        const parsed = JSON.parse(req.body);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        return {};
      }
    }
    return typeof req.body === "object" ? req.body : {};
  }
  function kvGet2(key) {
    if (typeof ether === "undefined" || !ether.kv) return "";
    try {
      const v = ether.kv.get(key);
      return typeof v === "string" ? v : "";
    } catch {
      return "";
    }
  }
  function kvPut2(key, value) {
    if (typeof ether === "undefined" || !ether.kv) return;
    try {
      ether.kv.put(key, value);
    } catch {
    }
  }
  function getSettings(req) {
    let raw = {};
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
    const boolOr = (v, def) => typeof v === "boolean" ? v : def;
    const pagesRaw = Number(raw.pagesPerSync);
    const maxPagesPerSync = Number.isFinite(pagesRaw) && pagesRaw > 0 ? Math.max(1, Math.min(250, Math.trunc(pagesRaw))) : 150;
    const cat = typeof raw.indexerCategory === "string" && raw.indexerCategory.trim() ? raw.indexerCategory.trim() : "adult";
    const rawGender = String(raw.camGenderFilter || "f").toLowerCase();
    const camGenderFilter = rawGender === "fc" || rawGender === "all" ? rawGender : "f";
    const legacyMainstream = boolOr(raw.mainstreamOnly, true);
    return {
      includeScenes: boolOr(raw.includeScenes, true),
      includeMovies: boolOr(raw.includeMovies, true),
      includeJav: boolOr(raw.includeJav, false),
      includeHentai: boolOr(raw.includeHentai, false),
      hentaiTitles: clampInt(raw.hentaiTitles, 50, 3e3, 300),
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
      enableChaturbate: boolOr(raw.enableChaturbate, true),
      enableCamSoda: boolOr(raw.enableCamSoda, true),
      camGenderFilter,
      camTopLimit: clampInt(raw.camTopLimit, 10, 100, 60),
      camLiveTvIncludeTop: 0
    };
  }
  function clampInt(v, lo, hi, def) {
    if (v === void 0 || v === null || v === "") return def;
    const n = Number(v);
    if (!Number.isFinite(n)) return def;
    const t = Math.trunc(n);
    if (lo > 0 && t <= 0) return def;
    return Math.max(lo, Math.min(hi, t));
  }
  function stringList(v) {
    const rawItems = [];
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
    const seen = /* @__PURE__ */ new Set();
    const out = [];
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
  function enabledKinds(settings) {
    const out = [];
    if (settings.includeScenes) out.push("scene");
    if (settings.includeMovies) out.push("movie");
    if (settings.includeJav) out.push("jav");
    if (settings.includeHentai) out.push("hentai");
    return out;
  }
  function tpdbKinds(settings) {
    return enabledKinds(settings).filter((k) => k !== "hentai");
  }
  function getApiKey(fallbackField) {
    if (typeof ether !== "undefined" && ether.secret) {
      try {
        const secret = String(ether.secret.get("apiKey") || "").trim();
        if (secret) return secret;
      } catch {
      }
    }
    if (typeof fallbackField === "string" && fallbackField.trim()) {
      return fallbackField.trim();
    }
    return "";
  }
  var background = false;
  function runInBackground(fn) {
    const was = background;
    background = true;
    try {
      return fn();
    } finally {
      background = was;
    }
  }
  function spendBackgroundRequest() {
    const now = Date.now();
    let win = { start: now, n: 0 };
    try {
      const raw = JSON.parse(kvGet2(KV_BACKGROUND_WINDOW) || "null");
      if (raw && now - Number(raw.start) < 6e4) win = { start: Number(raw.start), n: Number(raw.n) || 0 };
    } catch {
    }
    if (win.n >= BACKGROUND_PER_MINUTE) {
      const sec = Math.max(1, Math.ceil((win.start + 6e4 - now) / 1e3));
      throw new TpdbHttpError(429, "Sync is pacing itself to leave ThePornDB requests for search.", sec);
    }
    win.n++;
    kvPut2(KV_BACKGROUND_WINDOW, JSON.stringify(win));
  }
  function cooldownRemainingMs() {
    const untilRaw = Number(kvGet2(KV_RATELIMIT_UNTIL));
    if (!Number.isFinite(untilRaw) || untilRaw <= 0) return 0;
    const rem = untilRaw - Date.now();
    return rem > 0 ? rem : 0;
  }
  function parseRetryAfterMs(headers) {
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
      return Math.max(1e3, Math.min(MAX_COOLDOWN_MS, sec * 1e3));
    }
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) {
      const delta = parsed - Date.now();
      if (delta <= 0) return 1e3;
      return Math.max(1e3, Math.min(MAX_COOLDOWN_MS, delta));
    }
    return DEFAULT_COOLDOWN_MS;
  }
  var TpdbHttpError = class extends Error {
    constructor(status, message, retryAfterSec = 0, upstreamStatus = 0) {
      super(message);
      __publicField(this, "status");
      __publicField(this, "retryAfterSec");
      __publicField(this, "upstreamStatus");
      this.status = status;
      this.retryAfterSec = retryAfterSec;
      this.upstreamStatus = upstreamStatus || status;
    }
  };
  function tpdbErrorReason(body) {
    if (typeof body !== "string" || !body.trim()) return "";
    let doc;
    try {
      doc = JSON.parse(body);
    } catch {
      return "";
    }
    const parts = [];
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
  function tpdbGet(pathWithQuery, apiKey) {
    if (!apiKey) {
      throw new TpdbHttpError(401, "Add a personal API token from ThePornDB in plugin setup.");
    }
    const coolingMs = cooldownRemainingMs();
    if (coolingMs > 0) {
      const sec = Math.max(1, Math.ceil(coolingMs / 1e3));
      throw new TpdbHttpError(429, "ThePornDB rate limit is cooling down. Retry shortly.", sec);
    }
    if (background) spendBackgroundRequest();
    kvPut2(KV_RATELIMIT_LAST, String(Date.now()));
    let resp;
    for (let attempt = 0; ; attempt++) {
      try {
        resp = ether.http.fetch({
          method: "GET",
          url: TPDB_BASE + pathWithQuery,
          headers: {
            Authorization: "Bearer " + apiKey,
            Accept: "application/json",
            "User-Agent": "Ether/TPDB"
          },
          timeoutMs: 15e3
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
      kvPut2(KV_RATELIMIT_UNTIL, String(Date.now() + waitMs));
      const sec = Math.max(1, Math.ceil(waitMs / 1e3));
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
  function scalarString(v) {
    if (typeof v === "string") return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    return "";
  }
  function clip2(s, max) {
    const trimmed = s.trim();
    if (trimmed.length <= max) return trimmed;
    return Array.from(trimmed).slice(0, max).join("");
  }
  function validTpdbId(id) {
    return VALID_ID_RE.test(id.trim());
  }
  function safeHttpsImageUrl(raw) {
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
  function pickImageSlot(slot) {
    if (!slot) return "";
    if (typeof slot === "string") return safeHttpsImageUrl(slot);
    if (typeof slot === "object") {
      const o = slot;
      for (const k of ["full", "large", "medium", "small", "url"]) {
        const u = safeHttpsImageUrl(o[k]);
        if (u) return u;
      }
    }
    return "";
  }
  function firstSafeImage(...candidates) {
    for (const c of candidates) {
      const u = pickImageSlot(c);
      if (u) return u;
    }
    return "";
  }
  function parseReleaseDate(raw) {
    const text = scalarString(raw);
    if (!text) return { released: 0, year: 0, date: "" };
    const datePrefix = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
    if (datePrefix) {
      const isoDay = `${datePrefix[1]}-${datePrefix[2]}-${datePrefix[3]}`;
      const ms2 = Date.parse(isoDay + "T00:00:00Z");
      if (Number.isFinite(ms2)) {
        const d = new Date(ms2);
        if (d.toISOString().slice(0, 10) === isoDay) {
          return { released: Math.floor(ms2 / 1e3), year: d.getUTCFullYear(), date: isoDay };
        }
      }
    }
    const ms = Date.parse(text);
    if (Number.isFinite(ms)) {
      const d = new Date(ms);
      return {
        released: Math.floor(ms / 1e3),
        year: d.getUTCFullYear(),
        date: d.toISOString().slice(0, 10)
      };
    }
    return { released: 0, year: 0, date: "" };
  }
  function appendUniqueCaseInsensitive(list, value) {
    if (!value) return;
    const lower = value.toLowerCase();
    for (const existing of list) {
      if (existing.toLowerCase() === lower) return;
    }
    list.push(value);
  }
  function personPortrait(p) {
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
  function extractPeople(rows) {
    if (!Array.isArray(rows)) return [];
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (let i = 0; i < Math.min(rows.length, 100); i++) {
      const p = rows[i];
      if (!p || typeof p !== "object") continue;
      const name = clip2(scalarString(p.name), 500);
      if (!name) continue;
      const rawId = scalarString(p.id);
      const dedupeKey = (validTpdbId(rawId) ? rawId : "") + "\0" + name.toLowerCase();
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      const thumb = personPortrait(p) || personPortrait(p.parent);
      out.push(thumb ? { name, thumb } : { name });
    }
    return out;
  }
  function fnv1aHex(input) {
    let h = 2166136261;
    for (let i = 0; i < input.length; i++) {
      h ^= input.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }
  function normalizeRecord(kind, rec) {
    if (!rec || typeof rec !== "object") return null;
    const rawId = scalarString(rec.id || rec._id || rec.uuid);
    const title = clip2(scalarString(rec.title), 1e3);
    if (!validTpdbId(rawId) || !title) return null;
    const rawType = scalarString(rec.type).toLowerCase();
    if (rawType) {
      const mapped = rawType === "scenes" ? "scene" : rawType === "movies" ? "movie" : rawType;
      if (mapped !== kind) return null;
    }
    const { released, year, date } = parseReleaseDate(rec.date);
    const summary = clip2(scalarString(rec.description), 2e4);
    const externalId = clip2(scalarString(rec.external_id), 256);
    const sku = clip2(scalarString(rec.sku), 256) || (kind === "jav" ? javCode(externalId, title) : "");
    const ratingNum = Number(rec.rating);
    const rating = Number.isFinite(ratingNum) && ratingNum > 0 && ratingNum <= 10 ? ratingNum : 0;
    const durationNum = Number(rec.duration);
    const duration = Number.isFinite(durationNum) && durationNum > 0 && durationNum <= 7 * 86400 ? Math.round(durationNum) : 0;
    let poster = firstSafeImage(
      rec.posters,
      rec.poster,
      rec.poster_image,
      rec.background,
      rec.image,
      rec.media?.url
    );
    const backdrop = firstSafeImage(
      rec.background_back,
      rec.background,
      rec.back_image,
      rec.image
    );
    if (!poster && backdrop) poster = backdrop;
    const studios = [];
    let primarySite = "";
    if (rec.site && typeof rec.site === "object") {
      primarySite = clip2(scalarString(rec.site.name), 500);
      for (const s of [rec.site, rec.site.parent, rec.site.network]) {
        if (s && typeof s === "object") {
          appendUniqueCaseInsensitive(studios, clip2(scalarString(s.name), 500));
        }
      }
    }
    const performers = extractPeople(rec.performers);
    const directors = extractPeople(rec.directors);
    const tags = [];
    if (Array.isArray(rec.tags)) {
      for (let i = 0; i < Math.min(rec.tags.length, 100); i++) {
        const t = rec.tags[i];
        const name = clip2(scalarString(typeof t === "string" ? t : t?.name), 200);
        appendUniqueCaseInsensitive(tags, name);
      }
    }
    const aliases = [];
    if (Array.isArray(rec.aliases)) {
      for (let i = 0; i < Math.min(rec.aliases.length, 50); i++) {
        appendUniqueCaseInsensitive(aliases, clip2(scalarString(rec.aliases[i]), 1e3));
      }
    }
    const art = [];
    if (poster) art.push({ role: "poster", url: poster });
    if (backdrop) art.push({ role: "backdrop", url: backdrop });
    const fields = {
      content_type: kind
    };
    if (date) fields.release_date = date;
    if (studios.length > 0) fields.studios = studios;
    if (performers.length > 0) fields.performers = performers;
    if (directors.length > 0) fields.directors = directors;
    if (tags.length > 0) fields.tags = tags;
    if (sku) fields.sku = sku;
    if (primarySite) fields.site = primarySite;
    if (duration > 0) fields.duration = duration;
    const externalRef = {
      tpdb: `${kind}:${rawId}`
    };
    if (sku) externalRef.sku = sku;
    const updatedStamp = scalarString(rec.updated_at || rec.updated || "");
    const etag = fnv1aHex(`${kind}:${rawId}|${updatedStamp}|${title}|${date}|${sku}|${poster}`);
    const item = {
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
        performers: performers.map((p) => p.name)
      }
    };
    if (summary) item.summary = summary;
    if (year > 0) item.year = year;
    if (released > 0) item.released = released;
    if (rating > 0) item.rating = rating;
    if (art.length > 0) item.art = art;
    return item;
  }
  function parseItemId(raw) {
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
  function encodeCursor(obj) {
    return JSON.stringify(obj);
  }
  function decodeCursor(raw, fallback) {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? { ...fallback, ...parsed } : fallback;
    } catch {
      return fallback;
    }
  }
  function extractLastPage(doc) {
    const lp = Number(doc?.meta?.last_page ?? doc?.last_page ?? 0);
    return Number.isFinite(lp) && lp > 0 ? Math.trunc(lp) : 0;
  }
  var NON_MAINSTREAM = /\b(i\s*want\s*clips|your\s*vids|amateurs?|homemade|only\s*fans|onlyfans|fansly|many\s*vids|manyvids|clips\s*4\s*sale|clips4sale|iwant\s*clips|iwantclips|loyal\s*fans|loyalfans|just\s*for\s*fans|justfor\.?fans|fan\s*centro|fancentro|admireme|patreon|modelhub|model\s*centro|modelcentro|ap\s*clips|apclips|niteflirt|chaturbate|myfreecams|camsoda|stripchat|bongacams|xvideos|xhamster|pornhub|fanvue|fantrie|frisk|unlockd|4based|avn\s*stars|mym\.fans|pocket\s*stars|clipvia|faphouse|xvideos\s*red)\b/i;
  var NOT_STRAIGHT_TAG = /\b(gay|male on male|bisexual male|bi male|bisexual|trans|transgender|transsexual|shemale|ts|tgirl|t-girl|ladyboy|futanari|femboy|sissy|crossdress(ing|er)?|twink|bear|jock|daddy \/ son|gay porn)\b/i;
  var NOT_STRAIGHT_SITE = /\b(gay|men|boys?|twinks?|bareback|raw\s*fuck\s*club|asg\s*max|dick\s*wadd|treasure\s*island|men\.com|sean\s*cody|seancody|bel\s*ami|belami|helix|corbin\s*fisher|cockyboys|next\s*door\s*(buddies|male|studios|world|ebony|twink)|falcon|raging\s*stallion|hot\s*house|lucas\s*entertainment|men\s*at\s*play|men\s*of\s*montreal|str8|bromo|bound\s*gods|kink\s*men|nakedsword|titan\s*men|treasure\s*island|dominic\s*ford|randy\s*blue|chaosmen|active\s*duty|mennetwork|trans|ts\s|tsseduction|ts\s*seduction|grooby|shemale|tgirl|ladyboy|transangels|trans500|transsensual|trans\s*erotica|tranny|bigstr|twistys\s*trans|sissy|femboy|bimale|bi\s*sex)/i;
  function performerGender(p) {
    const g = p?.extra?.gender ?? p?.extras?.gender ?? p?.parent?.extras?.gender ?? p?.parent?.extra?.gender ?? p?.gender ?? "";
    return String(g || "").toLowerCase();
  }
  function isStraight(row) {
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
    if (male > 0 && female === 0 && male === performers.length) return false;
    return true;
  }
  function siteNames(row) {
    const out = [];
    const site = row?.site;
    if (site && typeof site === "object") {
      for (const s of [site, site.parent, site.network]) {
        if (s && typeof s === "object" && s.name) out.push(String(s.name));
      }
    }
    return out.join(" | ");
  }
  function todayISO(offsetDays = 0) {
    return new Date(Date.now() + offsetDays * 864e5).toISOString().slice(0, 10);
  }
  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function matchesExcludedTag(row, excludedTags) {
    if (excludedTags.length === 0) return false;
    const tagNames = [];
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
  function isVrRecord(row, sites) {
    if (/\bvr\b|virtual reality/i.test(sites)) return true;
    if (Array.isArray(row.tags)) {
      for (const t of row.tags) {
        const name = String(typeof t === "string" ? t : t?.name || "").trim().toLowerCase();
        if (name === "vr" || name === "virtual reality") return true;
      }
    }
    return false;
  }
  function keepRecord(kind, row, settings) {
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
  var NETWORKS = [
    "Vixen Media Group",
    "Brazzers",
    "Reality Kings",
    "Mofos",
    "Digital Playground",
    "Babes",
    "Twistys",
    "Fake Hub",
    "Sexy Hub",
    "Naughty America",
    "Bang Bros",
    "Team Skeet",
    "Nubiles",
    "Porn Pros",
    "Evil Angel",
    "Jules Jordan",
    "Elegant Angel",
    "Manuel Ferrara",
    "Adult Time",
    "Girlsway",
    "Pure Taboo",
    "21Sextury",
    "New Sensations",
    "Hustler",
    "Wicked",
    "Penthouse",
    "Private",
    "Dorcel",
    "Lets Doe It",
    "DDF Network",
    "Score Pass",
    "Spizoo",
    "Hard X",
    "ArchAngel",
    "Lethal Pass",
    "Devil's Film",
    "X-Art",
    "Bellesa",
    "Passion HD",
    "Tiny4K",
    "Cum4K",
    "Exotic4K",
    "Lubed",
    "Holed",
    "POVD",
    "Pure Mature",
    "Fantasy HD",
    "Dane Jones",
    "Lesbea",
    "Massage Rooms",
    "Hands On Hardcore",
    "Dogfart Network",
    "Zero Tolerance",
    "Sweet Sinner",
    "Mile High",
    "Jacquie et Michel",
    "My Family Pies",
    "Family Strokes",
    "Spyfam",
    "Mylf",
    "Sis Loves Me",
    "Club Seventeen",
    "Teen Mega World",
    "Blacked",
    "Tushy",
    "Deeper"
  ];
  function configuredNetworks(settings) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    const add = (name) => {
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
  function inConfiguredNetworks(row, settings) {
    const names = siteNames(row).toLowerCase();
    const nets = configuredNetworks(settings);
    return nets.some((n) => names.includes(n.toLowerCase()));
  }
  function siteIdFor(name, apiKey) {
    const cacheKey2 = "tpdb:site:" + name.toLowerCase();
    const cached = kvGet2(cacheKey2);
    if (cached) return Number(cached) || 0;
    let id = 0;
    try {
      const doc = tpdbGet(`/sites?q=${encodeURIComponent(name)}&per_page=10`, apiKey);
      const rows = Array.isArray(doc?.data) ? doc.data : [];
      const want = name.toLowerCase();
      const exact = rows.find((r) => String(r?.name || "").toLowerCase() === want);
      const pick = exact || rows[0];
      id = Number(pick?.id) || 0;
    } catch (err) {
      if (err && Number(err.status) === 429) throw err;
    }
    kvPut2(cacheKey2, String(id || -1));
    return id;
  }
  function handleBrowse(body, settings) {
    const apiKey = getApiKey();
    const networks = configuredNetworks(settings);
    const tpdbReady = Boolean(apiKey) && (networks.length > 0 || settings.includeAllStudiosRecent);
    const kinds = enabledKinds(settings).filter((k2) => k2 === "hentai" || tpdbReady);
    if (kinds.length === 0) {
      return jsonResponse(200, { items: [] });
    }
    const limit = Math.max(1, Math.min(500, Number(body.limit || 200)));
    const defaultPhase = networks.length > 0 ? "net" : "all";
    const cur = decodeCursor(body.cursor, { k: 0, phase: defaultPhase, n: 0, page: 1, ceil: "" });
    let k = Math.max(0, Math.trunc(Number(cur.k) || 0));
    let phase = cur.phase === "all" ? "all" : "net";
    if (phase === "net" && networks.length === 0) phase = "all";
    let n = Math.max(0, Math.trunc(Number(cur.n) || 0));
    let page = Math.max(1, Math.trunc(Number(cur.page) || 1));
    let ceil = typeof cur.ceil === "string" ? cur.ceil : "";
    const out = [];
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
        if (out.length > 0 && out.length + 150 > limit) break;
        const maxPages = Math.max(1, Math.ceil(settings.hentaiTitles / 50));
        const res = browsePage(page, settings.hentaiOrder);
        fetches++;
        for (const m of res.media) out.push(...episodeItems(m));
        if (!res.hasNext || page >= maxPages || res.media.length === 0) {
          kvPut2(KV_HENTAI_SEEDED, `${settings.hentaiOrder}:${settings.hentaiTitles}`);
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
        const doc2 = tpdbGet(
          `/${COLLECTIONS[kind]}?site_id=${siteId}&site_operation=${encodeURIComponent("Site/Parent")}&orderBy=recently_released&page=${page}&per_page=${BROWSE_PER_PAGE}`,
          apiKey
        );
        fetches++;
        const rows2 = Array.isArray(doc2?.data) ? doc2.data : [];
        for (const row of rows2) {
          if (!keepRecord(kind, row, settings)) continue;
          const item = normalizeRecord(kind, row);
          if (item) out.push(item);
        }
        const lastPage2 = extractLastPage(doc2);
        if (rows2.length < BROWSE_PER_PAGE || lastPage2 > 0 && page >= lastPage2) advanceNetwork();
        else page++;
        continue;
      }
      if (!settings.includeAllStudiosRecent) {
        nextKind();
        continue;
      }
      const floor = todayISO(-(kind === "scene" ? settings.sceneDays : settings.movieDays));
      const windowArgs = ceil ? `&date=${ceil}&date_operation=${encodeURIComponent("<=")}` : "";
      const doc = tpdbGet(
        `/${COLLECTIONS[kind]}?orderBy=recently_released&page=${page}&per_page=${BROWSE_PER_PAGE}${windowArgs}`,
        apiKey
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
      if (rows.length < BROWSE_PER_PAGE || lastPage > 0 && page >= lastPage || pageOldest && pageOldest < floor) {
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
      kvPut2(KV_LAST_BROWSE_ITEM, JSON.stringify(out[out.length - 1]));
    } else if (hasMore) {
      try {
        const last = JSON.parse(kvGet2(KV_LAST_BROWSE_ITEM) || "null");
        if (last && typeof last === "object") out.push(last);
      } catch {
      }
    }
    return jsonResponse(200, hasMore ? { items: out, nextCursor: encodeCursor({ k, phase, n, page, ceil }) } : { items: out });
  }
  var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  var TPDB_LINK_RE = /^(?:https?:\/\/)?(?:www\.|api\.)?theporndb\.net\/(scenes|movies|jav|performers|performer-sites|sites|networks|directors)\/([^\/?#\s]+)(\/[^?#\s]*)?(?:[?#].*)?$/i;
  var ANILIST_LINK_RE = /^(?:https?:\/\/)?(?:www\.)?anilist\.co\/anime\/(\d{1,9})(?:[\/?#].*)?$/i;
  var MAL_LINK_RE = /^(?:https?:\/\/)?(?:www\.)?myanimelist\.net\/anime\/(\d{1,9})(?:[\/?#].*)?$/i;
  var OWN_ID_RE = /^(scene|movie|jav)_([a-z0-9][a-z0-9-]{1,127})$/i;
  var OWN_HENTAI_ID_RE = /^hentai_(\d{1,9})(?:-(\d{1,5}))?$/i;
  var OWN_ENTITY_RE = /^(performer|site|director)_([a-z0-9][a-z0-9-]{0,127})$/i;
  var BARE_NUMBER_RE = /^\d{5,9}$/;
  var SCENE_HASH_RE = /^[0-9a-f]{16}$/i;
  var JAV_CODE_RE = /^([a-z]{2,6})(-?)(\d{2,6})([a-z]?)$/i;
  var RELEASE_DATE_RE = /(?:^|[\s._-])(?:\d{4}|\d{2})[._-]\d{2}[._-]\d{2}(?:$|[\s._-])/;
  var OTHER_LINK_RE = /^(?:https?:\/\/|www\.)[^\s\/]+\.[^\s\/]+(?:\/\S*)?$/i;
  function isSlugId(id) {
    return !UUID_RE.test(id) && !/^\d+$/.test(id);
  }
  function parseSearchLookup(raw) {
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
      if (m[3] && m[3] !== "/" || !validTpdbId(id)) return null;
      const kind = section === "scenes" ? "scene" : section === "movies" ? "movie" : "jav";
      return { source: "tpdb", kind, id, slug: isSlugId(id) };
    }
    m = ANILIST_LINK_RE.exec(q);
    if (m) return { source: "anilist", mediaId: Number(m[1]), episode: 0 };
    m = MAL_LINK_RE.exec(q);
    if (m) return { source: "mal", malId: Number(m[1]) };
    m = OWN_HENTAI_ID_RE.exec(q);
    if (m) return { source: "anilist", mediaId: Number(m[1]), episode: m[2] ? Number(m[2]) : 0 };
    m = OWN_ID_RE.exec(q);
    if (m) return { source: "tpdb", kind: m[1].toLowerCase(), id: m[2], slug: false };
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
  function entityFrom(rec, extraNames = []) {
    if (!rec || typeof rec !== "object") return null;
    const num = Number(rec._id ?? (typeof rec.id === "number" ? rec.id : NaN));
    const uuid = typeof rec.id === "string" && UUID_RE.test(rec.id) ? rec.id.toLowerCase() : typeof rec.uuid === "string" ? rec.uuid.toLowerCase() : "";
    const names = [];
    for (const n of [rec.name, rec.full_name, ...extraNames]) {
      const s = scalarString(n).toLowerCase();
      if (s && !names.includes(s)) names.push(s);
    }
    if (!(num > 0) && !uuid) return null;
    return { num: num > 0 ? Math.trunc(num) : 0, uuid, names };
  }
  function personMatches(p, who) {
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
  function credits(row, field, who) {
    const cast = row?.[field];
    if (!Array.isArray(cast)) return true;
    return cast.some((p) => personMatches(p, who));
  }
  function onSite(row, site) {
    const ids = [Number(row?.site_id)];
    const s = row?.site;
    if (!s || typeof s !== "object") return Number.isFinite(ids[0]) ? ids[0] === site.num : true;
    ids.push(Number(s.id), Number(s.parent_id), Number(s.network_id), Number(s.parent?.id), Number(s.network?.id));
    if (ids.includes(site.num)) return true;
    return [s.name, s.parent?.name, s.network?.name].some((n) => site.names.includes(scalarString(n).toLowerCase()));
  }
  function fetchRecord(path, apiKey) {
    try {
      const doc = tpdbGet(path, apiKey);
      const rec = doc?.data && typeof doc.data === "object" && !Array.isArray(doc.data) ? doc.data : null;
      return rec;
    } catch (err) {
      if (err instanceof TpdbHttpError && err.status === 404) return null;
      throw err;
    }
  }
  function tpdbList(path, apiKey) {
    try {
      return tpdbGet(path, apiKey);
    } catch (err) {
      if (err instanceof TpdbHttpError && err.status === 404) return { data: [] };
      throw err;
    }
  }
  function resolvePerformer(id, apiKey) {
    const rec = fetchRecord(`/performers/${encodeURIComponent(id)}`, apiKey);
    return rec ? entityFrom(rec, Array.isArray(rec.aliases) ? rec.aliases.slice(0, 20) : []) : null;
  }
  function resolvePerformerSite(id, apiKey) {
    const rec = fetchRecord(`/performer-sites/${encodeURIComponent(id)}`, apiKey);
    if (!rec) return null;
    if (rec.parent && typeof rec.parent === "object") {
      return entityFrom(rec.parent, Array.isArray(rec.parent.aliases) ? rec.parent.aliases.slice(0, 20) : []);
    }
    return entityFrom(rec);
  }
  function resolveSite(id, apiKey) {
    const rec = fetchRecord(`/sites/${encodeURIComponent(id)}`, apiKey);
    if (!rec) return null;
    const num = Number(rec.id);
    if (!(num > 0)) return null;
    return { num: Math.trunc(num), uuid: scalarString(rec.uuid).toLowerCase(), names: [rec.name, rec.short_name].map((n) => scalarString(n).toLowerCase()).filter(Boolean) };
  }
  function resolveDirector(id, apiKey) {
    if (/^\d+$/.test(id)) return { num: Number(id), uuid: "", names: [] };
    const words2 = UUID_RE.test(id) ? id : id.replace(/[-_]+/g, " ").trim();
    const doc = tpdbList(`/directors?q=${encodeURIComponent(words2)}&per_page=10`, apiKey);
    const rows = Array.isArray(doc?.data) ? doc.data : [];
    const want = id.toLowerCase();
    const hit = rows.find(
      (r) => [r?.uuid, r?.slug, r?.id].some((v) => String(v ?? "").toLowerCase() === want) || String(r?.name || "").toLowerCase() === words2.toLowerCase()
    );
    if (!hit) return null;
    const num = Number(hit.id);
    if (!(num > 0)) return null;
    return { num, uuid: scalarString(hit.uuid).toLowerCase(), names: [scalarString(hit.name).toLowerCase()].filter(Boolean) };
  }
  var NAME_CACHE_MS = 7 * 864e5;
  function cachedEntity(key, find) {
    const raw = kvGet2(key);
    if (raw) {
      try {
        const v = JSON.parse(raw);
        if (v && Number(v.at) > Date.now() - NAME_CACHE_MS) return v.e || null;
      } catch {
      }
    }
    const e = find();
    kvPut2(key, JSON.stringify({ at: Date.now(), e }));
    return e;
  }
  function performerByName(name, apiKey) {
    return cachedEntity("tpdb:pname:" + name.toLowerCase(), () => {
      const doc = tpdbList(`/performers?q=${encodeURIComponent(name)}&per_page=10`, apiKey);
      const rows = Array.isArray(doc?.data) ? doc.data : [];
      const want = name.toLowerCase();
      const hit = rows.find((r) => String(r?.name || "").toLowerCase() === want);
      return hit ? entityFrom(hit) : null;
    });
  }
  function siteByName(name, apiKey) {
    return cachedEntity("tpdb:sname:" + name.toLowerCase(), () => {
      const doc = tpdbList(`/sites?q=${encodeURIComponent(name)}&per_page=10`, apiKey);
      const rows = Array.isArray(doc?.data) ? doc.data : [];
      const want = name.toLowerCase();
      const hit = rows.find((r) => [r?.name, r?.short_name].some((n) => String(n || "").toLowerCase() === want));
      const num = Number(hit?.id);
      return num > 0 ? { num: Math.trunc(num), uuid: scalarString(hit.uuid).toLowerCase(), names: [want] } : null;
    });
  }
  function entityFilter(facet, e) {
    if (facet === "performer") return `performer_id=${e.num}`;
    if (facet === "director") return `director_id=${e.num}`;
    return `site_id=${e.num}&site_operation=${encodeURIComponent("Site/Parent/Network")}`;
  }
  function entityKeeps(facet, e, row) {
    if (facet === "performer") return credits(row, "performers", e);
    if (facet === "director") return credits(row, "directors", e);
    return onSite(row, e);
  }
  function newestFirst(items) {
    return items.sort((a, b) => Number(b.released || 0) - Number(a.released || 0));
  }
  function entityTitles(facet, e, kinds, apiKey, deadline, maxKinds = kinds.length) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (kind, rows) => {
      let n2 = 0;
      for (const row of rows) {
        if (!entityKeeps(facet, e, row)) continue;
        const item = normalizeRecord(kind, row);
        if (item && !seen.has(item.id)) {
          seen.add(item.id);
          out.push(item);
          n2++;
        }
      }
      return n2;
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
        add(kinds[i], (Array.isArray(doc?.data) ? doc.data : []).filter((r) => Array.isArray(r?.performers)));
      }
    }
    return newestFirst(out);
  }
  function listRows(query, kinds, apiKey, deadline) {
    const out = [];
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
  function lookupExact(lk, settings, apiKey, deadline) {
    if (lk.source === "anilist" || lk.source === "mal") {
      if (!settings.includeHentai) return [];
      const media = lk.source === "mal" ? lookupMal(lk.malId) : lookup(lk.mediaId);
      const items = media ? episodeItems(media) : [];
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
        const order = ["jav", "scene", "movie"].filter((k) => kinds.includes(k));
        return listRows(`sku=${encodeURIComponent(lk.code)}`, order, apiKey, deadline);
      }
      case "parse":
        return listRows(`parse=${encodeURIComponent(lk.text)}`, kinds, apiKey, deadline);
      case "url":
        return listRows(`url=${encodeURIComponent(lk.url)}`, kinds, apiKey, deadline);
    }
    return [];
  }
  function fallbackQuery(lk, query) {
    const words2 = (s) => s.replace(/[-_.]+/g, " ").replace(/\s+/g, " ").trim();
    switch (lk.source) {
      case "anilist":
      case "mal":
      case "hash":
        return "";
      case "tpdb":
        return lk.slug ? words2(lk.id) : query;
      case "performer":
        return lk.bare ? query : isSlugId(lk.id) ? words2(lk.id) : "";
      case "performerSite":
      case "site":
      case "director":
        return isSlugId(lk.id) ? words2(lk.id) : "";
      case "sku":
        return lk.code;
      case "parse":
        return words2(lk.text);
      case "url": {
        let url;
        try {
          url = new URL(lk.url);
        } catch {
          return "";
        }
        const segs = url.pathname.split("/").filter((s) => /[a-z]/i.test(s) && /[-_]/.test(s));
        const last = segs.length > 0 ? words2(segs[segs.length - 1].replace(/\.[a-z0-9]{2,5}$/i, "")) : "";
        if (last.split(" ").length >= 2) return last;
        const labels = url.hostname.toLowerCase().replace(/^www\./, "").split(".");
        return url.pathname.replace(/\/+$/, "") === "" && labels.length >= 2 && labels[0].length >= 3 ? labels[0] : "";
      }
    }
    return "";
  }
  var SEARCH_BUDGET_MS = 1500;
  var NAME_LOOKUP_RE = /^[\p{L}\p{M}][\p{L}\p{M}'’. &-]{1,58}[\p{L}\p{M}.]$/u;
  function nameMatches(query, kinds, apiKey, deadline) {
    if (!NAME_LOOKUP_RE.test(query) || query.split(/\s+/).length > 5 || kinds.length === 0) return [];
    const out = [];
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
  function handleSearch(body, settings) {
    const started = Date.now();
    const deadline = started + SEARCH_BUDGET_MS;
    let query = String(body.query || "").trim();
    const apiKey = getApiKey();
    const limit = Math.max(1, Math.min(100, Number(body.limit || 25)));
    const lookup2 = parseSearchLookup(query);
    if (lookup2) {
      if (!body.cursor) {
        const exact = lookupExact(lookup2, settings, apiKey, deadline);
        const cap = lookup2.source === "anilist" || lookup2.source === "mal" ? 100 : limit;
        if (exact.length > 0) return jsonResponse(200, { items: exact.slice(0, cap) });
      }
      query = fallbackQuery(lookup2, query);
    }
    const kinds = apiKey ? tpdbKinds(settings) : [];
    if (!query || kinds.length === 0 && !settings.includeHentai) {
      return jsonResponse(200, { items: [] });
    }
    const cur = decodeCursor(body.cursor, { page: 1, off: 0 });
    const page = Math.max(1, Math.trunc(Number(cur.page) || 1));
    let off = Math.max(0, Math.trunc(Number(cur.off) || 0));
    const perKind = Math.min(BROWSE_PER_PAGE, Math.max(10, limit));
    const merged = [];
    const seen = /* @__PURE__ */ new Set();
    let anyHasMore = false;
    if (settings.includeHentai && page === 1) {
      for (const m of search(query, 10)) {
        for (const item of episodeItems(m)) {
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
    let lead = [];
    if (!lookup2 && !body.cursor) {
      try {
        for (const item of nameMatches(query, kinds, apiKey, deadline)) {
          if (!lead.some((x) => x.id === item.id)) lead.push(item);
        }
      } catch {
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
        nextCursor: encodeCursor({ page, off })
      });
    }
    if (anyHasMore && page < 20) {
      return jsonResponse(200, {
        items,
        nextCursor: encodeCursor({ page: page + 1, off: 0 })
      });
    }
    return jsonResponse(200, { items });
  }
  function handleDetail(rawId) {
    const parsed = parseItemId(rawId);
    if (!parsed) {
      return jsonResponse(404, { error: { code: "not_found", message: "Invalid ThePornDB item identifier." } });
    }
    if (parsed.kind === "hentai") {
      const m = /^(\d+)-(\d+)$/.exec(parsed.uuid);
      const media = m ? lookup(Number(m[1])) : null;
      const item2 = media ? episodeItems(media).find((x) => x.id === `hentai_${parsed.uuid}`) : null;
      if (!item2) return jsonResponse(404, { error: { code: "not_found", message: "Item not found on AniList." } });
      return jsonResponse(200, item2);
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
  function handleChanges(body, settings) {
    const rawCursor = typeof body.cursor === "string" ? body.cursor.trim() : "";
    const today = todayISO();
    if (!rawCursor) {
      return jsonResponse(200, { upserts: [], deletes: [], nextCursor: today, complete: true });
    }
    const apiKey = getApiKey();
    const kinds = enabledKinds(settings).filter((k) => k === "hentai" || Boolean(apiKey));
    if (kinds.length === 0) {
      return jsonResponse(200, { upserts: [], deletes: [], nextCursor: rawCursor, complete: true });
    }
    let state = { since: rawCursor.slice(0, 10), startedAt: today, k: 0, page: 1, plain: [], skipped: false };
    if (rawCursor.startsWith("{")) state = decodeCursor(rawCursor, state);
    if (!Array.isArray(state.plain)) state.plain = [];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(state.since)) state.since = todayISO(-3);
    const from = new Date(Date.parse(state.since) - 864e5).toISOString().slice(0, 10);
    const upserts = [];
    let fetches = 0;
    while (state.k < kinds.length && fetches < 25) {
      const kind = kinds[state.k];
      if (kind === "hentai") {
        const seedSig = `${settings.hentaiOrder}:${settings.hentaiTitles}`;
        if (kvGet2(KV_HENTAI_SEEDED) !== seedSig) {
          const maxPages = Math.max(1, Math.ceil(settings.hentaiTitles / 50));
          const res = browsePage(state.page, settings.hentaiOrder);
          fetches++;
          for (const m of res.media) upserts.push(...episodeItems(m));
          if (!res.hasNext || state.page >= maxPages || res.media.length === 0) {
            kvPut2(KV_HENTAI_SEEDED, seedSig);
            state.k++;
            state.page = 1;
          } else {
            state.page++;
          }
          if (upserts.length >= 400) break;
          continue;
        }
        const since = Math.floor(Date.parse(from + "T00:00:00Z") / 1e3);
        for (const m of recentlyUpdated(since)) upserts.push(...episodeItems(m));
        fetches++;
        state.k++;
        state.page = 1;
        continue;
      }
      const dated = !state.plain.includes(kind);
      const filter = dated ? `&date=${from}&date_operation=${encodeURIComponent(">=")}` : "";
      let doc;
      try {
        doc = tpdbGet(
          `/${COLLECTIONS[kind]}?orderBy=recently_released${filter}&page=${state.page}&per_page=${BROWSE_PER_PAGE}`,
          apiKey
        );
      } catch (err) {
        fetches++;
        if (err instanceof TpdbHttpError && err.status === 429 && (upserts.length > 0 || fetches > 1)) {
          return jsonResponse(200, { upserts, deletes: [], nextCursor: encodeCursor(state), complete: false });
        }
        if (!(err instanceof TpdbHttpError) || err.upstreamStatus !== 422) throw err;
        if (dated) {
          state.plain.push(kind);
          state.page = 1;
          continue;
        }
        try {
          console.warn(`changes: skipped ${kind}: ${err.message}`);
        } catch {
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
        if (!settings.includeAllStudiosRecent && !inConfiguredNetworks(row, settings)) continue;
        if (!keepRecord(kind, row, settings)) continue;
        const item = normalizeRecord(kind, row);
        if (item) upserts.push(item);
      }
      const lastPage = extractLastPage(doc);
      const done = rows.length < BROWSE_PER_PAGE || lastPage > 0 && state.page >= lastPage || state.page >= 396 || !dated && pageOldest !== "" && pageOldest < from;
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
      deletes: [],
      // A pass that had to skip a kind keeps its start day, so the next
      // pass reads those days again instead of losing them.
      nextCursor: finished ? state.skipped ? state.since : state.startedAt : encodeCursor(state),
      complete: finished
    });
  }
  function normalizeProviderCode(raw) {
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
      } else {
        return "";
      }
    }
    return letters && digits ? out : "";
  }
  function providerWords(s) {
    return String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/\s+/g, " ");
  }
  function providerContains(name, value) {
    const w = providerWords(value);
    if (!w) return false;
    return (" " + providerWords(name) + " ").includes(" " + w + " ");
  }
  function providerSiteWords(site) {
    const words2 = providerWords(site);
    if (!words2) return [];
    const joined = words2.replace(/\s+/g, "");
    return joined !== words2 ? [words2, joined] : [words2];
  }
  function providerSceneEpisode(title) {
    const m = SCENE_EPISODE_SUFFIX_RE.exec(title);
    if (!m || m.index === void 0) return null;
    const base = title.slice(0, m.index).trim();
    if (!base) return null;
    return { base, season: Number(m[1]), episode: Number(m[2]) };
  }
  function sceneReleaseEpisode(name, season, episode) {
    const spaced = " " + name.replace(/[._:]/g, " ");
    let numbered = false;
    for (const re of [EP_SE_RE, EP_X_RE, EP_WORDS_RE]) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(spaced)) !== null) {
        numbered = true;
        if (Number(m[1]) !== season || Number(m[2]) !== episode) {
          return { numbered: true, conflict: true };
        }
      }
    }
    return { numbered, conflict: false };
  }
  function escapeRegExpChar(ch) {
    return ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function providerCodeMatch(name, rawCode) {
    const code = normalizeProviderCode(rawCode);
    if (!code) return false;
    const parts = Array.from(code).map(escapeRegExpChar).join("[._ -]*");
    const re = new RegExp(`(?:^|[^a-z0-9])${parts}(?:$|[^a-z0-9])`, "i");
    return re.test(name);
  }
  function providerConflictingCode(name, rawCode) {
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
    let m;
    while ((m = re.exec(name)) !== null) {
      const digits = m[1];
      const suffix = m[2] || "";
      if (digits !== wantDigits || wantSuffix && suffix && suffix.toLowerCase() !== wantSuffix.toLowerCase()) {
        return true;
      }
    }
    return false;
  }
  function onlyCreditedNames(segment, cast) {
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
  function releaseTagFollows(token) {
    const t = token.toLowerCase();
    if (RELEASE_BOUNDARY_TAGS.has(t)) return true;
    return /^\d{3,4}p$/.test(t) || /^\d{2,3}fps$/.test(t);
  }
  function stripKnownExtension(name) {
    const dot = name.lastIndexOf(".");
    if (dot <= 0) return name;
    const ext = name.slice(dot + 1).toLowerCase();
    return VIDEO_CONTAINERS.has(ext) ? name.slice(0, dot) : name;
  }
  function unnumberedSceneIdentity(target, rawName, base) {
    const normalized = rawName.replace(/_/g, ".");
    PROVIDER_DATE_RE.lastIndex = 0;
    const dateMatch = PROVIDER_DATE_RE.exec(normalized);
    if (!dateMatch || dateMatch.index === void 0 || !target.date || !target.site) {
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
  function parseReleaseRoughTitleAndYear(rawName) {
    const baseName = stripKnownExtension(rawName.replace(/\\/g, "/").split("/").pop() || rawName);
    const episodic = /\bS\d{1,3}\s*E\d{1,4}\b|\bS\d{1,3}\b|\b\d{1,2}x\d{2,3}\b/i.test(baseName);
    const tokens = baseName.replace(/[._-]+/g, " ").trim().split(/\s+/).filter(Boolean);
    const titleTokens = [];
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
  function undatedSceneMatches(target, releaseName, wantYear) {
    if (target.kind !== "scene" || !target.site || target.performers.length === 0) return false;
    const parsed = parseReleaseRoughTitleAndYear(releaseName);
    if (parsed.year > 0 && parsed.year !== wantYear || parsed.episodic) return false;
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
    const cast = target.performers.map(providerWords).filter((w) => w.includes(" "));
    for (const candidateTitle of [target.title, ...target.aliases]) {
      const words2 = providerWords(candidateTitle);
      if (!words2.includes(" ")) continue;
      const hay = " " + body + " ";
      const needle = " " + words2 + " ";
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
  function tpdbQueries(target) {
    if (target.kind === "hentai") {
      return hentaiQueries({ title: target.title, aliases: target.aliases, year: target.year, episode: target.episode || 1, episodes: target.episodes || 1 });
    }
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (raw) => {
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
  function matchTpdbRelease(target, releaseName) {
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
    let titleOk = providerContains(name, target.title) || target.aliases.some((alias) => providerContains(name, alias));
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
      let m;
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
  function targetFromItem(item) {
    const hints = item?.hints && typeof item.hints === "object" ? item.hints : {};
    const fields = item?.fields && typeof item.fields === "object" ? item.fields : {};
    const parsedId = parseItemId(String(item?.id || ""));
    const rawKind = String(hints.kind || fields.content_type || parsedId?.kind || "scene").toLowerCase();
    const kind = rawKind === "movie" || rawKind === "jav" || rawKind === "hentai" ? rawKind : "scene";
    const studiosField = Array.isArray(fields.studios) ? fields.studios : [];
    const performersField = Array.isArray(fields.performers) ? fields.performers.map((p) => typeof p === "string" ? p : scalarString(p?.name)).filter(Boolean) : [];
    let date = scalarString(hints.date);
    if (!date && Number(item?.released) > 0) {
      date = new Date(Number(item.released) * 1e3).toISOString().slice(0, 10);
    }
    const rawDuration = Number(fields.duration || hints.duration || item?.duration || 0);
    const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? rawDuration : 0;
    if (kind === "hentai") {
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
        episodes: Number(hints.episodes) || 1
      };
    }
    return {
      kind,
      tpdbId: scalarString(hints.tpdbId || parsedId?.uuid || ""),
      title: scalarString(item?.title),
      year: Number(item?.year) || (date ? Number(date.slice(0, 4)) : 0),
      sku: scalarString(hints.sku || fields.sku || "") || (kind === "jav" ? javCode(scalarString(hints.externalId), scalarString(item?.title)) : ""),
      site: scalarString(hints.site || fields.site || studiosField[0] || ""),
      date,
      durationSec,
      aliases: Array.isArray(hints.aliases) ? hints.aliases.map(scalarString).filter(Boolean) : [],
      performers: Array.isArray(hints.performers) && hints.performers.length > 0 ? hints.performers.map(scalarString).filter(Boolean) : performersField
    };
  }
  var JAV_CODE_PREFIX_RE = /^([A-Za-z]{2,6})[-_ ]?(\d{2,5})(?![\dA-Za-z])/;
  function javCode(externalId, title) {
    for (const raw of [externalId, title]) {
      const m = JAV_CODE_PREFIX_RE.exec(String(raw || "").trim());
      if (m) return `${m[1].toUpperCase()}-${m[2]}`;
    }
    return "";
  }
  function candidateRef(c) {
    if (c.infoHash) return "infohash:" + String(c.infoHash).toLowerCase();
    if (c.magnet) return "magnet:" + c.magnet;
    if (c.nzbUrl) return "nzb:" + c.nzbUrl;
    return String(c.title || "");
  }
  function searchIndexerCandidates(target, settings, deadline = 0, cut) {
    if (typeof ether === "undefined" || !ether.sources) return [];
    const queries = tpdbQueries(target);
    const byRef = /* @__PURE__ */ new Map();
    for (let qi = 0; qi < queries.length; qi++) {
      const query = queries[qi];
      if (deadline > 0 && qi > 0 && Date.now() > deadline) {
        if (cut) cut.short = true;
        break;
      }
      const res = ether.sources.resolve({
        kind: "indexer_search",
        query,
        category: target.kind === "hentai" ? settings.hentaiCategory : settings.indexerCategory || "adult"
      });
      const list = Array.isArray(res?.candidates) ? res.candidates : [];
      for (const c of list) {
        if (!c || !c.infoHash && !c.magnet && !c.nzbUrl && !c.title) continue;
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
    const uncachedHashes = [];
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
          infoHashes: uncachedHashes.slice(0, 100)
        });
        const checked = Array.isArray(checkRes?.candidates) ? checkRes.candidates : [];
        const cachedSet = new Set(
          checked.filter((x) => x && x.cached && x.infoHash).map((x) => String(x.infoHash).toLowerCase())
        );
        for (const c of byRef.values()) {
          if (c.infoHash && cachedSet.has(c.infoHash.toLowerCase())) {
            c.cached = true;
          }
        }
      } catch {
      }
    }
    return Array.from(byRef.values());
  }
  function normalizeResolutionTier(raw) {
    if (!Number.isFinite(raw) || raw < 240) return 0;
    if (raw >= 2e3) return 2160;
    if (raw >= 1350) return 1440;
    if (raw >= 1e3) return 1080;
    if (raw >= 680) return 720;
    if (raw >= 500) return 540;
    return 480;
  }
  function parseTitleResolution(title) {
    const s = String(title || "");
    if (/\b(?:2160p|4k|uhd)\b/i.test(s)) return 2160;
    if (/\b(?:1440p|2k)\b/i.test(s)) return 1440;
    if (/\b(?:1080p|fhd)\b/i.test(s)) return 1080;
    if (/\b720p\b/i.test(s)) return 720;
    if (/\b540p\b/i.test(s)) return 540;
    if (/\b(?:480p|360p|240p|sd)\b/i.test(s)) return 480;
    return 0;
  }
  function candidateQuality(target, cand) {
    const fromField = normalizeResolutionTier(Number(cand.resolution || 0));
    const fromTitle = parseTitleResolution(String(cand.title || ""));
    const explicitRes = Math.max(fromField, fromTitle);
    const size = Number(cand.size || 0);
    const dur = Number(target.durationSec || 0);
    const kbps = size > 0 && dur >= 180 ? size * 8 / (dur * 1e3) : 0;
    const oversized = dur >= 180 && kbps > 14e4 || dur < 180 && target.kind !== "movie" && size > 3e10 || dur < 180 && target.kind === "movie" && size > 9e10;
    if (explicitRes > 0) {
      let effectiveRes = explicitRes;
      let explicitConfirmed = true;
      if (dur >= 300 && kbps > 0) {
        if (effectiveRes >= 2160 && kbps < 5e3) {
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
        if (kbps >= 15e3 && size >= 15e8) inferred = 2160;
        else if (kbps >= 6e3 && size >= 7e8) inferred = 1080;
        else if (kbps >= 2500 && size >= 35e7) inferred = 720;
        else inferred = 480;
      } else if (target.kind === "movie") {
        if (size >= 1e10) inferred = 2160;
        else if (size >= 35e8) inferred = 1080;
        else if (size >= 15e8) inferred = 720;
        else if (size >= 5e8) inferred = 480;
      } else {
        if (size >= 45e8) inferred = 2160;
        else if (size >= 18e8) inferred = 1080;
        else if (size >= 75e7) inferred = 720;
        else if (size >= 25e7) inferred = 480;
      }
    }
    return {
      explicitRes: 0,
      effectiveRes: inferred,
      explicitConfirmed: false,
      oversized,
      kbps
    };
  }
  function formatByteSize(bytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return "";
    if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
    return `${Math.round(bytes / 1e6)} MB`;
  }
  function formatSourceLabel(cand, q, idx) {
    const base = String(cand.title || `Release ${idx + 1}`).trim();
    const tags = [];
    if (q.explicitRes === 0 && q.effectiveRes > 0) {
      tags.push(q.effectiveRes >= 2160 ? "~4K" : `~${q.effectiveRes}p`);
    }
    const sz = formatByteSize(Number(cand.size || 0));
    if (sz) tags.push(sz);
    if (cand.cached) tags.push("Cached");
    else if (cand.nzbUrl) tags.push("Usenet");
    if (tags.length === 0) return clip2(base, 160);
    const suffix = ` [${tags.join(" \xB7 ")}]`;
    return clip2(base, Math.max(40, 160 - suffix.length)) + suffix;
  }
  function scoreCandidate(target, cand) {
    const title = String(cand.title || "");
    const quality = candidateQuality(target, cand);
    const mismatch = matchTpdbRelease(target, title);
    if (mismatch) {
      return { matched: false, score: 0.05, reasons: [mismatch], quality };
    }
    let score = 0.72;
    const reasons = [];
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
    if (quality.effectiveRes >= 2160) {
      score += quality.explicitConfirmed ? 0.14 : 0.13;
      reasons.push(quality.explicitConfirmed ? "2160p UHD" : "Inferred 2160p UHD from bitrate/size");
    } else if (quality.effectiveRes >= 1440) {
      score += quality.explicitConfirmed ? 0.11 : 0.1;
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
      score: Math.max(0.05, Math.min(0.99, Math.round(score * 1e3) / 1e3)),
      reasons,
      quality
    };
  }
  function compareRankedCandidates(a, b) {
    const instantA = a.cand.cached || a.cand.nzbUrl ? 0 : 1;
    const instantB = b.cand.cached || b.cand.nzbUrl ? 0 : 1;
    if (instantA !== instantB) return instantA - instantB;
    const overA = a.eval.quality.oversized ? 1 : 0;
    const overB = b.eval.quality.oversized ? 1 : 0;
    if (overA !== overB) return overA - overB;
    if (b.eval.quality.effectiveRes !== a.eval.quality.effectiveRes) {
      return b.eval.quality.effectiveRes - a.eval.quality.effectiveRes;
    }
    const expA = a.eval.quality.explicitConfirmed ? 0 : 1;
    const expB = b.eval.quality.explicitConfirmed ? 0 : 1;
    if (expA !== expB) return expA - expB;
    const protoA = a.cand.cached ? 0 : a.cand.nzbUrl ? 1 : 2;
    const protoB = b.cand.cached ? 0 : b.cand.nzbUrl ? 1 : 2;
    if (protoA !== protoB) return protoA - protoB;
    const sizeDiff = Number(b.cand.size || 0) - Number(a.cand.size || 0);
    if (sizeDiff !== 0) return sizeDiff;
    if (b.eval.score !== a.eval.score) return b.eval.score - a.eval.score;
    return Number(b.cand.seeders || 0) - Number(a.cand.seeders || 0);
  }
  function mimeForTitle(title) {
    const lower = String(title || "").toLowerCase();
    if (lower.endsWith(".mkv") || /\bmkv\b/.test(lower)) return "video/x-matroska";
    return "video/mp4";
  }
  function handleMatch(body, settings) {
    const item = body.item && typeof body.item === "object" ? body.item : {};
    const target = targetFromItem(item);
    const supplied = Array.isArray(body.candidates) ? body.candidates : [];
    const candidates = supplied.length > 0 ? supplied : searchIndexerCandidates(target, settings);
    const matches = candidates.map((c) => {
      const res = scoreCandidate(target, c);
      return {
        cand: c,
        eval: res,
        out: {
          candidateRef: candidateRef(c),
          score: res.score,
          reasons: res.reasons
        }
      };
    }).sort((a, b) => {
      if (a.eval.matched !== b.eval.matched) return a.eval.matched ? -1 : 1;
      if (a.eval.matched && b.eval.matched) {
        const cmp = compareRankedCandidates(a, b);
        if (cmp !== 0) return cmp;
      }
      return b.eval.score - a.eval.score;
    }).map((x) => x.out);
    return jsonResponse(200, { matches });
  }
  var KV_RESOLVED = "res:";
  var RESOLVE_BUDGET_MS = 1500;
  function resolvedKey(item) {
    return KV_RESOLVED + String(item?.id || "");
  }
  function loadResolved(item) {
    try {
      const doc = JSON.parse(kvGet2(resolvedKey(item)) || "null");
      return doc && doc.exp > Date.now() ? doc.v : null;
    } catch {
      return null;
    }
  }
  function storeResolved(item, value, ttlSec) {
    kvPut2(resolvedKey(item), JSON.stringify({ exp: Date.now() + ttlSec * 1e3, v: value }));
  }
  function handleResolve(body, settings) {
    const item = body.item && typeof body.item === "object" ? body.item : {};
    const ready = loadResolved(item);
    if (ready) return jsonResponse(200, ready);
    const cut = { short: false };
    const answer = resolveAnswer(item, settings, Date.now() + RESOLVE_BUDGET_MS, cut);
    if (answer.sources.length === 0 && cut.short) {
      return jsonResponse(200, { pending: true, retryInMs: 2e3, job: "/ether/job/prepare", sources: [] });
    }
    storeResolved(item, answer, answer.sources.length > 0 ? 900 : 180);
    return jsonResponse(200, answer);
  }
  function handlePrepareJob(body, settings) {
    const item = body.item && typeof body.item === "object" ? body.item : {};
    if (!item.id) return jsonResponse(200, { ok: true, prepared: 0 });
    const answer = resolveAnswer(item, settings, 0);
    storeResolved(item, answer, answer.sources.length > 0 ? 900 : 180);
    return jsonResponse(200, { ok: true, prepared: answer.sources.length });
  }
  function resolveAnswer(item, settings, deadline, cut) {
    const target = targetFromItem(item);
    const candidates = searchIndexerCandidates(target, settings, deadline, cut);
    const ranked = candidates.map((cand) => ({ cand, eval: scoreCandidate(target, cand) })).filter((entry) => {
      if (!entry.eval.matched) return false;
      if (!entry.cand.infoHash && !entry.cand.magnet && !entry.cand.nzbUrl) return false;
      if (settings.cachedOnly && !entry.cand.cached && !entry.cand.nzbUrl) return false;
      return true;
    }).sort(compareRankedCandidates);
    const sources = ranked.slice(0, 12).map((entry, idx) => {
      const c = entry.cand;
      const candCopy = !c.resolution && entry.eval.quality.effectiveRes > 0 ? { ...c, resolution: entry.eval.quality.effectiveRes } : c;
      const release = {
        candidate: candCopy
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
        size: c.size || void 0,
        release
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
        score: e.eval.score
      }))
    };
    return { sources, ttlSec: 900, debug };
  }
  function verifyAccountConnection(apiKey) {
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
    } catch (err) {
      if (err instanceof TpdbHttpError || err instanceof AniListError) {
        return { ok: false, detail: err.message };
      }
      return { ok: false, detail: "Could not reach ThePornDB." };
    }
  }
  function handleStatusView(settings) {
    const hasKey = Boolean(getApiKey());
    const coolingMs = cooldownRemainingMs();
    const kinds = enabledKinds(settings);
    const collectionNames = kinds.map((k) => k === "jav" ? "JAV" : k === "movie" ? "Movies" : "Scenes");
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
              { kind: "widget", widget: "ether.actionButton", props: { label: "$t:test_action", action: "test" } }
            ]
          }
        ]
      },
      data: {
        state: hasKey ? "Token configured" : "Token required in Setup",
        collections: collectionNames.length > 0 ? collectionNames.join(", ") : "None enabled",
        cooldown: coolingMs > 0 ? `Cooling down (${Math.ceil(coolingMs / 1e3)}s left)` : "Ready"
      }
    });
  }
  function handleExpand(body, settings) {
    const facet = String(body.facet || "");
    const value = String(body.value || "").trim();
    const apiKey = getApiKey();
    const kinds = tpdbKinds(settings);
    if (!value || !apiKey || kinds.length === 0 || facet !== "studios" && facet !== "performers") {
      return jsonResponse(200, { items: [] });
    }
    const cur = decodeCursor(body.cursor, { k: 0, page: 1 });
    let k = Math.max(0, Math.trunc(Number(cur.k) || 0));
    let page = Math.max(1, Math.trunc(Number(cur.page) || 1));
    const out = [];
    let siteId = 0;
    if (facet === "studios") {
      siteId = siteIdFor(value, apiKey);
      if (siteId <= 0) return jsonResponse(200, { items: [] });
    }
    const want = value.toLowerCase();
    let fetches = 0;
    while (k < kinds.length && fetches < 6) {
      const kind = kinds[k];
      const query = facet === "studios" ? `site_id=${siteId}&site_operation=${encodeURIComponent("Site/Parent")}&orderBy=recently_released` : `q=${encodeURIComponent(value)}&orderBy=recently_released`;
      const doc = tpdbGet(`/${COLLECTIONS[kind]}?${query}&page=${page}&per_page=${BROWSE_PER_PAGE}`, apiKey);
      fetches++;
      const rows = Array.isArray(doc?.data) ? doc.data : [];
      for (const row of rows) {
        if (facet === "performers") {
          const cast = Array.isArray(row?.performers) ? row.performers : [];
          const credited = cast.some((p) => {
            const names = [p?.name, p?.parent?.name].map((n) => String(n || "").toLowerCase());
            return names.includes(want);
          });
          if (!credited) continue;
        }
        if (!keepRecord(kind, row, settings)) continue;
        const item = normalizeRecord(kind, row);
        if (item) out.push(item);
      }
      const lastPage = extractLastPage(doc);
      if (rows.length < BROWSE_PER_PAGE || lastPage > 0 && page >= lastPage || page >= 80) {
        k++;
        page = 1;
      } else {
        page++;
        if (out.length > 0) break;
      }
    }
    return jsonResponse(200, k < kinds.length ? { items: out, cursor: encodeCursor({ k, page }) } : { items: out });
  }
  function handle(req) {
    const body = parseBody(req);
    const settings = getSettings(req);
    try {
      if (req.path === "/ether/configure") {
        const errors = {};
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
            reason: "Add a personal API token from ThePornDB in Setup."
          });
        }
        if (coolingMs > 0) {
          return jsonResponse(200, {
            status: "attention",
            reason: `ThePornDB rate limit is cooling down (${Math.ceil(coolingMs / 1e3)}s remaining).`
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
      if (req.path === "/ether/v1/kinds/adult/live") {
        return jsonResponse(200, buildLiveTabPage(body, settings));
      }
      if (req.path === "/ether/v1/kinds/adult/live/resolve") {
        const resolved = buildLiveTabResolve(body);
        return jsonResponse(resolved.status, resolved.body);
      }
      return jsonResponse(404, { error: { code: "not_found", message: "Route not found." } });
    } catch (err) {
      if (err instanceof TpdbHttpError || err instanceof AniListError) {
        const headers = err.retryAfterSec > 0 ? { "Retry-After": String(err.retryAfterSec) } : void 0;
        return jsonResponse(
          err.status,
          { error: { code: err.status === 429 ? "rate_limited" : "upstream_error", message: err.message } },
          headers
        );
      }
      return jsonResponse(502, {
        error: { code: "plugin_error", message: `Unexpected error: ${clip2(String(err?.message || err), 300)} ${clip2(String(err?.stack || ""), 600)}` }
      });
    }
  }
  globalThis.handle = handle;
  return __toCommonJS(plugin_exports);
})();
