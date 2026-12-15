// Sports Replays — Ether content plugin (hosted JS).
// Replays of finished events: League -> Season -> Event, presented to clients as
// Series -> Season -> Episode, with the recording found through the owner's indexers.
// Live games, scores and channels are the job of Ether's own Sports plugin (org.ether.sports).
// Catalogue: sportarr.net public metadata service (TheSportsDB-shaped data), or TheSportsDB itself
// when the owner picks it and saves an API key.
// Promotions whose weekly shows share one league (WWE, AEW) are split into one root per show.
(function () {
  "use strict";

  var VERSION = "0.3.0";
  var PLUGIN_ID = "community.sports-replays";
  var KIND = "sports";
  var API = "https://sportarr.net/api/v2/json";
  var TSDB = "https://www.thesportsdb.com/api/v1/json/";
  var UA = "EtherSportsReplaysPlugin/" + VERSION + " (Ether media server content plugin)";
  var DEFAULT_LEAGUES = "WWE, UFC, AEW, Boxing, English Premier League, UEFA Champions League, Formula 1, MotoGP, NFL, NBA";
  var KNOWN_IDS = {
    "wwe": "4444", "ufc": "4443", "aew": "4563", "boxing": "4445",
    "english premier league": "4328", "uefa champions league": "4480",
    "formula 1": "4370", "motogp": "4407", "nfl": "4391", "nba": "4387",
    "mlb": "4424", "nhl": "4380"
  };
  var SHOW_NAMES = {
    "raw": "Raw", "smackdown": "SmackDown", "nxt": "NXT", "evolve": "Evolve", "lfg": "LFG",
    "main event": "Main Event", "saturday nights main event": "Saturday Night's Main Event", "lfg legends and future greats": "LFG", "dynamite": "Dynamite", "collision": "Collision", "rampage": "Rampage"
  };

  // ---------- small helpers ----------
  function nowMs() { return Date.now(); }
  function json(status, body) { return { status: status, headers: { "Content-Type": "application/json" }, body: body }; }
  function err(status, code, message) { return json(status, { error: code, message: message }); }
  function log(msg) { try { ether.log(String(msg)); } catch (e) { /* ignore */ } }
  function parseBody(req) {
    if (!req || !req.body) return {};
    if (typeof req.body === "object") return req.body;
    try { return JSON.parse(req.body) || {}; } catch (e) { return {}; }
  }
  function fold(s) {
    return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  }
  function norm(s) {
    return fold(s).toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  }
  function slug(s) { return norm(s).replace(/ /g, "-"); }
  function fnv(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }
  function pad2(n) { return (n < 10 ? "0" : "") + n; }
  function clip(s, n) { s = String(s || ""); return s.length > n ? s.slice(0, n - 1) + "…" : s; }

  // ---------- settings ----------
  // Read once per request: the API key is a secret, the rest are plain settings.
  var CUR = null;
  function readSecret(name) { try { return String(ether.secret.get(name) || ""); } catch (e) { return ""; } }
  function readSettings() {
    var raw = {};
    try { raw = ether.settings.get() || {}; } catch (e) { raw = {}; }
    var back = parseInt(raw.seasonsBack, 10);
    if (!(back >= 0)) back = 1;
    return {
      leagues: String(raw.leagues || DEFAULT_LEAGUES),
      seasonsBack: Math.min(back, 10),
      categories: String(raw.indexerCategories === undefined ? "5000,5060" : raw.indexerCategories).trim(),
      source: String(raw.source || "sportarr").toLowerCase() === "thesportsdb" ? "thesportsdb" : "sportarr",
      tsdbKey: readSecret("theSportsDbKey").trim().replace(/[^A-Za-z0-9_-]/g, ""),
      splitShows: raw.splitWeeklyShows !== false
    };
  }
  function current() { return CUR || (CUR = readSettings()); }
  // What decides which items exist. A full walk records it; /changes asks for a new walk when it differs.
  function settingsSig(s) { return fnv([s.source, s.leagues, s.seasonsBack, s.splitShows ? 1 : 0].join("|")); }

  // ---------- KV cache (chunked so large schedules fit) ----------
  function kvGet(key) { try { var v = ether.kv.get(key); return typeof v === "string" && v ? v : null; } catch (e) { return null; } }
  function kvPut(key, val) { try { ether.kv.put(key, val); return true; } catch (e) { return false; } }
  // Each catalogue source keeps its own cache: their ids and event lists differ.
  function cacheNs() { return useTsdb() ? "t:" : ""; }
  function cacheGet(key) {
    var head = kvGet("c:" + cacheNs() + key);
    if (!head) return null;
    try {
      var h = JSON.parse(head);
      if (!h || !(h.exp > nowMs())) return null;
      if (!h.chunks) return h.v;
      var out = [];
      for (var i = 0; i < h.chunks; i++) {
        var part = kvGet("c:" + cacheNs() + key + "#" + i);
        if (!part) return null;
        var arr = JSON.parse(part);
        for (var j = 0; j < arr.length; j++) out.push(arr[j]);
      }
      return out;
    } catch (e) { return null; }
  }
  function cachePut(key, value, ttlMs) {
    var exp = nowMs() + ttlMs;
    if (Array.isArray(value) && value.length > 150) {
      var n = Math.ceil(value.length / 150);
      for (var i = 0; i < n; i++) kvPut("c:" + cacheNs() + key + "#" + i, JSON.stringify(value.slice(i * 150, (i + 1) * 150)));
      kvPut("c:" + cacheNs() + key, JSON.stringify({ exp: exp, chunks: n }));
    } else {
      kvPut("c:" + cacheNs() + key, JSON.stringify({ exp: exp, v: value }));
    }
  }

  // ---------- API ----------
  // The catalogue allows about 20 requests a minute. Stay under it, and when it (or the network)
  // refuses, answer 429 with Retry-After so Ether waits and retries the same page. Never return a
  // partial catalogue: missing leagues would look deleted to the next sync.
  var PER_MINUTE = 15;
  function RateLimited(seconds, message) {
    this.name = "RateLimited";
    this.retryAfterSeconds = Math.max(2, Math.min(110, Math.ceil(seconds)));
    this.message = message;
  }
  // A request the catalogue will never accept (bad or missing API key). Unlike RateLimited this is
  // answered as a plain 4xx, so a sync stops at once with the message instead of retrying.
  function Refused(status, code, message) {
    this.name = "Refused";
    this.status = status;
    this.code = code;
    this.message = message;
  }
  function headerOf(resp, name) {
    var h = resp && resp.headers;
    if (!h || typeof h !== "object") return "";
    for (var k in h) if (String(k).toLowerCase() === name) return String(Array.isArray(h[k]) ? h[k][0] : h[k]);
    return "";
  }
  function rateGate(ns, perMinute) {
    ns = ns || "rl"; perMinute = perMinute || PER_MINUTE;
    var now = nowMs();
    var until = parseInt(kvGet(ns + ":cooldown") || "0", 10) || 0;
    if (until > now) throw new RateLimited((until - now) / 1000 + 1, "Waiting for the sports catalogue rate limit to reset");
    var win = Math.floor(now / 60000), st = { w: win, n: 0 };
    try { var p = JSON.parse(kvGet(ns + ":window") || "null"); if (p && p.w === win) st = p; } catch (e) { /* ignore */ }
    if (st.n >= perMinute) throw new RateLimited(60 - (now % 60000) / 1000 + 1, "Pacing requests to the sports catalogue");
    st.n++;
    kvPut(ns + ":window", JSON.stringify(st));
  }

  // ---------- TheSportsDB (v1, key in the path) ----------
  // The free key answers with the same row shapes but short lists: 15 events for a season and
  // five seasons, oldest first. Seasons are therefore derived from the league's current season.
  function useTsdb() { return current().source === "thesportsdb"; }
  function tsdbGet(file, query, ungated) {
    var settings = current();
    if (!settings.tsdbKey) throw new Refused(400, "missing_api_key", "TheSportsDB is selected but no API key is saved. Add the key in the plugin settings, or switch the source back to sportarr.net.");
    if (!ungated) rateGate("rlt", 25);
    var resp;
    try {
      resp = ether.http.fetch({ method: "GET", url: TSDB + encodeURIComponent(settings.tsdbKey) + "/" + file + "?" + query, headers: { "Accept": "application/json", "User-Agent": UA }, timeoutMs: 20000 });
    } catch (e) {
      var m = String(e && e.message || e);
      if (m.indexOf("__ETHER_FAULT__") >= 0 && !/timed out|network|request failed/i.test(m)) throw e;
      log("TheSportsDB fetch failed " + file + ": " + m.slice(0, 160));
      throw new RateLimited(20, "TheSportsDB could not be reached");
    }
    var status = resp ? resp.status : 0;
    if (status === 429) {
      kvPut("rlt:cooldown", String(nowMs() + 60000));
      throw new RateLimited(61, "TheSportsDB asked us to slow down");
    }
    if (status === 400 || status === 401 || status === 403) throw new Refused(401, "bad_api_key", "TheSportsDB refused the API key (HTTP " + status + "). Check the key in the plugin settings.");
    if (status === 404) return [];
    if (status < 200 || status >= 300 || !resp.body) {
      log("TheSportsDB " + file + " -> HTTP " + status);
      throw new RateLimited(20, "TheSportsDB answered HTTP " + status);
    }
    var doc;
    try { doc = typeof resp.body === "string" ? JSON.parse(resp.body) : resp.body; }
    catch (e) { log("TheSportsDB " + file + " -> unreadable answer"); throw new RateLimited(20, "TheSportsDB sent an answer that could not be read"); }
    if (!doc || typeof doc !== "object") return [];
    var keys = Object.keys(doc), rows = keys.length ? doc[keys[0]] : [];
    return Array.isArray(rows) ? rows : [];
  }
  function previousSeason(s) {
    var m = /^(\d{4})(?:-(\d{4}))?$/.exec(String(s || ""));
    if (!m) return "";
    return m[2] ? (parseInt(m[1], 10) - 1) + "-" + (parseInt(m[2], 10) - 1) : String(parseInt(m[1], 10) - 1);
  }
  function apiGet(path, ungated) {
    if (!ungated) rateGate();
    var resp;
    try {
      resp = ether.http.fetch({ method: "GET", url: API + path, headers: { "Accept": "application/json", "User-Agent": UA }, timeoutMs: 20000 });
    } catch (e) {
      var m = String(e && e.message || e);
      if (m.indexOf("__ETHER_FAULT__") >= 0 && !/timed out|network|request failed/i.test(m)) throw e;
      log("fetch failed " + path + ": " + m.slice(0, 160));
      throw new RateLimited(20, "The sports catalogue could not be reached");
    }
    var status = resp ? resp.status : 0;
    if (status === 429) {
      var reset = parseInt(headerOf(resp, "x-ratelimit-reset"), 10) || 0;
      var ra = parseInt(headerOf(resp, "retry-after"), 10) || 0;
      var wait = ra > 0 ? ra : reset > 0 ? reset - Math.floor(nowMs() / 1000) : 45;
      wait = Math.max(5, Math.min(100, wait));
      kvPut("rl:cooldown", String(nowMs() + wait * 1000));
      throw new RateLimited(wait + 1, "The sports catalogue asked us to slow down");
    }
    if (status === 404) return [];
    if (status < 200 || status >= 300 || !resp.body) {
      log("fetch " + path + " -> HTTP " + status);
      throw new RateLimited(20, "The sports catalogue answered HTTP " + status);
    }
    var doc;
    // Always an array from here on. An unreadable body is a failed request, not an empty league:
    // answering "no events" would make a whole league look deleted to the next sync.
    try { doc = typeof resp.body === "string" ? JSON.parse(resp.body) : resp.body; }
    catch (e) { log("fetch " + path + " -> unreadable answer"); throw new RateLimited(20, "The sports catalogue sent an answer that could not be read"); }
    var data = doc && typeof doc === "object" && !Array.isArray(doc) && doc.data !== undefined ? doc.data : doc;
    if (data && typeof data === "object" && !Array.isArray(data)) {
      var keys = Object.keys(data);
      data = keys.length ? data[keys[0]] : [];
    }
    if (!Array.isArray(data)) data = [];
    return data;
  }

  function slimLeague(l) {
    return {
      key: String(l.tsdbId || "").trim() || ("h" + String(l.idLeague || "").replace(/^lg-/, "")),
      hub: String(l.idLeague || ""), name: String(l.strLeague || "").trim(), alt: String(l.strLeagueAlternate || ""),
      sport: String(l.strSport || ""), format: String(l.strSportFormat || ""), country: String(l.strCountry || ""),
      desc: String(l.strDescriptionEN || ""), poster: l.strPoster || "", banner: l.strBanner || "", badge: l.strBadge || "",
      tz: String(l.strBroadcastTimezone || "")
    };
  }
  function apiId(key) { return key.charAt(0) === "h" ? "lg-" + key.slice(1) : key; }

  function lookupLeague(key) {
    var c = cacheGet("lg:" + key);
    if (c) return c.none ? null : c;
    var rows;
    if (useTsdb()) {
      if (!/^\d+$/.test(key)) return null; // sportarr-only leagues have no TheSportsDB id
      rows = tsdbGet("lookupleague.php", "id=" + encodeURIComponent(key));
      if (rows.length) { rows[0].tsdbId = rows[0].idLeague; }
    } else {
      rows = apiGet("/lookup/league/" + encodeURIComponent(apiId(key)));
    }
    if (!rows.length) { cachePut("lg:" + key, { none: true }, 36e5); return null; }
    var l = slimLeague(rows[0]);
    if (useTsdb()) l.cur = String(rows[0].strCurrentSeason || "");
    if (!l.name) { cachePut("lg:" + key, { none: true }, 36e5); return null; }
    cachePut("lg:" + key, l, 7 * 864e5);
    return l;
  }
  function searchLeague(name) {
    if (useTsdb()) return null; // the keyed v1 API has no league search by name: use ids or the built-in names
    var c = cacheGet("lgs:" + norm(name));
    if (c) return c.none ? null : c;
    var rows = apiGet("/search/league/" + encodeURIComponent(name));
    var want = norm(name), best = null;
    for (var i = 0; i < rows.length; i++) {
      var n = norm(rows[i].strLeague);
      if (n === want) { best = rows[i]; break; }
      if (!best && (n.indexOf(want) >= 0 || norm(rows[i].strLeagueAlternate).indexOf(want) >= 0)) best = rows[i];
    }
    if (!best) { cachePut("lgs:" + want, { none: true }, 864e5); return null; }
    var l = slimLeague(best);
    cachePut("lgs:" + want, l, 7 * 864e5);
    cachePut("lg:" + l.key, l, 7 * 864e5);
    return l;
  }
  function leagueSpecs(settings) {
    var parts = settings.leagues.split(/[,\n;]+/), out = [], seen = {};
    for (var i = 0; i < parts.length && out.length < 60; i++) {
      var p = parts[i].trim();
      if (!p) continue;
      // The same league written twice is listed once (as far as that can be told without a request).
      var k = /^\d+$/.test(p) ? p : /^lg-\d+$/i.test(p) ? "h" + p.slice(3) : KNOWN_IDS[norm(p)] || "n:" + norm(p);
      if (!seen[k]) { seen[k] = 1; out.push(p); }
    }
    return out;
  }
  function resolveSpec(p) {
    if (/^\d+$/.test(p)) return lookupLeague(p);
    if (/^lg-\d+$/i.test(p)) return lookupLeague("h" + p.slice(3));
    if (KNOWN_IDS[norm(p)]) return lookupLeague(KNOWN_IDS[norm(p)]);
    return searchLeague(p);
  }
  function configuredLeagues(settings) {
    var out = [], seen = {}, specs = leagueSpecs(settings);
    for (var i = 0; i < specs.length; i++) {
      var l = resolveSpec(specs[i]);
      if (l && !seen[l.key]) { seen[l.key] = 1; out.push(l); }
    }
    return out;
  }
  // The library's sport groups. The catalogue files UFC and boxing under "Fighting" and WWE and AEW
  // under "Wrestling"; the library keeps them on one "Combat" shelf.
  function sportGroup(sport) {
    var s = String(sport || "").trim();
    if (!s) return "Other";
    if (/fight|wrestl|boxing|mma|martial|combat/i.test(s)) return "Combat";
    return s;
  }

  function seasonStartYear(s) { var m = /^(\d{4})/.exec(String(s || "")); return m ? parseInt(m[1], 10) : 0; }
  function listSeasons(league) {
    var c = cacheGet("seasons:" + league.key);
    if (!c) {
      if (useTsdb()) {
        c = [];
        var cur = league.cur || "";
        for (var n = 0; cur && n <= 10; n++) { c.push(cur); cur = previousSeason(cur); }
      } else {
        var rows = apiGet("/list/seasons/" + encodeURIComponent(apiId(league.key)));
        c = rows.map(function (r) { return String(r.strSeason || ""); }).filter(function (s) { return seasonStartYear(s) > 0; });
      }
      if (c.length) cachePut("seasons:" + league.key, c, 864e5);
    }
    var thisYear = new Date(nowMs()).getUTCFullYear();
    c = c.filter(function (s) { return seasonStartYear(s) <= thisYear; });
    c.sort(function (a, b) { return seasonStartYear(b) - seasonStartYear(a) || (a < b ? 1 : -1); });
    return c;
  }

  function seasonIsOpen(season) {
    var m = /^(\d{4})(?:-(\d{4}))?/.exec(String(season || ""));
    if (!m) return false;
    return parseInt(m[2] || m[1], 10) >= new Date(nowMs()).getUTCFullYear();
  }
  function slimEvent(e) {
    var ts = Date.parse(String(e.strTimestamp || "")) || Date.parse(String(e.dateEvent || "") + "T00:00:00Z") || 0;
    return {
      id: String(e.idEvent || ""), t: String(e.strEvent || "").trim(), ts: Math.floor(ts / 1000),
      d: String(e.broadcastDate || e.dateEvent || ""), du: String(e.dateEvent || ""),
      r: parseInt(e.intRound, 10) || 0, h: String(e.strHomeTeam || ""), a: String(e.strAwayTeam || ""),
      v: String(e.strVenue || ""), c: String(e.strCity || ""), st: String(e.strStatus || ""),
      th: e.strThumb || "", po: e.strPoster || "", fa: e.strFanart || e.strBanner || "",
      de: clip(e.strDescriptionEN || "", 900), hs: e.intHomeScore, as: e.intAwayScore
    };
  }
  function seasonEvents(league, season) {
    var key = "sch:" + league.key + ":" + season;
    var c = cacheGet(key);
    if (c) return c;
    var rows;
    if (useTsdb()) {
      rows = tsdbGet("eventsseason.php", "id=" + encodeURIComponent(league.key) + "&s=" + encodeURIComponent(season));
      // Event ids are TheSportsDB's own here; sportarr numbers events differently.
      for (var t = 0; t < rows.length; t++) if (rows[t] && rows[t].idEvent) rows[t].idEvent = "ts-" + rows[t].idEvent;
    } else {
      rows = apiGet("/schedule/league/" + encodeURIComponent(apiId(league.key)) + "/" + encodeURIComponent(season));
    }
    var now = Math.floor(nowMs() / 1000);
    var seen = {}, out = [];
    for (var i = 0; i < rows.length; i++) {
      var ev = slimEvent(rows[i]);
      if (!ev.id || !ev.t || !ev.ts || seen[ev.id]) continue;
      if (ev.ts > now) continue; // upcoming events are not playable yet
      seen[ev.id] = 1;
      out.push(ev);
    }
    out.sort(function (x, y) { return x.ts - y.ts || (x.id < y.id ? -1 : 1); });
    // Only a season that can still gain events is kept for a short time.
    cachePut(key, out, seasonIsOpen(season) ? 36e5 : 7 * 864e5);
    return out;
  }

  // ---------- weekly show split ----------
  function showOf(title) {
    var m = /^(.+?)\s+#\d+/.exec(title);
    return m ? norm(m[1]) : "";
  }
  function leagueShows(league, settings) {
    if (!settings.splitShows || league.format === "TeamvsTeam") return null;
    var c = cacheGet("shows:" + league.key);
    if (c) return c.list && c.list.length ? c.list : null;
    var seasons = listSeasons(league).slice(0, 2);
    var counts = {}, total = 0, numbered = 0;
    for (var i = 0; i < seasons.length; i++) {
      var evs = seasonEvents(league, seasons[i]);
      for (var j = 0; j < evs.length; j++) {
        total++;
        var s = showOf(evs[j].t);
        if (s) { numbered++; counts[s] = (counts[s] || 0) + 1; }
      }
    }
    var list = [];
    if (total >= 20 && numbered / total >= 0.4) {
      for (var k in counts) if (counts[k] >= 5) list.push(k);
      list.sort();
    }
    cachePut("shows:" + league.key, { list: list }, 864e5);
    return list.length ? list : null;
  }
  function showLabel(s) { return SHOW_NAMES[s] || s.replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }); }
  function eventsForRoot(league, season, show, shows) {
    var evs = seasonEvents(league, season);
    if (!shows) return evs;
    return evs.filter(function (e) {
      var s = showOf(e.t);
      var own = s && shows.indexOf(s) >= 0 ? s : "events";
      return own === show;
    });
  }

  // ---------- ids ----------
  // league root: "lg-<key>" or "lg-<key>.<show>"; season: "se-<key>.<show|_>.<season>"
  function rootId(key, show) { return "lg-" + key + (show ? "." + show.replace(/ /g, "_") : ""); }
  function seasonId(key, show, season) { return "se-" + key + "." + (show ? show.replace(/ /g, "_") : "_") + "." + season; }
  function parseRoot(id) {
    var m = /^lg-([a-z0-9]+)(?:\.([a-z0-9_]+))?$/i.exec(String(id || ""));
    return m ? { key: m[1], show: m[2] ? m[2].replace(/_/g, " ") : "" } : null;
  }
  function parseSeason(id) {
    var m = /^se-([a-z0-9]+)\.([a-z0-9_]+)\.(.+)$/i.exec(String(id || ""));
    return m ? { key: m[1], show: m[2] === "_" ? "" : m[2].replace(/_/g, " "), season: m[3] } : null;
  }

  // ---------- item builders ----------
  function art(pairs) {
    var out = [];
    for (var i = 0; i < pairs.length; i++) if (pairs[i][1]) out.push({ role: pairs[i][0], url: pairs[i][1] });
    return out;
  }
  function withEtag(item) { item.etag = fnv(JSON.stringify(item)); return item; }
  function rootTitle(league, show) {
    if (!show) return league.name;
    return show === "events" ? league.name + " Events" : league.name + " " + showLabel(show);
  }
  function rootItem(league, show, seasonCount) {
    var fields = { sport: sportGroup(league.sport), leagueName: league.name };
    if (league.country) fields.country = league.country;
    return withEtag({
      id: rootId(league.key, show), level: "league", title: rootTitle(league, show), childCount: seasonCount || 0,
      summary: clip(league.desc, 4000), art: art([["poster", league.poster], ["backdrop", league.banner], ["logo", league.badge]]),
      fields: fields,
      hints: { league: league.name, key: league.key, show: show || "" }
    });
  }
  function seasonItem(league, show, season, count) {
    return withEtag({
      id: seasonId(league.key, show, season), level: "season", parentId: rootId(league.key, show),
      index: seasonStartYear(season), title: "Season " + season, year: seasonStartYear(season),
      childCount: count, leafCount: count,
      art: art([["poster", league.poster]]),
      fields: { sport: sportGroup(league.sport), leagueName: rootTitle(league, show), season: season },
      hints: { league: league.name, key: league.key, show: show || "", season: season, count: count }
    });
  }
  function eventItem(league, show, season, ev, index) {
    var fields = { sport: sportGroup(league.sport), leagueName: rootTitle(league, show), season: season, eventDate: ev.d };
    if (ev.v) fields.venue = ev.c ? ev.v + ", " + ev.c : ev.v;
    if (ev.h) fields.homeTeam = ev.h;
    if (ev.a) fields.awayTeam = ev.a;
    if (ev.r) fields.round = ev.r;
    var summary = ev.de;
    return withEtag({
      id: ev.id, level: "event", parentId: seasonId(league.key, show, season), index: index,
      title: ev.t, summary: summary, year: parseInt(ev.d.slice(0, 4), 10) || seasonStartYear(season), released: ev.ts,
      playable: true, art: art([["thumb", ev.th], ["poster", ev.po || league.poster], ["backdrop", ev.fa]]),
      fields: fields,
      hints: {
        key: league.key, league: league.name, alt: league.alt, sport: league.sport, format: league.format, show: show || "",
        season: season, title: ev.t, date: ev.d, dateUtc: ev.du, home: ev.h, away: ev.a, round: ev.r
      }
    });
  }

  function page(items, body) {
    var limit = Math.max(1, Math.min(parseInt(body.limit, 10) || 200, 200));
    var offset = Math.max(0, parseInt(body.cursor, 10) || 0);
    var slice = items.slice(offset, offset + limit);
    var next = offset + slice.length;
    return { items: slice, nextCursor: next < items.length ? String(next) : undefined, total: items.length };
  }

  // ---------- browse ----------
  function rootSeasons(league, show, shows, settings) {
    var seasons = listSeasons(league), out = [];
    for (var s = 0; s < seasons.length && out.length < settings.seasonsBack + 1; s++) {
      if (s > settings.seasonsBack + 2) break; // do not walk far back looking for a non-empty season
      var n = eventsForRoot(league, seasons[s], show, shows).length;
      if (n > 0) out.push(seasonItem(league, show, seasons[s], n));
    }
    return out;
  }
  function leagueRoots(league, settings) {
    var shows = leagueShows(league, settings), names = shows ? shows.concat(["events"]) : [""], out = [];
    for (var j = 0; j < names.length; j++) {
      var n = rootSeasons(league, names[j], shows, settings).length;
      if (n) out.push(rootItem(league, names[j], n));
    }
    return out;
  }
  // The top level is paged by league. One league costs about four catalogue requests on a cold
  // cache, so a page holds as many leagues as the request budget allows and then hands back a
  // cursor: the walk keeps moving instead of one page needing forty requests in a row.
  function browseRoots(body, settings) {
    var specs = leagueSpecs(settings);
    var limit = Math.max(1, Math.min(parseInt(body.limit, 10) || 200, 200));
    var m = /^L(\d+)(?:\.(\d+))?$/.exec(String(body.cursor || ""));
    var i = m ? parseInt(m[1], 10) : 0, off = m && m[2] ? parseInt(m[2], 10) : 0, items = [];
    for (; i < specs.length; i++, off = 0) {
      var roots;
      try { var l = resolveSpec(specs[i]); roots = l ? leagueRoots(l, settings) : []; }
      catch (e) {
        // Out of budget part-way: return what is ready. (An empty page would end the walk, so wait instead.)
        if (e && e.name === "RateLimited" && items.length) return { items: items, nextCursor: "L" + i + (off ? "." + off : "") };
        throw e;
      }
      var take = roots.slice(off, off + (limit - items.length));
      items = items.concat(take);
      if (off + take.length < roots.length) return { items: items, nextCursor: "L" + i + "." + (off + take.length) };
      if (items.length >= limit && i + 1 < specs.length) return { items: items, nextCursor: "L" + (i + 1) };
    }
    // The walk reached the end: remember which leagues it covered and under which settings.
    var keys = configuredLeagues(settings).map(function (x) { return x.key; });
    kvPut("walk", JSON.stringify({ sig: settingsSig(settings), keys: keys, at: nowMs() }));
    return { items: items };
  }
  function browse(body, settings) {
    var parentId = String(body.parentId || "");
    if (!parentId) return browseRoots(body, settings);
    var r = parseRoot(parentId);
    if (r) {
      var league = lookupLeague(r.key);
      if (!league) return { items: [] };
      return page(rootSeasons(league, r.show, leagueShows(league, settings), settings), body);
    }
    var se = parseSeason(parentId);
    if (se) {
      var lg = lookupLeague(se.key);
      if (!lg) return { items: [] };
      var evs = eventsForRoot(lg, se.season, se.show, leagueShows(lg, settings));
      var items = [];
      for (var e = 0; e < evs.length; e++) items.push(eventItem(lg, se.show, se.season, evs[e], e + 1));
      return page(items, body);
    }
    return { items: [] };
  }

  // ---------- leagues in use ----------
  // A league counts as in use for 30 days after a viewer opens it or plays one of its events.
  // Only those are refreshed in the background; the rest cost nothing until somebody opens them.
  var OPEN_MS = 30 * 864e5;
  function markOpen(key) { if (key) kvPut("open:" + key, String(nowMs())); }
  function openedAt(key) { var t = parseInt(kvGet("open:" + key) || "0", 10) || 0; return t && nowMs() - t < OPEN_MS ? t : 0; }

  // A viewer opened a league or a season (Ether calls this when its stored copy is older than
  // browse.expand.ttlHours), or opened a league in the "League" filter.
  function expand(body, settings) {
    var parentId = String(body.parentId || "");
    if (parentId) {
      var p = parseRoot(parentId) || parseSeason(parentId);
      if (p) markOpen(p.key);
      var pg = browse(body, settings);
      return json(200, { items: pg.items || [], cursor: pg.nextCursor });
    }
    if (String(body.facet || "") !== "leagueName" || !body.value) return err(404, "not_found", "Nothing to expand");
    var walk = readWalk(), want = norm(body.value), out = [];
    var limit = Math.max(1, Math.min(parseInt(body.limit, 10) || 200, 200));
    for (var i = 0; walk && i < walk.keys.length && !out.length; i++) {
      var league = lookupLeague(walk.keys[i]);
      if (!league) continue;
      var shows = leagueShows(league, settings), names = shows ? shows.concat(["events"]) : [""];
      for (var j = 0; j < names.length; j++) {
        if (norm(rootTitle(league, names[j])) !== want) continue;
        markOpen(league.key);
        var seasons = rootSeasons(league, names[j], shows, settings);
        if (!seasons.length) break;
        var newest = seasons[0].hints.season, evs = eventsForRoot(league, newest, names[j], shows);
        out.push(rootItem(league, names[j], seasons.length), seasons[0]);
        for (var e = Math.max(0, evs.length - (limit - 2)); e < evs.length; e++) out.push(eventItem(league, names[j], newest, evs[e], e + 1));
        break;
      }
    }
    return json(200, { items: out });
  }

  // ---------- changes ----------
  // The refresh feed. It looks only at leagues in use, and only at their newest season, so a
  // library nobody is watching makes no catalogue requests at all. The cursor is the time of the
  // last check ("c<seconds>"), or the last event sent when a page was cut short ("p<seconds>").
  function readWalk() {
    try { var w = JSON.parse(kvGet("walk") || "null"); return w && Array.isArray(w.keys) ? w : null; } catch (e) { return null; }
  }
  function changes(body, settings) {
    var nowS = Math.floor(nowMs() / 1000);
    var m = /^([cp])(\d+)$/.exec(String(body.cursor || body.since_token || body.sinceToken || ""));
    if (!m) return json(200, { upserts: [], deletes: [], nextCursor: "c" + nowS, complete: true });
    var walk = readWalk();
    // New leagues, another source or a different season depth change which items exist: only a walk can tell.
    if (!walk || walk.sig !== settingsSig(settings)) return err(501, "walk_needed", "The settings changed since the last full sync");
    var since = parseInt(m[2], 10), paging = m[1] === "p";
    var limit = Math.max(10, Math.min(parseInt(body.limit, 10) || 500, 500));
    var found = [];
    for (var i = 0; i < walk.keys.length; i++) {
      var opened = openedAt(walk.keys[i]);
      if (!opened) continue;
      var league = lookupLeague(walk.keys[i]);
      if (!league) continue;
      var seasons = listSeasons(league);
      if (!seasons.length) continue;
      // Two days of overlap catch events the catalogue adds late; a league opened since the last
      // check sends its whole newest season once. Unchanged items are skipped by their etag.
      var floor = paging ? since : Math.floor(opened / 1000) > since ? 0 : since - 2 * 86400;
      var shows = leagueShows(league, settings), names = shows ? shows.concat(["events"]) : [""];
      for (var s = 0; s < Math.min(2, seasons.length); s++) {
        var all = seasonEvents(league, seasons[s]);
        for (var j = 0; j < names.length; j++) {
          var evs = eventsForRoot(league, seasons[s], names[j], shows);
          for (var e = 0; e < evs.length; e++) {
            if (evs[e].ts > floor) found.push({ ev: evs[e], league: league, show: names[j], shows: shows, season: seasons[s], index: e + 1 });
          }
        }
        // The season before matters only while the newest one has not reached the last check yet.
        if (all.length && all[0].ts <= floor) break;
      }
    }
    found.sort(function (a, b) { return a.ev.ts - b.ev.ts || (a.ev.id < b.ev.id ? -1 : 1); });
    var upserts = [], sent = {}, cut = 0;
    for (var f = 0; f < found.length; f++) {
      var x = found[f];
      if (upserts.length + 3 > limit) { cut = found[f - 1].ev.ts; break; }
      var rid = rootId(x.league.key, x.show), sid = seasonId(x.league.key, x.show, x.season);
      if (!sent[sid]) {
        var ss = rootSeasons(x.league, x.show, x.shows, settings);
        if (!sent[rid]) { sent[rid] = 1; upserts.push(rootItem(x.league, x.show, ss.length)); }
        sent[sid] = 1;
        var own = null;
        for (var q = 0; q < ss.length; q++) if (ss[q].id === sid) own = ss[q];
        upserts.push(own || seasonItem(x.league, x.show, x.season, eventsForRoot(x.league, x.season, x.show, x.shows).length));
      }
      upserts.push(eventItem(x.league, x.show, x.season, x.ev, x.index));
    }
    if (cut) return json(200, { upserts: upserts, deletes: [], nextCursor: "p" + cut, complete: false });
    return json(200, { upserts: upserts, deletes: [], nextCursor: "c" + nowS, complete: true });
  }

  // ---------- release matching ----------
  var STOP = { the: 1, and: 1, of: 1, vs: 1, v: 1, at: 1, fc: 1, cf: 1, afc: 1, sc: 1, ac: 1, de: 1, la: 1, el: 1, club: 1, united: 1, city: 1, real: 1, grand: 1, prix: 1, gp: 1, night: 1 };
  function tokens(s) { var n = norm(s); return n ? n.split(" ") : []; }
  function keyTokens(s) {
    var t = tokens(s).filter(function (x) { return x.length >= 3 && !STOP[x]; });
    return t.length ? t : tokens(s).filter(function (x) { return x.length >= 2; });
  }
  function hasToken(set, tok) { return set.indexOf(" " + tok + " ") >= 0; }
  var MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
    january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
  var MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
  function releaseDates(nrm) {
    var out = [], m, re1 = /\b(19|20)(\d{2}) (\d{2}) (\d{2})\b/g, re2 = /\b(\d{2}) (\d{2}) (19|20)(\d{2})\b/g;
    while ((m = re1.exec(nrm))) out.push(m[1] + m[2] + "-" + m[3] + "-" + m[4]);
    while ((m = re2.exec(nrm))) { out.push(m[3] + m[4] + "-" + m[2] + "-" + m[1]); out.push(m[3] + m[4] + "-" + m[1] + "-" + m[2]); }
    // Month names: "Nov 22 2026", "November 22nd 2026", "22 Nov 2026", "2026 Nov 22".
    var ord = "(\\d{1,2})(?:st|nd|rd|th)?", yr = "((?:19|20)\\d{2})";
    var named = function (re, mi, di, yi) {
      var rx = new RegExp(re, "g"), k;
      while ((k = rx.exec(nrm))) {
        var day = parseInt(k[di], 10);
        if (day >= 1 && day <= 31) out.push(k[yi] + "-" + pad2(MONTHS[k[mi]]) + "-" + pad2(day));
      }
    };
    named("\\b" + MONTH_RE + " " + ord + " " + yr + "\\b", 1, 2, 3);
    named("\\b" + ord + " " + MONTH_RE + " " + yr + "\\b", 2, 1, 3);
    named("\\b" + yr + " " + MONTH_RE + " " + ord + "\\b", 2, 3, 1);
    return out;
  }
  // The words that tell the two sides of a fixture apart. Normally the stop words (United, City,
  // Real ...) are dropped; in a derby they are all that differs, so there each side keeps the words
  // the other side does not have: Manchester United v Manchester City -> "united" and "city",
  // with "manchester" required as well.
  var TINY = { the: 1, and: 1, of: 1, vs: 1, v: 1, at: 1, de: 1, la: 1, el: 1, fc: 1, cf: 1, afc: 1, sc: 1, ac: 1, club: 1 };
  function teamTokens(home, away) {
    var ht = keyTokens(home), at = keyTokens(away);
    var shared = ht.filter(function (x) { return at.indexOf(x) >= 0; });
    if (!shared.length) return { h: ht, a: at, shared: [] };
    var hAll = tokens(home).filter(function (x) { return x.length >= 2 && !TINY[x]; });
    var aAll = tokens(away).filter(function (x) { return x.length >= 2 && !TINY[x]; });
    var hu = hAll.filter(function (x) { return aAll.indexOf(x) < 0; }), au = aAll.filter(function (x) { return hAll.indexOf(x) < 0; });
    return { h: hu.length ? hu : ht, a: au.length ? au : at, shared: shared };
  }
  // Common short forms in release names, so "Man Utd" still reads as Manchester United.
  function expandTeamNames(set) {
    return set.replace(/ man (utd|united|city) /g, " manchester $1 ").replace(/ utd /g, " united ");
  }
  function dayDiff(a, b) {
    var x = Date.parse(a + "T00:00:00Z"), y = Date.parse(b + "T00:00:00Z");
    if (!x || !y) return 99;
    return Math.abs(Math.round((x - y) / 864e5));
  }
  function dateScore(nrm, target) {
    // 1 = exact day, 0.8 = one day off, 0 = no date in the name, -1 = a different date
    var ds = releaseDates(nrm);
    if (!ds.length) return 0;
    var best = 99;
    for (var i = 0; i < ds.length; i++) {
      best = Math.min(best, dayDiff(ds[i], target.date));
      if (target.dateUtc) best = Math.min(best, dayDiff(ds[i], target.dateUtc));
    }
    return best === 0 ? 1 : best === 1 ? 0.8 : -1;
  }
  function sessionOf(text) {
    var n = " " + norm(text) + " ";
    if (/ (sprint (shootout|qualifying|quali)|sprint qualifying) /.test(n)) return "sprint-qualifying";
    if (/ sprint /.test(n)) return "sprint";
    if (/ (qualifying|quali|shootout) /.test(n)) return "qualifying";
    var p = / (?:free practice|practice|fp) ?(\d|one|two|three) /.exec(n);
    if (p) return "practice-" + ({ one: "1", two: "2", three: "3" }[p[1]] || p[1]);
    if (/ (free practice|practice) /.test(n)) return "practice";
    if (/ (warm ?up) /.test(n)) return "warmup";
    if (/ (race|grand prix|gp) /.test(n)) return "race";
    return "";
  }
  function cardPart(nrm) {
    var n = " " + nrm + " ";
    if (/ early prelims? /.test(n)) return "Early Prelims";
    if (/ prelims? /.test(n)) return "Prelims";
    if (/ main card /.test(n) || / ppv /.test(n)) return "Main Card";
    if (/ weigh ins? /.test(n) || / press conference /.test(n) || / countdown /.test(n) || / embedded /.test(n)) return "Extra";
    return "";
  }
  function targetOf(item) {
    var h = item && item.hints && typeof item.hints === "object" ? item.hints : {};
    var t = {
      title: String(h.title || item.title || ""), league: String(h.league || ""), alt: String(h.alt || ""),
      sport: String(h.sport || ""), format: String(h.format || ""), show: String(h.show || ""),
      date: String(h.date || ""), dateUtc: String(h.dateUtc || ""), home: String(h.home || ""), away: String(h.away || ""),
      season: String(h.season || "")
    };
    t.year = t.date.slice(0, 4);
    var weekly = /^(.+?)\s+#(\d+)\b/.exec(t.title);
    var combat = /combat|fighting|wrestling/i.test(t.sport);
    var firstSide = t.title.split(/ vs /i)[0];
    if (t.show && t.show !== "events" && weekly) t.mode = "weekly";
    else if (t.home && t.away) t.mode = "teams";
    else if (/motorsport/i.test(t.sport) && / - /.test(t.title)) t.mode = "motor";
    else if (combat && /^(.*?\b\d{1,4})\b/.test(firstSide)) t.mode = "numbered";
    else t.mode = "generic";
    return t;
  }
  function shortLeague(t) {
    var n = norm(t.league);
    if (n === "formula 1") return ["Formula 1", "F1", "Formula1"];
    if (n === "english premier league") return ["EPL", "Premier League"];
    if (n === "uefa champions league") return ["Champions League", "UCL"];
    return [t.league];
  }
  function buildQueries(t) {
    var q = [], d = t.date.split("-"), du = t.dateUtc.split("-");
    if (t.mode === "weekly") {
      var show = showLabel(norm(t.show));
      if (d.length === 3) q.push(t.league + " " + show + " " + d[0] + " " + d[1] + " " + d[2]);
      if (du.length === 3 && t.dateUtc !== t.date) q.push(t.league + " " + show + " " + du[0] + " " + du[1] + " " + du[2]);
    } else if (t.mode === "teams") {
      q.push(t.home + " vs " + t.away);
      if (d.length === 3) q.push(t.home + " " + t.away + " " + d[0] + " " + d[1] + " " + d[2]);
      q.push(t.away + " vs " + t.home);
    } else if (t.mode === "motor") {
      var gp = t.title.split(" - ")[0], names = shortLeague(t);
      q.push(names[0] + " " + t.year + " " + gp);
      if (names[1]) q.push(names[1] + " " + t.year + " " + gp);
    } else if (t.mode === "numbered") {
      var lead = /^(.*?\b\d{1,4})\b/.exec(t.title)[1];
      q.push(lead);
      q.push(t.title);
      var after = t.title.slice(lead.length).trim();
      if (after) q.push(lead.split(" ")[0] + " " + after);
    } else {
      var has = norm(t.title).indexOf(norm(t.league)) === 0;
      q.push(has || /boxing/i.test(t.league) ? t.title : t.league + " " + t.title);
      if (!has) q.push(t.title + (t.year ? " " + t.year : ""));
    }
    var seen = {}, out = [];
    for (var i = 0; i < q.length; i++) { var s = q[i].replace(/[#:"'?!()]/g, " ").replace(/\s+/g, " ").trim(); if (s && !seen[s.toLowerCase()]) { seen[s.toLowerCase()] = 1; out.push(s); } }
    return out.slice(0, 3);
  }
  function resolutionOf(nrm) {
    var m = /\b(2160|1080|720|576|540|480)[pi]\b/.exec(nrm);
    if (m) return parseInt(m[1], 10);
    if (/\b(4k|uhd)\b/.test(nrm)) return 2160;
    return 0;
  }
  function scoreCandidate(t, cand) {
    var raw = String(cand && cand.title || "");
    var nrm = norm(raw), set = " " + nrm + " ", reasons = [];
    if (!nrm) return { score: 0, reasons: ["no title"], part: "" };
    var ds = dateScore(nrm, t), score = 0, part = "";
    var yearOk = t.year && hasToken(set, t.year);
    if (t.mode === "weekly") {
      var showTok = tokens(showLabel(norm(t.show)));
      var showHit = showTok.every(function (x) { return hasToken(set, x); });
      var promo = tokens(t.league).some(function (x) { return hasToken(set, x); }) || tokens(t.alt).some(function (x) { return x.length > 2 && hasToken(set, x); });
      if (!showHit) return { score: 0, reasons: ["show name missing"], part: "" };
      if (ds < 0) return { score: 0, reasons: ["different date"], part: "" };
      if (ds === 0) {
        var num = /#(\d+)/.exec(t.title);
        if (!(num && hasToken(set, num[1]) && yearOk)) return { score: 0, reasons: ["no date in name"], part: "" };
        score = 0.7; reasons.push("episode number and year");
      } else { score = ds === 1 ? 0.95 : 0.8; reasons.push(ds === 1 ? "date matches" : "date one day off"); }
      if (!promo) { score -= 0.15; reasons.push("promotion name missing"); }
    } else if (t.mode === "teams") {
      var tt = teamTokens(t.home, t.away), ht = tt.h, at = tt.a, tset = expandTeamNames(set);
      var hh = ht.filter(function (x) { return hasToken(tset, x); }).length, ah = at.filter(function (x) { return hasToken(tset, x); }).length;
      if (!hh || !ah) return { score: 0, reasons: ["team names missing"], part: "" };
      if (tt.shared.length && !tt.shared.every(function (x) { return hasToken(tset, x); })) return { score: 0, reasons: ["team names missing"], part: "" };
      if (ds < 0) return { score: 0, reasons: ["different date"], part: "" };
      var cover = (hh / ht.length + ah / at.length) / 2;
      if (ds > 0) { score = 0.75 + 0.2 * cover * ds; reasons.push("teams and date"); }
      else if (yearOk || hasToken(set, t.season.slice(0, 4))) {
        // A year alone cannot tell the two meetings of a season apart. The side named first has
        // to be the home side, and even then this stays the weakest match that is kept.
        var hp = tset.indexOf(" " + ht[0] + " "), ap = tset.indexOf(" " + at[0] + " ");
        if (hp >= 0 && ap >= 0 && ap < hp) return { score: 0, reasons: ["teams the other way round, no date in name"], part: "" };
        score = 0.45 + 0.2 * cover; reasons.push("teams, year only");
      }
      else return { score: 0, reasons: ["no date in name"], part: "" };
    } else if (t.mode === "motor") {
      var gpTok = keyTokens(t.title.split(" - ")[0]);
      var gpHit = gpTok.filter(function (x) { return hasToken(set, x); }).length;
      var lg = shortLeague(t).some(function (n) { return set.indexOf(" " + norm(n) + " ") >= 0; });
      if (!gpHit || !lg) return { score: 0, reasons: ["race or series name missing"], part: "" };
      if (!yearOk && ds <= 0) return { score: 0, reasons: ["year missing"], part: "" };
      var other = /\b(academy|formula ?[234e]|f[234]|moto ?[23e]|esports?|sim ?racing|w series|porsche|supercup|legends)\b/.exec(nrm);
      if (other && (" " + norm(t.league) + " ").indexOf(" " + other[1] + " ") < 0) return { score: 0, reasons: ["different series (" + other[1] + ")"], part: "" };
      var want = sessionOf(t.title.split(" - ").slice(1).join(" ")) || "race";
      var got = sessionOf(raw) || "race";
      if (want !== got && !(want === "practice" && /^practice/.test(got))) return { score: 0, reasons: ["different session (" + got + ")"], part: "" };
      score = 0.7 + 0.2 * (gpHit / gpTok.length) + (ds > 0 ? 0.05 : 0); reasons.push("race, year and session match");
      part = got;
    } else {
      var titleTok = keyTokens(t.title.replace(/#/g, " "));
      if (t.mode === "numbered") {
        var lead = tokens(/^(.*?\b\d{1,4})\b/.exec(t.title)[1]);
        var rest = keyTokens(t.title).filter(function (x) { return lead.indexOf(x) < 0; });
        var restHit = rest.filter(function (x) { return hasToken(set, x); }).length;
        if (lead.every(function (x) { return hasToken(set, x); })) {
          score = 0.8; reasons.push("event name and number");
          if (restHit) { score += 0.1; reasons.push("headliner matches"); }
        } else if (rest.length >= 2 && restHit === rest.length && hasToken(set, lead[0]) && (ds > 0 || yearOk)) {
          score = 0.72 + (ds > 0 ? 0.08 : 0); reasons.push("headliners and " + (ds > 0 ? "date" : "year") + " match");
        } else return { score: 0, reasons: ["event number missing"], part: "" };
      } else {
        var hit = titleTok.filter(function (x) { return hasToken(set, x); }).length;
        var ratio = titleTok.length ? hit / titleTok.length : 0;
        if (ratio < 0.75) return { score: 0, reasons: ["title words missing"], part: "" };
        if (ds < 0) return { score: 0, reasons: ["different date"], part: "" };
        if (ds === 0 && !yearOk) return { score: 0, reasons: ["no year or date in name"], part: "" };
        score = 0.55 + 0.3 * ratio + (ds > 0 ? 0.1 : 0); reasons.push("title words match");
      }
      if (ds < 0) return { score: 0, reasons: ["different date"], part: "" };
      part = /combat|fighting/i.test(t.sport) ? cardPart(nrm) : "";
      if (part === "Extra") return { score: 0, reasons: ["not the event itself"], part: part };
      if (part === "Prelims" || part === "Early Prelims") { score -= 0.12; reasons.push(part.toLowerCase()); }
    }
    var extra = /\b(sample|trailer|preview|highlights?|promo|talk|kickoff|kick off|countdown|pre show|post show|press conference|weigh ins?|recap|review)\b/.exec(nrm);
    if (extra && (" " + norm(t.title) + " ").indexOf(" " + extra[1] + " ") < 0) return { score: 0, reasons: ["looks like an extra (" + extra[1] + "), not the event"], part: "" };
    return { score: Math.max(0, Math.min(1, Math.round(score * 100) / 100)), reasons: reasons, part: part, res: resolutionOf(nrm) };
  }
  function candidateRef(c) {
    if (c.infoHash) return "infohash:" + String(c.infoHash).toLowerCase();
    if (c.magnet) return "magnet:" + c.magnet;
    if (c.nzbUrl) return "nzb:" + c.nzbUrl;
    return String(c.title || "");
  }
  function searchCandidates(t, settings, budgetMs) {
    var start = nowMs(), byRef = {}, order = [], queries = buildQueries(t), tried = [];
    var run = function (query, category) {
      var res;
      try { res = ether.sources.resolve(category ? { kind: "indexer_search", query: query, category: category } : { kind: "indexer_search", query: query }); }
      catch (e) { log("indexer_search failed: " + String(e && e.message || e)); return 0; }
      var list = res && Array.isArray(res.candidates) ? res.candidates : [], n = 0;
      for (var i = 0; i < list.length; i++) {
        var c = list[i];
        if (!c || !c.title || (!c.infoHash && !c.magnet && !c.nzbUrl)) continue;
        var ref = candidateRef(c);
        if (!byRef[ref]) { byRef[ref] = c; order.push(ref); n++; }
      }
      tried.push({ q: query, category: category || "", hits: list.length });
      return n;
    };
    for (var i = 0; i < queries.length; i++) {
      if (i > 0 && nowMs() - start > budgetMs) break;
      run(queries[i], settings.categories);
      if (order.length >= 25) break;
    }
    if (!order.length && settings.categories && queries.length && nowMs() - start < budgetMs) run(queries[0], "");
    return { list: order.map(function (r) { return byRef[r]; }), queries: tried };
  }
  function rank(t, cands) {
    return cands.map(function (c) { return { c: c, e: scoreCandidate(t, c) }; })
      .filter(function (x) { return x.e.score > 0; })
      .sort(function (a, b) {
        if (Math.abs(b.e.score - a.e.score) > 0.04) return b.e.score - a.e.score;
        var ra = a.e.res === 1080 ? 3 : a.e.res === 720 ? 2 : a.e.res === 2160 ? 2.5 : 1, rb = b.e.res === 1080 ? 3 : b.e.res === 720 ? 2 : b.e.res === 2160 ? 2.5 : 1;
        if (ra !== rb) return rb - ra;
        return (b.c.size || 0) - (a.c.size || 0);
      });
  }
  function resolve(body, settings) {
    var item = body.item && typeof body.item === "object" ? body.item : null;
    if (!item || !item.id) return json(200, { sources: [] });
    var t = targetOf(item);
    if (item.hints && item.hints.key) markOpen(String(item.hints.key));
    var found = searchCandidates(t, settings, 2600);
    var ranked = rank(t, found.list).filter(function (x) { return x.e.score >= 0.6; }).slice(0, 8);
    var sources = ranked.map(function (x, i) {
      var c = x.c, release = { candidate: c };
      if (c.infoHash) release.infoHash = c.infoHash;
      if (c.magnet) release.magnet = c.magnet;
      if (c.nzbUrl) release.nzbUrl = c.nzbUrl;
      if (typeof c.fileIndex === "number") release.fileIndex = c.fileIndex;
      var bits = [];
      if (x.e.res) bits.push(x.e.res + "p");
      if (x.e.part && t.mode !== "motor") bits.push(x.e.part);
      bits.push(c.infoHash || c.magnet ? "Torrent" : "Usenet");
      if (c.indexer) bits.push(c.indexer);
      return { id: "rel-" + (i + 1), label: bits.join(" · "), pattern: "release", mime: /\bmkv\b/i.test(c.title) ? "video/x-matroska" : "video/mp4", release: release };
    });
    return json(200, {
      sources: sources, ttlSec: sources.length ? 900 : 180,
      debug: { mode: t.mode, queries: found.queries, candidates: found.list.length, kept: sources.length }
    });
  }
  function match(body, settings) {
    var item = body.item && typeof body.item === "object" ? body.item : {};
    var t = targetOf(item);
    var supplied = Array.isArray(body.candidates) ? body.candidates : [];
    var cands = supplied.length ? supplied : searchCandidates(t, settings, 3000).list;
    var matches = cands.map(function (c) { var e = scoreCandidate(t, c); return { candidateRef: candidateRef(c), score: e.score, reasons: e.reasons }; })
      .sort(function (a, b) { return b.score - a.score; });
    return json(200, { matches: matches });
  }

  // ---------- search and item details ----------
  // Ether asks /search live when a viewer searches the library (browse.liveSearch) and stores
  // what comes back, parents first, so a league that is not in the settings can still be found.
  // A query that names one league, team or event is looked up exactly:
  //   https://www.thesportsdb.com/event/<id>[-name], /event.php?e=<id>  -> that event
  //   https://www.thesportsdb.com/league/<id>[-name], /league.php?l=<id> -> that league
  //   https://www.thesportsdb.com/team/<id>[-name], /team.php?t=<id>     -> that team's recent events
  //   ts-<id>, ev-<id>                                                    -> that event
  //   a bare number of 5 to 9 digits -> that event, or else the team with that TheSportsDB id
  //   tm-<id> (sportarr's team id)                                        -> that team's recent events
  //   lg-<key>[.<show>] (also sportarr's lg-000079)                       -> that league
  //   se-<key>.<show|_>.<season>                                          -> that season
  // Anything else is searched as text: matching events (both team orders for "A vs B", "A v B"
  // or "B @ A"; a release name's date narrows them), a league whose name matches, and the recent
  // events of a team whose name matches.
  function parseLookup(raw) {
    var q = String(raw || "").trim(), m;
    if (!q || q.length > 300 || /\s/.test(q)) return null;
    m = /^(?:https?:\/\/)?(?:www\.)?thesportsdb\.com\/(event|league|team)\/(\d+)(?:[-\/?#].*)?$/i.exec(q);
    if (m) return linked(m[1], m[2]);
    m = /^(?:https?:\/\/)?(?:www\.)?thesportsdb\.com\/(event|league|team)\.php\?(?:[^#]*&)?(e|l|t|id)=(\d+)(?:[&#].*)?$/i.exec(q);
    if (m) return linked(m[1], m[3]);
    m = /^ts-(\d+)$/i.exec(q);
    if (m) return { type: "event", ref: m[1] };
    m = /^ev-(\d+)$/i.exec(q);
    if (m) return { type: "event", ref: "ev-" + m[1] };
    m = /^tm-(\d+)$/i.exec(q);
    if (m) return { type: "team", ref: "tm-" + m[1] };
    if (/^\d{5,9}$/.test(q)) return { type: "event", ref: q, bare: true };
    var se = parseSeason(q);
    if (se) return { type: "season", key: se.key, show: se.show, season: se.season };
    var r = parseRoot(q);
    if (r) return { type: "league", key: /^0\d+$/.test(r.key) ? "h" + r.key : r.key, show: r.show };
    return null;
  }
  function linked(page, id) {
    page = page.toLowerCase();
    if (page === "event") return { type: "event", ref: id };
    if (page === "team") return { type: "team", ref: id };
    return { type: "league", key: id, show: "" };
  }
  // The league of a catalogue event row: TheSportsDB ids are numbers, sportarr's are "lg-000079".
  function leagueOfRow(row) {
    var id = String(row && row.idLeague || "");
    if (/^\d+$/.test(id)) return lookupLeague(id);
    if (/^lg-\d+$/i.test(id) && !useTsdb()) return lookupLeague("h" + id.slice(3));
    return null;
  }
  function lookupEventRow(ref) {
    if (useTsdb()) {
      if (!/^\d+$/.test(ref)) return null; // sportarr event ids mean nothing to TheSportsDB
      var rows = tsdbGet("lookupevent.php", "id=" + encodeURIComponent(ref));
      if (rows.length && rows[0] && rows[0].idEvent) { rows[0].idEvent = "ts-" + rows[0].idEvent; return rows[0]; }
      return null;
    }
    var hub = apiGet("/lookup/event/" + encodeURIComponent(ref));
    return hub.length ? hub[0] : null;
  }
  function searchEventRows(query) {
    var key = "evs:" + norm(query);
    var c = cacheGet(key);
    if (c) return c;
    var rows;
    if (useTsdb()) {
      rows = tsdbGet("searchevents.php", "e=" + encodeURIComponent(query));
      for (var t = 0; t < rows.length; t++) if (rows[t] && rows[t].idEvent) rows[t].idEvent = "ts-" + rows[t].idEvent;
    } else {
      rows = apiGet("/search/event/" + encodeURIComponent(query));
    }
    var now = Math.floor(nowMs() / 1000), out = [];
    for (var i = 0; i < rows.length; i++) {
      var ev = slimEvent(rows[i]);
      if (!ev.id || !ev.t || !ev.ts || ev.ts > now) continue;
      out.push({ idEvent: ev.id, idLeague: String(rows[i].idLeague || ""), strSeason: String(rows[i].strSeason || ""), ts: ev.ts });
    }
    out.sort(function (a, b) { return b.ts - a.ts; });
    out = out.slice(0, 8);
    cachePut(key, out, 36e5);
    return out;
  }
  // ---------- teams ----------
  // A team as both sources describe it: sportarr's id (tm-000006) with TheSportsDB's (133604) beside it.
  function slimTeam(r) {
    var alt = String(r.strAlternate || "").split(",").map(norm).filter(Boolean);
    return { id: String(r.idTeam || ""), tsdb: String(r.tsdbId || (useTsdb() ? r.idTeam : "") || ""), name: String(r.strTeam || ""), names: [norm(r.strTeam), norm(r.strTeamShort)].concat(alt).filter(Boolean) };
  }
  function lookupTeam(ref) {
    var c = cacheGet("tm:" + ref);
    if (c) return c.none ? null : c;
    var rows;
    if (useTsdb()) {
      if (!/^\d+$/.test(ref)) return null; // sportarr team ids mean nothing to TheSportsDB
      rows = tsdbGet("lookupteam.php", "id=" + encodeURIComponent(ref));
    } else {
      rows = apiGet("/lookup/team/" + encodeURIComponent(ref));
    }
    var t = rows.length && rows[0] && rows[0].idTeam ? slimTeam(rows[0]) : null;
    cachePut("tm:" + ref, t || { none: true }, t ? 7 * 864e5 : 864e5);
    return t;
  }
  // A team whose name (or short or alternate name) is exactly the query. Cached like league searches.
  function searchTeam(name) {
    var want = norm(name);
    var c = cacheGet("tms:" + want);
    if (c) return c.none ? null : c;
    var rows = useTsdb() ? tsdbGet("searchteams.php", "t=" + encodeURIComponent(name)) : apiGet("/search/team/" + encodeURIComponent(name));
    var t = null;
    for (var i = 0; i < rows.length && !t; i++) {
      var s = rows[i] && rows[i].idTeam ? slimTeam(rows[i]) : null;
      if (s && s.names.indexOf(want) >= 0) t = s;
    }
    cachePut("tms:" + want, t || { none: true }, t ? 7 * 864e5 : 864e5);
    return t;
  }
  // A team's finished events, newest first: sportarr's previous-events list, or TheSportsDB's last events.
  function teamEventRows(team) {
    var key = "tme:" + team.id;
    var c = cacheGet(key);
    if (c) return c;
    var rows;
    if (useTsdb()) {
      rows = tsdbGet("eventslast.php", "id=" + encodeURIComponent(team.id));
      for (var t = 0; t < rows.length; t++) if (rows[t] && rows[t].idEvent) rows[t].idEvent = "ts-" + rows[t].idEvent;
    } else {
      rows = apiGet("/schedule/previous/team/" + encodeURIComponent(team.id));
    }
    var now = Math.floor(nowMs() / 1000), out = [];
    for (var i = 0; i < rows.length; i++) {
      var ev = slimEvent(rows[i]);
      if (!ev.id || !ev.t || !ev.ts || ev.ts > now) continue;
      out.push({ idEvent: ev.id, idLeague: String(rows[i].idLeague || ""), strSeason: String(rows[i].strSeason || ""), ts: ev.ts });
    }
    out.sort(function (a, b) { return b.ts - a.ts; });
    out = out.slice(0, 8);
    cachePut(key, out, 36e5);
    return out;
  }
  // Search rows to items, parents first, while the request budget and the live-search wait allow.
  var SEARCH_BUDGET_MS = 1600;
  function rowsToItems(rows, settings, out, deadline) {
    for (var r = 0; r < rows.length; r++) {
      if (out.length && nowMs() > deadline) break;
      // Out of request budget part-way: keep what is ready.
      try { var got = eventWithParents(leagueOfRow(rows[r]), rows[r].strSeason, rows[r].idEvent, settings); for (var i = 0; i < got.length; i++) out.push(got[i]); }
      catch (e) { if (e && e.name === "RateLimited" && out.length) break; throw e; }
    }
    return out;
  }
  function teamItems(team, settings, deadline) {
    return team ? rowsToItems(teamEventRows(team), settings, [], deadline) : [];
  }

  // "A vs B", "A v B", "A versus B" and "B @ A" name a game. Events are titled "Home vs Away", and a
  // viewer may have the teams the other way round, so both orders are tried (the second only when the
  // first finds nothing).
  function gameQueries(query) {
    var m = /^(.+?)\s+(vs\.?|v\.?|versus|@)\s+(.+)$/i.exec(query);
    if (!m || /^\d+$/.test(m[1]) || /^\d+$/.test(m[3])) return [query];
    var a = m[1].trim(), b = m[3].trim();
    if (m[2] === "@") { var t = a; a = b; b = t; }
    return [a + " vs " + b, b + " vs " + a];
  }
  // A release or file name: League_2024-04-13_Home_vs_Away, UFC.300.2024.04.13.1080p.WEB. The date
  // narrows the events; the words beside it are what is searched.
  var RELEASE_JUNK = /^(?:\d{3,4}p|web|webrip|web-dl|webdl|hdtv|x26[45]|h26[45]|hevc|aac|ppv|proper|repack|internal|mkv|mp4|eng|english|\[.*)$/i;
  function parseDated(query) {
    var m = /(?:^|[\s._-])((?:19|20)\d{2})[\s._-](\d{2})[\s._-](\d{2})(?=$|[\s._-])/.exec(query);
    if (!m) return null;
    var day = Date.parse(m[1] + "-" + m[2] + "-" + m[3] + "T12:00:00Z");
    if (!day) return null;
    var before = query.slice(0, m.index), after = query.slice(m.index + m[0].length);
    var words = function (s) {
      var out = [], parts = s.replace(/[._]+/g, " ").split(/\s+/);
      for (var i = 0; i < parts.length; i++) { if (!parts[i]) continue; if (RELEASE_JUNK.test(parts[i])) break; out.push(parts[i]); }
      return out.join(" ").replace(/^[-\s]+|[-\s]+$/g, "");
    };
    var a = words(after), b = words(before);
    var text = /\s(vs\.?|v\.?|versus|@)\s/i.test(" " + a + " ") ? a : b || a;
    return text.length >= 3 ? { text: text, day: Math.floor(day / 1000) } : null;
  }

  // One finished event with its league root and season, the way the sync lists them.
  function eventWithParents(league, season, eventId, settings) {
    if (!league || !season || !eventId) return [];
    var shows = leagueShows(league, settings), all = seasonEvents(league, season), ev = null;
    for (var i = 0; i < all.length; i++) if (all[i].id === eventId) { ev = all[i]; break; }
    if (!ev) return []; // upcoming, or not in the season's list
    var show = "";
    if (shows) { var s = showOf(ev.t); show = s && shows.indexOf(s) >= 0 ? s : "events"; }
    var evs = eventsForRoot(league, season, show, shows), index = 0;
    for (var j = 0; j < evs.length; j++) if (evs[j].id === eventId) index = j + 1;
    var seasons = rootSeasons(league, show, shows, settings), own = null;
    for (var k = 0; k < seasons.length; k++) if (seasons[k].hints.season === season) own = seasons[k];
    return [
      rootItem(league, show, seasons.length + (own ? 0 : 1)),
      own || seasonItem(league, show, season, evs.length),
      eventItem(league, show, season, ev, index)
    ];
  }
  // A league's roots and listed seasons, then the newest season's events, newest first.
  function leagueWithChildren(league, onlyShow, settings, limit) {
    var shows = leagueShows(league, settings), names = shows ? shows.concat(["events"]) : [""];
    var roots = [], seasons = [], events = [];
    for (var j = 0; j < names.length; j++) {
      if (onlyShow && names[j] !== onlyShow) continue;
      var ss = rootSeasons(league, names[j], shows, settings);
      if (!ss.length) continue;
      roots.push(rootItem(league, names[j], ss.length));
      seasons = seasons.concat(ss);
      var newest = ss[0].hints.season, evs = eventsForRoot(league, newest, names[j], shows);
      for (var e = evs.length - 1; e >= 0 && events.length < limit; e--) events.push(eventItem(league, names[j], newest, evs[e], e + 1));
    }
    return roots.concat(seasons, events);
  }
  function seasonWithChildren(league, show, season, settings) {
    var shows = leagueShows(league, settings), evs = eventsForRoot(league, season, show, shows);
    if (!evs.length) return [];
    var ss = rootSeasons(league, show, shows, settings), own = null;
    for (var k = 0; k < ss.length; k++) if (ss[k].hints.season === season) own = ss[k];
    var out = [rootItem(league, show, ss.length + (own ? 0 : 1)), own || seasonItem(league, show, season, evs.length)];
    for (var e = evs.length - 1; e >= 0; e--) out.push(eventItem(league, show, season, evs[e], e + 1));
    return out;
  }
  function lookupItems(lk, settings, limit, deadline) {
    if (lk.type === "team") return teamItems(lookupTeam(lk.ref), settings, deadline || nowMs() + SEARCH_BUDGET_MS);
    if (lk.type === "event") {
      var row = lookupEventRow(lk.ref);
      return row ? eventWithParents(leagueOfRow(row), String(row.strSeason || ""), String(row.idEvent || ""), settings) : [];
    }
    var league = lookupLeague(lk.key);
    if (!league) return [];
    if (lk.type === "season") return seasonWithChildren(league, lk.show, lk.season, settings);
    return leagueWithChildren(league, lk.show, settings, limit);
  }
  function textItems(query, settings, limit, deadline) {
    var out = [];
    var add = function (items) { for (var i = 0; i < items.length; i++) out.push(items[i]); };
    var dated = parseDated(query);
    var games = gameQueries(dated ? dated.text : query);
    if (games.length === 1 && !dated) {
      // Leagues first: a league search is cached for a week (misses for a day).
      var league = useTsdb() ? (KNOWN_IDS[norm(query)] ? lookupLeague(KNOWN_IDS[norm(query)]) : null) : searchLeague(query);
      if (league) add(leagueWithChildren(league, "", settings, Math.min(limit, 20)));
      // Then a team of that exact name, with its recent finished events (searches cached the same way).
      if (!league && query.split(/\s+/).length <= 5) {
        try { add(teamItems(searchTeam(query), settings, deadline)); }
        catch (e) { if (!(e && e.name === "RateLimited" && out.length)) throw e; }
      }
    }
    var rows = [];
    for (var g = 0; g < games.length && !rows.length; g++) {
      if (g > 0 && nowMs() > deadline) break;
      rows = searchEventRows(games[g]);
      if (dated) {
        var near = rows.filter(function (x) { return Math.abs(x.ts - dated.day) <= 36 * 3600; });
        if (near.length) rows = near;
      }
    }
    return rowsToItems(rows, settings, out, deadline);
  }
  function uniqueCapped(items, limit) {
    var seen = {}, out = [];
    for (var i = 0; i < items.length && out.length < limit; i++) {
      if (!items[i] || seen[items[i].id]) continue;
      seen[items[i].id] = 1;
      out.push(items[i]);
    }
    return out;
  }
  function search(body, settings) {
    var query = String(body.query || "").trim();
    if (query.length < 3) return json(200, { items: [] });
    var limit = Math.max(3, Math.min(parseInt(body.limit, 10) || 50, 200));
    var deadline = nowMs() + SEARCH_BUDGET_MS;
    var lk = parseLookup(query), items = [];
    if (lk) {
      items = lookupItems(lk, settings, limit, deadline);
      // A bare number that is no finished event may be a team's TheSportsDB id.
      if (!items.length && lk.bare) items = lookupItems({ type: "team", ref: lk.ref }, settings, limit, deadline);
      if (items.length) {
        var key = items[0].hints && items[0].hints.key;
        if (key) markOpen(String(key));
        return json(200, { items: uniqueCapped(items, limit) });
      }
      // A link that names nothing may still carry the name: /event/1967781-ufc-300-pereira-vs-hill.
      var words = /thesportsdb\.com\/(?:event|league|team)\/\d+-([^\/?#]+)/i.exec(query);
      query = words ? words[1].replace(/[-_]+/g, " ").trim() : "";
      if (query.length < 3) return json(200, { items: [] });
    }
    return json(200, { items: uniqueCapped(textItems(query, settings, limit, deadline), limit) });
  }
  // GET details for one stored item (the conformance check asks for the first root).
  function itemDetail(rawId, settings) {
    var id = "";
    try { id = decodeURIComponent(String(rawId || "")); } catch (e) { id = ""; }
    var want = null, lk = null, se = parseSeason(id), r = parseRoot(id);
    if (se) lk = { type: "season", key: se.key, show: se.show, season: se.season };
    else if (r) lk = { type: "league", key: r.key, show: r.show };
    else if (/^(ts|ev)-\d+$/i.test(id)) lk = { type: "event", ref: /^ts-/i.test(id) ? id.slice(3) : id };
    if (lk) {
      var items = lookupItems(lk, settings, 1);
      for (var i = 0; i < items.length; i++) if (items[i].id === id) want = items[i];
      // A league root asked for without its show suffix is the first root.
      if (!want && lk.type === "league" && items.length && items[0].level === "league" && !r.show) want = items[0];
    }
    if (!want) return err(404, "not_found", "No such item: " + clip(id, 80));
    return json(200, want);
  }

  // ---------- connection test ----------
  // Tests the source that is selected, with its key. One request, outside the sync's own pacing,
  // so pressing Test during a sync reports on the connection and not on the pacing.
  function testConnection(settings) {
    var name = settings.source === "thesportsdb" ? "TheSportsDB" : "sportarr.net";
    try {
      var rows = settings.source === "thesportsdb" ? tsdbGet("lookupleague.php", "id=4328", true) : apiGet("/lookup/league/4443", true);
      if (rows.length) return json(200, { ok: true, message: "Connected to " + name + "." });
      return json(200, { ok: false, message: name + " answered, but without the league that was asked for." });
    } catch (e) {
      if (e && (e.name === "Refused" || e.name === "RateLimited")) return json(200, { ok: false, message: e.message });
      throw e;
    }
  }

  // ---------- router ----------
  function clearPrefix(prefix) {
    try { var keys = ether.kv.list(prefix) || []; for (var i = 0; i < keys.length; i++) ether.kv.delete(keys[i]); } catch (e) { /* ignore */ }
  }
  function handle(req) {
    try {
      CUR = null;
      var path = String(req && req.path || "/"), body = parseBody(req), settings = current();
      if (path === "/health" || path === "/ether/health") return json(200, { ok: true, status: "ok", plugin: PLUGIN_ID, version: VERSION, kinds: [KIND] });
      if (path === "/ether/configure") {
        // The weekly-show split depends on the settings, for either source.
        clearPrefix("c:shows:");
        clearPrefix("c:t:shows:");
        return json(200, { ok: true });
      }
      if (path === "/ether/test" || path === "/ether/action/test") return testConnection(settings);
      var base = "/ether/v1/kinds/" + KIND;
      if (path === base + "/browse") return json(200, browse(body, settings));
      if (path === base + "/changes") return changes(body, settings);
      if (path === base + "/expand") return expand(body, settings);
      if (path === base + "/resolve") return resolve(body, settings);
      if (path === base + "/match") return match(body, settings);
      if (path === base + "/search") return search(body, settings);
      if (path.indexOf(base + "/items/") === 0) return itemDetail(path.slice((base + "/items/").length), settings);
      return err(404, "not_found", "Unknown route: " + path);
    } catch (e) {
      if (e && e.name === "RateLimited") {
        return { status: 429, headers: { "Content-Type": "application/json", "Retry-After": String(e.retryAfterSeconds) },
          body: { error: "rate_limited", message: e.message, retryAfterSeconds: e.retryAfterSeconds } };
      }
      if (e && e.name === "Refused") return err(e.status, e.code, e.message);
      var msg = String(e && e.message || e);
      if (msg.indexOf("__ETHER_FAULT__") >= 0) throw e;
      log("unhandled: " + msg);
      return err(500, "plugin_error", msg.slice(0, 300));
    }
  }

  globalThis.handle = handle;
})();
