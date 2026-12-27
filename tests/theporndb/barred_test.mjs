// Titles that sexualise minors are left out of every route, always.
// Run: deno test -A tests/theporndb/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL("../../theporndb/" + p, import.meta.url), "utf8");
const bundle = read("dist/plugin.js");
const ADULT = { name: "Primarily Adult Cast", rank: 90 };
const anime = (id, extra = {}) => ({ id, isAdult: true, title: { romaji: `Show ${id}` }, episodes: 2, status: "FINISHED", startDate: { year: 2020 }, updatedAt: 4e9, tags: [ADULT], ...extra });
const scene = (id, extra = {}) => ({ id, title: `Scene ${id}`, date: "2026-12-01", ...extra });

// Stored titles the removal names, read from the source.
const NAMED = [...read("src/barred.ts").matchAll(/^  "((?:scene|movie|jav)_[0-9a-f-]{36})",$/gm)].map((m) => m[1]);

// Every record but the first of each list has to stay out.
const ANIME = [
  anime(1),
  anime(2, { tags: [ADULT, { name: "Loli", rank: 1 }] }),
  anime(3, { tags: [ADULT, { name: "Shota", rank: 5, isMediaSpoiler: true }] }),
  anime(4, { tags: [] }),
  anime(5, { tags: [ADULT, { name: "Primarily Teen Cast", rank: 10 }] }),
  anime(6, { tags: [ADULT, { name: "Primarily Child Cast", rank: 10 }] }),
  anime(7, { tags: [ADULT, { name: "School", rank: 10 }] }),
  anime(8, { description: "She is a high-school student." }),
  anime(9, { synonyms: ["Lolicon something"] }),
  anime(10, { description: "A 15 year old." }),
];
const SCENES = [
  scene("ok"),
  scene("tag", { tags: [{ name: "Loli" }] }),
  scene("tag2", { tags: ["Shotacon"] }),
  scene("title", { title: "Some LOLI title" }),
  scene("kana", { title: "ロリ" }),
  scene("text", { description: "underage" }),
  scene("theme", { title: "Sweet Lolitas 3" }),
  scene("theme2", { title: "Plain", description: "A Lolita maid.", performers: [{ name: "Jane Roe" }] }),
  scene("theme3", { title: "Lolitazimmer" }),
  scene("theme4", { title: "Lolita Doe in Lolitas", performers: [{ name: "Lolita Doe" }] }),
  scene("theme5", { title: "Lolita Doe", tags: ["Lolita"], performers: [{ name: "Lolita Doe" }] }),
];
// A performer's own name is not a theme.
const NAMESAKES = [
  { title: "Lolita Doe vs Jane Roe", performers: [{ name: "Lolita Doe" }, { name: "Jane Roe" }] },
  { title: "Two of them", description: "Lolita meets Jane. Lolita's day.", performers: [{ name: "Lolita Doe" }] },
  { title: "Vivian Lolita at work", performers: [{ name: "Vivian Lolita" }] },
];

function host(settings = {}, kv = new Map()) {
  globalThis.ether = {
    kv: { get: (k) => kv.get(k) ?? null, put: (k, v) => kv.set(k, v), delete: (k) => kv.delete(k) },
    settings: {
      get: () => ({ includeScenes: true, includeMovies: false, includeJav: false, includeHentai: true, straightOnly: false, requireArtwork: false, requirePerformers: false, excludeUnreleased: false, syncMajorNetworks: false, ...settings }),
    },
    secret: { get: () => "token" },
    sources: { resolve: () => assert.fail("searched the indexers for a title that is left out") },
    http: {
      fetch: (req) => {
        const ok = (body) => ({ status: 200, headers: {}, body: JSON.stringify(body) });
        if (req.url.startsWith("https://graphql.anilist.co")) {
          const v = JSON.parse(req.body).variables;
          if (v.id) return ok({ data: { Media: ANIME.find((m) => m.id === v.id) } });
          return ok({ data: { Page: { media: ANIME, pageInfo: { hasNextPage: false } } } });
        }
        const u = new URL(req.url);
        const id = /^\/scenes\/([^/]+)$/.exec(u.pathname)?.[1];
        if (id) return ok({ data: SCENES.find((s) => s.id === id) });
        return ok({ data: u.pathname === "/scenes" ? SCENES : [], meta: { last_page: 1 } });
      },
    },
  };
  (0, eval)(bundle);
  return (route, body = {}) => {
    const res = globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/" + route, body: JSON.stringify(body) });
    return { status: res.status, ...(typeof res.body === "string" ? JSON.parse(res.body) : res.body) };
  };
}

const ids = (items) => [...new Set(items.map((x) => x.id))].sort();
const KEPT = ["hentai_1-1", "hentai_1-2", "scene_ok"];
const BARRED = [
  ...ANIME.slice(1).flatMap((m) => [`hentai_${m.id}-1`, `hentai_${m.id}-2`]),
  ...SCENES.slice(1).map((s) => `scene_${s.id}`),
].sort();

test("a full sync and a search list only what is allowed", () => {
  assert.deepEqual(ids(host()("browse").items), KEPT);
  assert.deepEqual(ids(host()("search", { query: "some words", limit: 100 }).items), KEPT);
});

test("a performer named Lolita is not a theme", () => {
  const call = host();
  const fetch = globalThis.ether.http.fetch;
  globalThis.ether.http.fetch = (req) => {
    const n = /\/scenes\/name(\d)$/.exec(req.url)?.[1];
    return n ? { status: 200, headers: {}, body: JSON.stringify({ data: scene(`name${n}`, NAMESAKES[n]) }) } : fetch(req);
  };
  NAMESAKES.forEach((_, n) => {
    const out = call(`items/scene_name${n}`);
    assert.equal(out.status, 200, NAMESAKES[n].title);
    // What Ether stored from it can still be searched for and played.
    let searched = 0;
    globalThis.ether.sources.resolve = () => (searched++, []);
    call("resolve", { item: out });
    assert.ok(searched > 0, NAMESAKES[n].title);
  });
});

test("a performer's or studio's page leaves them out too", () => {
  assert.deepEqual(ids(host()("expand", { facet: "studios", value: "Any" }).items), []);
  const call = host({}, new Map([["tpdb:site:any", "5"]]));
  assert.deepEqual(ids(call("expand", { facet: "studios", value: "Any" }).items), ["scene_ok"]);
});

test("a pasted link or id finds nothing", () => {
  // A server of its own for each search, past the plugin's own pacing.
  const call = (route, body) => host()(route, body);
  for (const m of ANIME.slice(1)) {
    for (const query of [`https://anilist.co/anime/${m.id}`, `hentai_${m.id}-1`, `https://myanimelist.net/anime/${m.id}`]) {
      assert.deepEqual(call("search", { query }).items, [], query);
    }
  }
  for (const s of SCENES.slice(1)) {
    const found = ids(call("search", { query: `https://theporndb.net/scenes/${s.id}` }).items);
    assert.ok(!found.includes(`scene_${s.id}`), s.id);
  }
});

test("an item page is not found", () => {
  const call = host();
  for (const id of BARRED) assert.equal(call("items/" + id).status, 404, id);
  for (const id of KEPT) assert.equal(call("items/" + id).status, 200, id);
});

test("a title an earlier version stored is neither searched for nor played", () => {
  const call = host();
  const stored = [
    { id: "scene_a", title: "Scene", fields: { tags: ["Loli"] } },
    { id: "scene_b", title: "A shota title", fields: {} },
    { id: "hentai_4-1", title: "Show 4", fields: { content_type: "hentai", tags: ["Hentai"] }, hints: { kind: "hentai" } },
  ];
  for (const item of stored) {
    assert.deepEqual(call("resolve", { item }).sources, []);
    assert.deepEqual(call("match", { item, candidates: [{ title: item.title, infoHash: "a" }] }).matches, []);
  }
});

for (const [name, settings] of [["on", {}], ["turned off since", { includeHentai: false }]]) {
  test(`the first sync after an update removes stored titles, hentai ${name}`, () => {
    const real = Date.now;
    try {
      const call = host(settings, new Map([["hentai:seeded", "popular:300"]]));
      const deletes = [], upserts = [];
      let cursor = "2026-12-20", out;
      for (let i = 0; i < 30; i++) {
        // Each call in a minute of its own, past the plugin's own pacing.
        const at = real() + i * 61_000;
        Date.now = () => at;
        out = call("changes", { cursor, limit: 500 });
        assert.equal(out.status, 200);
        deletes.push(...out.deletes);
        upserts.push(...out.upserts);
        cursor = out.nextCursor;
        if (out.complete) break;
      }
      assert.equal(out.complete, true);
      assert.deepEqual([...new Set(deletes)].filter((id) => !NAMED.includes(id)).sort(), BARRED);
      assert.ok(NAMED.length > 0 && NAMED.every((id) => deletes.includes(id)));
      assert.deepEqual(ids(upserts), name === "on" ? KEPT : ["scene_ok"]);
      assert.match(cursor, /^\d{4}-\d\d-\d\d\|b4$/);
      // Later passes no longer search for them, but still drop what they meet.
      Date.now = () => real() + 3600_000;
      const fetch = globalThis.ether.http.fetch;
      const urls = [];
      globalThis.ether.http.fetch = (req) => (urls.push(req.url), fetch(req));
      assert.ok(call("changes", { cursor, limit: 500 }).deletes.includes("scene_tag"));
      assert.ok(!urls.some((u) => u.includes("q=")), urls.join("\n"));
    } finally {
      Date.now = real;
    }
  });
}

test("AniList slowing down part-way does not restart the removal", () => {
  const real = Date.now;
  try {
    const call = host({ includeScenes: false }, new Map([["hentai:seeded", "popular:300"]]));
    const fetch = globalThis.ether.http.fetch;
    const pages = [];
    globalThis.ether.http.fetch = (req) => {
      if (!req.url.startsWith("https://graphql.anilist.co")) return fetch(req);
      const { page } = JSON.parse(req.body).variables;
      if (page) pages.push(page);
      const body = { data: { Page: { media: [anime(1000 + page, { tags: [] })], pageInfo: { hasNextPage: page < 40 } } } };
      return { status: 200, headers: {}, body: JSON.stringify(body) };
    };
    const deletes = new Set();
    let cursor = "2026-12-20", out;
    for (let i = 0; i < 30; i++) {
      const at = 1.8e12 + i * 61_000;
      Date.now = () => at;
      out = call("changes", { cursor, limit: 500 });
      assert.equal(out.status, 200);
      out.deletes.forEach((id) => deletes.add(id));
      cursor = out.nextCursor;
      if (out.complete) break;
    }
    assert.equal(out.complete, true);
    assert.deepEqual(pages, Array.from({ length: 40 }, (_, i) => i + 1));
    assert.equal([...deletes].filter((id) => id.startsWith("hentai_")).length, 80);
  } finally {
    Date.now = real;
  }
});

test("there is no Live Cams tab, and no setting for the rules", () => {
  const manifest = JSON.parse(read("manifest.json"));
  assert.deepEqual(manifest.ether.permissions.network, ["api.theporndb.net", "graphql.anilist.co"]);
  assert.ok(!/livecam|chaturbate\.com|camsoda\.com/i.test(JSON.stringify(manifest) + read("settings.schema.json")));
  assert.ok(!/loli|shota|adult cast/i.test(read("settings.schema.json")));
  assert.equal(host()("live").status, 404);
});

test("a title the removal names stays out even when nothing in its record says why", () => {
  const call = host();
  const id = NAMED[0];
  assert.deepEqual(call("resolve", { item: { id, title: "Plain", fields: {} } }).sources, []);
});

test("a word's search is read on past a page without a hit", () => {
  const real = Date.now;
  try {
    const call = host({ includeMovies: false, includeJav: false, includeHentai: false });
    const fetch = globalThis.ether.http.fetch;
    globalThis.ether.http.fetch = (req) => {
      const url = new URL(req.url);
      if (url.searchParams.get("q") !== "loli" || !url.pathname.endsWith("/scenes")) return fetch(req);
      const page = Number(url.searchParams.get("page"));
      const data = Array.from({ length: 25 }, (_, i) => scene(`p${page}n${i}`, page === 7 && i === 3 ? { tags: ["Loli"] } : {}));
      return { status: 200, headers: {}, body: JSON.stringify({ data, meta: { last_page: 60 } }) };
    };
    const deletes = [];
    let cursor = "2026-12-20", out;
    for (let i = 0; i < 40; i++) {
      const at = 1.8e12 + i * 61_000;
      Date.now = () => at;
      out = call("changes", { cursor, limit: 500 });
      assert.equal(out.status, 200);
      deletes.push(...out.deletes);
      cursor = out.nextCursor;
      if (out.complete) break;
    }
    assert.equal(out.complete, true);
    assert.ok(deletes.includes("scene_p7n3"));
  } finally {
    Date.now = real;
  }
});
