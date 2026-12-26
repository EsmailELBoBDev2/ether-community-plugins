// Live search finds one exact item from a pasted link, UUID or item id.
// Run: deno test -A tests/theporndb/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bundle = readFileSync(new URL("../../theporndb/dist/plugin.js", import.meta.url), "utf8");

const UUID = "0b9d7c1e-6f0a-4c39-9a51-2f3c4d5e6a7b";

// host loads the shipped bundle against a fake ThePornDB and AniList.
// records maps "/scenes/<id>" style paths to records; anything else is 404.
function host(records = {}, settings = {}, lists = null) {
  const urls = [];
  const kv = new Map();
  globalThis.ether = {
    kv: { get: (k) => kv.get(k) ?? null, put: (k, v) => kv.set(k, v), delete: (k) => kv.delete(k) },
    settings: {
      get: () => ({ includeScenes: true, includeMovies: true, includeJav: true, includeHentai: true, includeAllStudiosRecent: true, ...settings }),
    },
    secret: { get: () => "token" },
    http: {
      fetch: (req) => {
        if (req.url.startsWith("https://graphql.anilist.co")) {
          urls.push("anilist " + req.body);
          const { variables } = JSON.parse(req.body);
          if (variables.id === 101 || (req.body.includes("idMal") && variables.id === 5)) {
            const media = { id: 101, isAdult: true, title: { romaji: "Some Show" }, episodes: 2, startDate: { year: 2020 }, tags: [{ name: "Primarily Adult Cast", rank: 80 }] };
            return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: media } }) };
          }
          return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: null, Page: { media: [] } } }) };
        }
        const u = new URL(req.url);
        urls.push(u.pathname + u.search);
        if (lists) {
          const rows = lists(u);
          if (rows) return { status: 200, headers: {}, body: JSON.stringify({ data: rows, meta: { last_page: 1 } }) };
        }
        const rec = records[u.pathname + u.search] || records[u.pathname];
        if (rec) return { status: 200, headers: {}, body: JSON.stringify({ data: rec }) };
        if (u.searchParams.has("q")) return { status: 200, headers: {}, body: JSON.stringify({ data: [], meta: { last_page: 1 } }) };
        return { status: 404, headers: {}, body: "{}" };
      },
    },
  };
  (0, eval)(bundle);
  return {
    urls,
    search(query, cursor) {
      const res = globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/search", body: JSON.stringify({ query, limit: 25, cursor }) });
      return { status: res.status, ...(typeof res.body === "string" ? JSON.parse(res.body) : res.body) };
    },
  };
}

test("parseSearchLookup recognises links, UUIDs and item ids", () => {
  host();
  const parse = globalThis.__plugin.parseSearchLookup;
  const tpdb = (kind, id, slug) => ({ source: "tpdb", kind, id, slug });
  assert.deepEqual(parse(`https://theporndb.net/scenes/${UUID}`), tpdb("scene", UUID, false));
  assert.deepEqual(parse("https://www.theporndb.net/scenes/brazzers-some-title-2024-01-02?tab=info"), tpdb("scene", "brazzers-some-title-2024-01-02", true));
  assert.deepEqual(parse("theporndb.net/movies/a-movie/"), tpdb("movie", "a-movie", true));
  assert.deepEqual(parse("http://theporndb.net/jav/abc-123#x"), tpdb("jav", "abc-123", true));
  assert.deepEqual(parse("https://api.theporndb.net/scenes/12345"), tpdb("scene", "12345", false));
  assert.deepEqual(parse(`  ${UUID.toUpperCase()} `), tpdb("scene", UUID.toUpperCase(), false));
  assert.deepEqual(parse(`movie_${UUID}`), tpdb("movie", UUID, false));
  assert.deepEqual(parse(`jav_${UUID}`), tpdb("jav", UUID, false));
  assert.deepEqual(parse("scene_42"), tpdb("scene", "42", false));
  assert.deepEqual(parse("https://anilist.co/anime/101/Some-Show/"), { source: "anilist", mediaId: 101, episode: 0 });
  assert.deepEqual(parse("hentai_101-2"), { source: "anilist", mediaId: 101, episode: 2 });
  assert.deepEqual(parse("hentai_101"), { source: "anilist", mediaId: 101, episode: 0 });
  for (const q of ["anal", "big tits", "1234", "2024", "Mia.Malkova", "https://theporndb.net/scenes/", "https://theporndb.net/scenes/x/extra", "photo_123", "mp4", "x264"]) {
    assert.equal(parse(q), null, q);
  }
});

test("parseSearchLookup recognises performers, sites, directors, hashes, codes, release names and links", () => {
  host();
  const parse = globalThis.__plugin.parseSearchLookup;
  const performer = (id, bare = false) => ({ source: "performer", id, bare });
  assert.deepEqual(parse("367470"), performer("367470", true));
  assert.deepEqual(parse("performer_367470"), performer("367470"));
  assert.deepEqual(parse("https://theporndb.net/performers/367470"), performer("367470"));
  assert.deepEqual(parse("theporndb.net/performers/some-name/scenes?page=2"), performer("some-name"));
  assert.deepEqual(parse(`https://api.theporndb.net/performers/${UUID}`), performer(UUID));
  assert.deepEqual(parse("https://theporndb.net/performer-sites/abc"), { source: "performerSite", id: "abc" });
  assert.deepEqual(parse("https://theporndb.net/sites/brazzers"), { source: "site", id: "brazzers" });
  assert.deepEqual(parse("theporndb.net/networks/12"), { source: "site", id: "12" });
  assert.deepEqual(parse("site_12"), { source: "site", id: "12" });
  assert.deepEqual(parse("https://theporndb.net/directors/some-director"), { source: "director", id: "some-director" });
  assert.deepEqual(parse("director_7"), { source: "director", id: "7" });
  assert.deepEqual(parse("8F3A1B2C4D5E6F70"), { source: "hash", hash: "8f3a1b2c4d5e6f70" });
  assert.deepEqual(parse("abp-123"), { source: "sku", code: "ABP-123" });
  assert.deepEqual(parse("SSIS001"), { source: "sku", code: "SSIS-001" });
  assert.deepEqual(parse("Bang.Bros.2023-01-01.Brooke.Bailey.XXX"), { source: "parse", text: "Bang.Bros.2023-01-01.Brooke.Bailey.XXX" });
  assert.deepEqual(parse("Brazzers 23.01.02 Some Name"), { source: "parse", text: "Brazzers 23.01.02 Some Name" });
  assert.deepEqual(parse("https://www.brazzers.com/video/123/some-title"), { source: "url", url: "https://www.brazzers.com/video/123/some-title" });
  assert.deepEqual(parse("https://myanimelist.net/anime/5/x"), { source: "mal", malId: 5 });
});

test("a scene link returns that scene alone, fetched the way detail is", () => {
  const h = host({ [`/scenes/${UUID}`]: { id: UUID, title: "Exact Scene", date: "2024-01-02" } });
  const out = h.search(`https://theporndb.net/scenes/${UUID}?ref=1`);
  assert.equal(out.status, 200);
  assert.deepEqual(out.items.map((x) => x.id), [`scene_${UUID}`]);
  assert.deepEqual(h.urls, [`/scenes/${UUID}`]);
});

test("a slug link resolves to the record's own id", () => {
  const h = host({ "/movies/a-movie": { id: UUID, title: "A Movie" } });
  const out = h.search("theporndb.net/movies/a-movie");
  assert.deepEqual(out.items.map((x) => x.id), [`movie_${UUID}`]);
});

test("an unknown slug falls back to a text search on its words", () => {
  const h = host();
  const out = h.search("https://theporndb.net/scenes/some-unknown-title");
  assert.equal(out.status, 200);
  assert.deepEqual(out.items, []);
  assert.equal(h.urls[0], "/scenes/some-unknown-title");
  assert.ok(h.urls.some((u) => u.startsWith("/scenes?q=some%20unknown%20title")), h.urls.join("\n"));
});

test("an id for a collection that is turned off is not fetched", () => {
  const h = host({ [`/movies/${UUID}`]: { id: UUID, title: "A Movie" } }, { includeMovies: false });
  const out = h.search(`movie_${UUID}`);
  assert.ok(!h.urls.includes(`/movies/${UUID}`), h.urls.join("\n"));
  assert.deepEqual(out.items, []);
});

test("an AniList link returns the show's episodes", () => {
  const h = host();
  const out = h.search("https://anilist.co/anime/101");
  assert.deepEqual(out.items.map((x) => x.id), ["hentai_101-1", "hentai_101-2"]);
  const one = h.search("hentai_101-2");
  assert.deepEqual(one.items.map((x) => x.id), ["hentai_101-2"]);
});

test("plain words still run the text search", () => {
  const h = host();
  h.search("some title");
  assert.ok(h.urls.some((u) => u.startsWith("/scenes?q=some%20title")), h.urls.join("\n"));
});

const PERF_UUID = "11111111-2222-4333-8444-555555555555";
const performerRec = { id: PERF_UUID, _id: 367470, name: "Jane Doe", slug: "jane-doe", aliases: ["Janey"] };
const credit = { id: "99999999-2222-4333-8444-555555555555", name: "Jane D", parent: { id: PERF_UUID, _id: 367470, name: "Jane Doe" } };
const row = (id, date, extra = {}) => ({ id, title: "T " + id, date, performers: [credit], ...extra });

test("a bare performer id lists that performer's titles, newest first, from every collection", () => {
  const h = host({ "/performers/367470": performerRec }, {}, (u) => {
    if (u.searchParams.get("performer_id") !== "367470") return null;
    if (u.pathname === "/scenes") return [row("s-old", "2020-01-01"), row("s-new", "2024-05-01"), row("s-other", "2025-01-01", { performers: [{ name: "Someone Else" }] })];
    if (u.pathname === "/movies") return [row("m-mid", "2022-01-01")];
    return [];
  });
  const out = h.search("367470");
  assert.equal(out.status, 200);
  assert.deepEqual(out.items.map((x) => x.id), ["scene_s-new", "movie_m-mid", "scene_s-old"]);
  assert.equal(h.urls[0], "/performers/367470");
  assert.ok(h.urls.some((u) => u.startsWith("/scenes?performer_id=367470&orderBy=recently_released")), h.urls.join("\n"));
  assert.ok(h.urls.length <= 4, h.urls.join("\n"));
});

test("a performer link by slug resolves and falls back to a name search when the filter credits nobody", () => {
  const h = host({ "/performers/jane-doe": performerRec }, { includeMovies: false, includeJav: false }, (u) => {
    if (u.searchParams.has("performer_id")) return [];
    if (u.searchParams.get("q") === "jane doe") return [row("s1", "2024-01-01"), { id: "s2", title: "Other", date: "2024-01-01", performers: [{ name: "Nobody" }] }];
    return null;
  });
  const out = h.search("https://theporndb.net/performers/jane-doe");
  assert.deepEqual(out.items.map((x) => x.id), ["scene_s1"]);
});

test("a bare number that is no performer runs the text search", () => {
  const h = host();
  const out = h.search("367470");
  assert.deepEqual(out.items, []);
  assert.equal(h.urls[0], "/performers/367470");
  assert.ok(h.urls.some((u) => u.startsWith("/scenes?q=367470")), h.urls.join("\n"));
});

test("an unknown performer id or link does not run a text search on the id", () => {
  const h = host();
  assert.deepEqual(h.search("performer_42").items, []);
  assert.deepEqual(h.urls, ["/performers/42"]);
});

test("a performer-site link lists the parent performer's titles", () => {
  const h = host({ "/performer-sites/abc": { id: "x", name: "Jane D", parent: performerRec } }, { includeMovies: false, includeJav: false }, (u) =>
    u.searchParams.get("performer_id") === "367470" ? [row("s1", "2024-01-01")] : null);
  assert.deepEqual(h.search("https://theporndb.net/performer-sites/abc").items.map((x) => x.id), ["scene_s1"]);
});

test("a site link lists the site's newest titles through the site filter", () => {
  const site = { id: 12, uuid: UUID, name: "Some Site" };
  const h = host({ "/sites/some-site": site }, { includeMovies: false, includeJav: false }, (u) => {
    if (u.searchParams.get("site_id") !== "12") return null;
    assert.equal(u.searchParams.get("site_operation"), "Site/Parent/Network");
    return [{ id: "aa", title: "A", date: "2023-01-01", site: { id: 12, name: "Some Site" } }, { id: "bb", title: "B", date: "2024-01-01", site: { id: 99, name: "Elsewhere" } }];
  });
  assert.deepEqual(h.search("https://theporndb.net/sites/some-site").items.map((x) => x.id), ["scene_aa"]);
});

test("a director id filters by director and a director slug is looked up by name", () => {
  const rows = [{ id: "d1", title: "D", date: "2024-01-01", directors: [{ id: 7, name: "Dee Rector" }] }];
  const h = host({}, { includeMovies: false, includeJav: false }, (u) => {
    if (u.pathname === "/directors") return [{ id: 7, uuid: UUID, name: "Dee Rector", slug: "dee-rector" }];
    if (u.searchParams.get("director_id") === "7") return rows;
    return null;
  });
  assert.deepEqual(h.search("director_7").items.map((x) => x.id), ["scene_d1"]);
  assert.deepEqual(h.search("https://theporndb.net/directors/dee-rector").items.map((x) => x.id), ["scene_d1"]);
  assert.ok(h.urls.includes("/directors?q=dee%20rector&per_page=10"), h.urls.join("\n"));
});

test("a scene hash, a JAV code, a release name and a studio link each find their title", () => {
  const h = host({ "/scenes/hash/8f3a1b2c4d5e6f70": { id: "h1", title: "Hashed" } }, {}, (u) => {
    if (u.pathname === "/jav" && u.searchParams.get("sku") === "ABP-123") return [{ id: "j1", title: "Jav" }];
    if (u.pathname === "/scenes" && u.searchParams.has("parse")) return [{ id: "p1", title: "Parsed" }];
    if (u.pathname === "/scenes" && u.searchParams.get("url") === "https://www.brazzers.com/video/123/some-title") return [{ id: "u1", title: "Linked" }];
    return null;
  });
  assert.deepEqual(h.search("8f3a1b2c4d5e6f70").items.map((x) => x.id), ["scene_h1"]);
  assert.deepEqual(h.search("ABP123").items.map((x) => x.id), ["jav_j1"]);
  assert.deepEqual(h.search("Bang.Bros.2023-01-01.Brooke.Bailey.XXX").items.map((x) => x.id), ["scene_p1"]);
  assert.deepEqual(h.search("https://www.brazzers.com/video/123/some-title").items.map((x) => x.id), ["scene_u1"]);
});

test("an unknown studio link searches the words of its last path part", () => {
  const h = host();
  h.search("https://www.example.com/video/123/some-title-here");
  assert.ok(h.urls.some((u) => u.startsWith("/scenes?q=some%20title%20here")), h.urls.join("\n"));
});

test("a studio's home page link searches the studio's name", () => {
  const h = host();
  h.search("https://www.brazzers.com/");
  assert.ok(h.urls.some((u) => u.startsWith("/scenes?q=brazzers&")), h.urls.join("\n"));
});

test("a performer's titles stop at the search limit", () => {
  const many = Array.from({ length: 25 }, (_, i) => row("s" + i, `2024-01-${String(i + 1).padStart(2, "0")}`));
  const h = host({ "/performers/367470": performerRec }, {}, (u) => (u.searchParams.get("performer_id") === "367470" ? many : null));
  const res = globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/search", body: JSON.stringify({ query: "367470", limit: 10 }) });
  const items = (typeof res.body === "string" ? JSON.parse(res.body) : res.body).items;
  assert.equal(items.length, 10);
  assert.equal(items[0].id, "scene_s24");
});

test("a MyAnimeList link finds the show through AniList", () => {
  const h = host();
  assert.deepEqual(h.search("https://myanimelist.net/anime/5").items.map((x) => x.id), ["hentai_101-1", "hentai_101-2"]);
});

test("a plain name that is exactly a performer adds their newest titles ahead of the text matches", () => {
  const h = host({}, { includeMovies: false, includeJav: false, includeHentai: false }, (u) => {
    if (u.pathname === "/performers") return [{ id: PERF_UUID, _id: 367470, name: "Jane Doe" }];
    if (u.pathname === "/sites") return [];
    if (u.searchParams.get("performer_id") === "367470") return [row("p1", "2024-01-01")];
    if (u.searchParams.get("q") === "jane doe") return [{ id: "t1", title: "Text" }, row("p1", "2024-01-01")];
    return null;
  });
  const out = h.search("jane doe");
  assert.deepEqual(out.items.map((x) => x.id), ["scene_p1", "scene_t1"]);
  const before = h.urls.length;
  h.search("jane doe");
  assert.ok(!h.urls.slice(before).some((u) => u.startsWith("/performers")), "the name lookup is cached");
});

test("a plain name that is exactly a site adds the site's newest titles", () => {
  const h = host({}, { includeMovies: false, includeJav: false, includeHentai: false }, (u) => {
    if (u.pathname === "/performers") return [];
    if (u.pathname === "/sites") return [{ id: 12, name: "Some Site" }];
    if (u.searchParams.get("site_id") === "12") return [{ id: "s1", title: "S", site: { id: 12, name: "Some Site" } }];
    return null;
  });
  assert.deepEqual(h.search("some site").items.map((x) => x.id), ["scene_s1"]);
});

test("a JAV row with no sku still searches by its product code", () => {
  host();
  const { javCode, targetFromItem, tpdbQueries } = globalThis.__plugin;
  assert.equal(javCode("achj-106", ""), "ACHJ-106");
  assert.equal(javCode("", "ACHJ-106: Ultra-Aggressive Slut"), "ACHJ-106");
  assert.equal(javCode("not a code", "Some Title"), "");
  const item = {
    id: "jav_76c392a6-9e7e-45d8-a745-ae1bffeecffb",
    title: "ACHJ-106: Ultra-Aggressive Slut X Completely Subjective",
    hints: { kind: "jav", sku: "", externalId: "achj-106", site: "MADONNA", date: "2026-12-18", performers: ["Iyo Shinohara"] },
    fields: { content_type: "jav" },
  };
  const target = targetFromItem(item);
  assert.equal(target.sku, "ACHJ-106");
  assert.equal(tpdbQueries(target)[0], "ACHJ-106");
  // A scene is never given a code it does not carry.
  assert.equal(targetFromItem({ ...item, hints: { ...item.hints, kind: "scene" }, fields: {} }).sku, "");
});
