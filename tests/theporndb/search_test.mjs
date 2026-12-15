// Live search finds one exact item from a pasted link, UUID or item id.
// Run: deno test -A tests/theporndb/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bundle = readFileSync(new URL("../../theporndb/dist/plugin.js", import.meta.url), "utf8");

const UUID = "0b9d7c1e-6f0a-4c39-9a51-2f3c4d5e6a7b";

// host loads the shipped bundle against a fake ThePornDB and AniList.
// records maps "/scenes/<id>" style paths to records; anything else is 404.
function host(records = {}, settings = {}) {
  const urls = [];
  globalThis.ether = {
    kv: { get: () => null, put: () => {}, delete: () => {} },
    settings: {
      get: () => ({ includeScenes: true, includeMovies: true, includeJav: true, includeHentai: true, includeAllStudiosRecent: true, ...settings }),
    },
    secret: { get: () => "token" },
    http: {
      fetch: (req) => {
        if (req.url.startsWith("https://graphql.anilist.co")) {
          urls.push("anilist " + req.body);
          const { variables } = JSON.parse(req.body);
          if (variables.id === 101) {
            const media = { id: 101, isAdult: true, title: { romaji: "Some Show" }, episodes: 2, startDate: { year: 2020 } };
            return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: media } }) };
          }
          return { status: 200, headers: {}, body: JSON.stringify({ data: { Media: null, Page: { media: [] } } }) };
        }
        const u = new URL(req.url);
        urls.push(u.pathname + u.search);
        const rec = records[u.pathname];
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
  for (const q of ["anal", "big tits", "12345", "theporndb.net/performers/someone", "https://example.com/scenes/x", "https://theporndb.net/scenes/", "photo_123"]) {
    assert.equal(parse(q), null, q);
  }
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
