// CornHub — Ether content plugin (hosted JS). An April Fools' Day library.
// Streams the corn videos of cornhub.website (a safe-for-work parody site) straight
// from its video host, with the site's own titles, uploaders, thumbnails and stats.
//
// Ether pulls the catalogue like any content plugin (sync button, refresh every 6 hours).
// The manifest's library.when tells Ether to show the library only on April 1 (server
// local time), the way Seasonal Themes shows its collections only on their dates. The
// resolver checks the date too, so an Ether without library.when still plays it only then.
(function () {
  "use strict";

  var VERSION = "0.1.0";
  var PLUGIN_ID = "community.cornhub";
  var KIND = "cornhub";
  var SITE = "https://cornhub.website";
  var DEPOT = "https://cornhub.objectdepot.net";
  var UA = "EtherCornHubPlugin/" + VERSION + " (Ether media server content plugin)";
  var APRIL_FOOLS = { dates: [{ from: "04-01", to: "04-01", yearly: true }] };

  // Quality bits as the video host actually stores them (360p = 1 … 4K = 16), checked
  // against the files: "15" has 360p–1080p, "31" adds 4K. The site's own bundle names
  // these bits one place off, so its constants are not used.
  var QUALITIES = [ // best first
    { bit: 16, name: "2160", label: "4K" },
    { bit: 8, name: "1080", label: "1080p" },
    { bit: 4, name: "720", label: "720p" },
    { bit: 2, name: "480", label: "480p" },
    { bit: 1, name: "360", label: "360p" }
  ];
  var THUMB_LQ = 1, THUMB_HQ = 2;
  // As Resonance does: ask for the bytes untouched (no compression) and say where we came from.
  var STREAM_HEADERS = { "User-Agent": UA, "Accept": "video/mp4, video/*, */*", "Accept-Encoding": "identity", "Referer": SITE + "/", "Origin": SITE };

  // ---------- small helpers ----------
  function json(status, body) { return { status: status, headers: { "Content-Type": "application/json" }, body: body }; }
  function err(status, code, message) { return json(status, { error: code, message: message }); }
  function log(level, msg) { try { ether.log(level, String(msg)); } catch (e) { /* ignore */ } }
  function parseBody(req) {
    if (!req || !req.body) return {};
    if (typeof req.body === "object") return req.body;
    try { return JSON.parse(req.body) || {}; } catch (e) { return {}; }
  }
  function fnv(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0; }
    return ("0000000" + h.toString(16)).slice(-8);
  }

  function readSettings() {
    var raw = {};
    try { raw = ether.settings.get() || {}; } catch (e) { raw = {}; }
    var q = String(raw.quality || "1080");
    var ok = false;
    for (var i = 0; i < QUALITIES.length; i++) if (QUALITIES[i].name === q) ok = true;
    return { quality: ok ? q : "1080" };
  }

  // Is it April Fools' Day? Ether's calendar answers in server local time; an Ether
  // without it gets the runtime's local date, which is the server's.
  function isOn() {
    if (typeof ether !== "undefined" && ether.calendar && typeof ether.calendar.active === "function") {
      try { return Boolean(ether.calendar.active(APRIL_FOOLS)); } catch (e) { /* fall through */ }
    }
    var d = new Date();
    return d.getMonth() === 3 && d.getDate() === 1;
  }

  // ---------- the site ----------
  function getPage(path) {
    var resp;
    try {
      resp = ether.http.fetch({ method: "GET", url: SITE + path, headers: { "Accept": "text/html", "User-Agent": UA }, timeoutMs: 20000 });
    } catch (e) {
      var m = String(e && e.message || e);
      if (m.indexOf("__ETHER_FAULT__") >= 0 && !/timed out|network|request failed/i.test(m)) throw e;
      throw new Error("cornhub.website could not be reached");
    }
    if (!resp || resp.status === 404) return null;
    if (resp.status < 200 || resp.status >= 300) throw new Error("cornhub.website answered " + resp.status + " for " + path);
    var html = typeof resp.body === "string" ? resp.body : String(resp.body || "");
    var m2 = /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
    if (!m2) throw new Error("cornhub.website page " + path + " has no page data");
    var doc = JSON.parse(m2[1]);
    return doc && doc.props && doc.props.pageProps || null;
  }

  // Every uploader ("model") and their videos, plus the home page lists for anything missed.
  function fetchCatalog() {
    var byId = {}, order = [];
    function add(v, uploader) {
      if (!v || !v.link_id || !/^[A-Za-z0-9_-]{1,64}$/.test(v.link_id)) return;
      if (!v.uploader && uploader) v.uploader = uploader;
      if (!byId[v.link_id]) order.push(v.link_id);
      byId[v.link_id] = v;
    }
    var list = getPage("/model");
    var models = list && list.models || [];
    for (var i = 0; i < models.length; i++) {
      var name = models[i] && models[i].username;
      if (!name) continue;
      var pp = getPage("/model/" + encodeURIComponent(name));
      var model = pp && pp.model;
      if (!model) continue;
      var vids = model.videos || [];
      var up = {};
      for (var k in model) if (k !== "videos") up[k] = model[k];
      for (var j = 0; j < vids.length; j++) add(vids[j], up);
    }
    var home = getPage("/");
    var data = home && home.data || {};
    var lists = [data.hot || [], data.new_videos || []];
    for (var l = 0; l < lists.length; l++) for (var n = 0; n < lists[l].length; n++) add(lists[l][n]);
    var out = [];
    for (var o = 0; o < order.length; o++) out.push(byId[order[o]]);
    return out;
  }

  function thumbUrl(v) {
    if ((v.thumbnails & THUMB_HQ) !== 0) return DEPOT + "/thumbnail/" + v.link_id + "/hq.jpg";
    if ((v.thumbnails & THUMB_LQ) !== 0) return DEPOT + "/thumbnail/" + v.link_id + "/lq.jpg";
    return "";
  }
  function bestLabel(q) {
    for (var i = 0; i < QUALITIES.length; i++) if ((q & QUALITIES[i].bit) !== 0) return QUALITIES[i].label;
    return "";
  }
  function plural(n, one) { return n + " " + one + (n === 1 ? "" : "s"); }

  function videoItem(v) {
    var up = v.uploader || {};
    var who = up.display_name || up.username || "";
    var likes = v.likes | 0, dislikes = v.dislikes | 0, views = v.views | 0, comments = v.comment_count | 0;
    var secs = Math.max(0, Math.round((v.length | 0) / 1000));
    var fields = { views: views, likes: likes, dislikes: dislikes, comments: comments };
    if (who) fields.model = [who];
    if (secs) fields.duration = secs;
    var best = bestLabel(v.qualities | 0);
    if (best) fields.quality = best;
    var bits = [];
    if (who) bits.push("Uploaded by " + who + ".");
    bits.push(plural(views, "view") + ", " + plural(likes, "like") + ", " + plural(dislikes, "dislike") + " and " + plural(comments, "comment") + " on CornHub.");
    var thumb = thumbUrl(v), art = [];
    if (thumb) { art.push({ role: "thumb", url: thumb }); art.push({ role: "backdrop", url: thumb }); art.push({ role: "poster", url: thumb }); }
    var item = {
      id: v.link_id, level: "video", title: String(v.title || v.link_id).slice(0, 500),
      summary: bits.join(" "), playable: true, art: art, fields: fields,
      hints: { link: v.link_id, q: v.qualities | 0, ms: v.length | 0 }
    };
    if (v.created_at) {
      item.released = String(v.created_at);
      item.year = parseInt(String(v.created_at).slice(0, 4), 10) || undefined;
    }
    if (likes + dislikes > 0) item.rating = Math.round(likes / (likes + dislikes) * 100) / 10;
    item.etag = fnv(JSON.stringify(item));
    return item;
  }

  // ---------- catalogue (Ether pulls it, like Music and the adult plugin) ----------
  var OFF_REASON = "CornHub only plays on April Fools' Day (April 1).";

  function catalogItems() {
    var vids = fetchCatalog(), items = [];
    for (var i = 0; i < vids.length; i++) items.push(videoItem(vids[i]));
    return items;
  }

  function browse(body, settings) {
    if (body.parentId) return { items: [] };
    var items = catalogItems();
    var limit = Math.max(1, Math.min(parseInt(body.limit, 10) || 200, 200));
    var offset = Math.max(0, parseInt(body.cursor, 10) || 0);
    var slice = items.slice(offset, offset + limit), next = offset + slice.length;
    return { items: slice, nextCursor: next < items.length ? String(next) : undefined, total: items.length };
  }

  // ---------- playback ----------
  function resolve(body) {
    var settings = readSettings();
    // Like Resonance: an empty answer means "not available right now", not a failure.
    if (!isOn()) return json(200, { sources: [], reason: OFF_REASON });
    var item = body && body.item || {}, hints = item.hints || {};
    var link = String(hints.link || item.id || "");
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(link)) return err(404, "not_found", "Unknown video");
    var flags = hints.q | 0 || 1;
    var ms = hints.ms | 0;
    // Preferred quality first, then lower ones, then higher ones as a last resort.
    var pref = 0;
    for (var p = 0; p < QUALITIES.length; p++) if (QUALITIES[p].name === settings.quality) pref = p;
    var orderIdx = [];
    for (var a = pref; a < QUALITIES.length; a++) orderIdx.push(a);
    for (var c = pref - 1; c >= 0; c--) orderIdx.push(c);
    var exclude = (body.client && body.client.exclude) || [];
    var sources = [];
    for (var k = 0; k < orderIdx.length; k++) {
      var q = QUALITIES[orderIdx[k]];
      if ((flags & q.bit) === 0) continue;
      var id = "corn-" + q.name;
      if (exclude.indexOf(id) >= 0) continue;
      // The video host does not answer byte ranges; Ether downloads it whole instead.
      var src = { id: id, label: "CornHub " + q.label, pattern: "range", mime: "video/mp4", url: DEPOT + "/video/" + link + "/" + q.name + ".mp4", headers: STREAM_HEADERS };
      if (ms > 0) src.durationSec = Math.round(ms / 1000);
      sources.push(src);
    }
    return json(200, { sources: sources });
  }

  function itemById(id, settings) {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return err(404, "not_found", "Unknown video");
    var pp = getPage("/video/" + id);
    if (!pp || !pp.video) return err(404, "not_found", "Unknown video");
    return json(200, videoItem(pp.video));
  }

  function testConnection() {
    var vids = fetchCatalog();
    if (!vids.length) return json(200, { ok: false, message: "cornhub.website answered, but listed no videos." });
    var on = isOn();
    return json(200, { ok: true, message: "Found " + vids.length + " corn videos. " + (on ? "They play right now." : "They play on April 1.") });
  }

  // ---------- router ----------
  function handle(req) {
    try {
      var path = String(req && req.path || "/"), body = parseBody(req);
      if (path === "/health" || path === "/ether/health") return json(200, { ok: true, status: "ok", plugin: PLUGIN_ID, version: VERSION, kinds: [KIND] });
      if (path === "/ether/configure") return json(200, { ok: true });
      if (path === "/ether/test" || path === "/ether/action/test") return testConnection();
      var base = "/ether/v1/kinds/" + KIND;
      var settings = readSettings();
      if (path === base + "/browse") return json(200, browse(body, settings));
      if (path === base + "/resolve") return resolve(body);
      if (path.indexOf(base + "/items/") === 0) return itemById(decodeURIComponent(path.slice((base + "/items/").length)), settings);
      if (path === base + "/changes") return err(501, "not_implemented", "Ether re-walks the catalogue");
      return err(404, "not_found", "Unknown route: " + path);
    } catch (e) {
      var m = String(e && e.message || e);
      if (m.indexOf("__ETHER_FAULT__") >= 0) throw e;
      log("error", "unhandled: " + m);
      return err(502, "upstream_unavailable", m.slice(0, 300));
    }
  }

  globalThis.handle = handle;
})();
