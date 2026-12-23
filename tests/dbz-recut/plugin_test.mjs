// Runs dist/plugin.js against a fake Ether host.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { assert, assertEquals } from "jsr:@std/assert@1";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const code = fs.readFileSync(here("../../dbz-recut/dist/plugin.js"), "utf8");
const liteFiles = JSON.parse(fs.readFileSync(here("./fixtures/lite-files.json"), "utf8"));

const LITE = { title: "[Team Kienzan] Dragon Ball Z Recut [480p-Lite][x264][V3]", infoHash: "f956e76ffa8d6f2a60d2d5e10831c13b5f15cc36", seeders: 75 };
const HQ = { title: "[Team Kienzan] Dragon Ball Z Recut [480p][x264][V3]", infoHash: "65b6225af1ff598fd7ae853395d06b74e0116f15", seeders: 43 };
const OTHER = { title: "[MKV] Dragon Ball Z Recut [480p] [Dual-Audio] [H264] [Original Broadcast Japanese Audio]", infoHash: "1".repeat(40) };
const MANGA = { title: "Dragon Ball Z Manga Recut", infoHash: "2".repeat(40) };
const KAI = { title: "Dragon Ball Kai Recut - Season 2 (Episodes 083 to 122)", infoHash: "3".repeat(40) };
const NZB = { title: "Dragon Ball Z Recut - 012 [V3][480p-Lite]", nzbRef: "ether-nzb:abc" };

function host({ settings = {}, results = [LITE, HQ, OTHER, MANGA, KAI], debrid = true, catalog = {} } = {}) {
  const kv = new Map();
  const h = { kv, listed: [], searches: [] };
  globalThis.ether = {
    log() {},
    settings: { get: () => settings },
    kv: { get: (k) => kv.get(k) ?? null, put: (k, v) => kv.set(k, v), delete: (k) => kv.delete(k) },
    catalog: { get: (k) => catalog[k] },
    sources: {
      resolve(q) {
        if (q.kind === "debrid") return { enabled: debrid };
        if (q.kind === "indexers") return { indexers: [{ kind: "torznab" }, { kind: "newznab" }] };
        if (q.kind === "indexer_search") { h.searches.push(q.query); return { candidates: results }; }
        if (q.kind === "release_files") {
          h.listed.push(q.candidate.title);
          const files = q.candidate === LITE ? liteFiles : q.candidate === HQ ? liteFiles.map((f) => ({ ...f, path: f.path.replaceAll("480p-Lite", "480p") })) : [];
          return { candidates: [{ files }] };
        }
        return {};
      },
    },
  };
  (0, eval)(code);
  h.call = (path, body = {}) => globalThis.handle({ path, body: JSON.stringify(body) });
  h.kind = (route, body) => h.call("/ether/v1/kinds/dbzrecut/" + route, body);
  return h;
}

Deno.test("library: show, 4 arcs and specials, 128 episodes and 6 specials", () => {
  const h = host();
  const show = h.kind("browse", {}).body.items;
  assertEquals(show.map((i) => i.id), ["dbz-recut"]);
  const arcs = h.kind("browse", { parentId: "dbz-recut" }).body.items;
  assertEquals(arcs.map((a) => a.title), ["Saiyan Arc", "Freeza Arc", "Cell Arc", "Buu Arc", "Specials"]);
  const counts = arcs.map((a) => h.kind("browse", { parentId: a.id }).body.items.length);
  assertEquals(counts, [16, 34, 37, 41, 6]);
  const all = h.kind("browse", { level: "episode", limit: 1000 }).body.items;
  assertEquals(all.length, 134);
  const freeza = h.kind("browse", { parentId: "arc-2" }).body.items;
  assertEquals([freeza[0].title, freeza[0].index, freeza[0].id], ["Episode 17", 1, "ep-017"]);
  assertEquals(h.kind("items/ep-049alt").body.parentId, "arc-0");
  assert(all.every((i) => i.etag && i.playable));
});

Deno.test("artwork comes from Ether's TMDB catalogue, arcs by season name", () => {
  const catalog = {
    "2000000000012971": { posterPath: "/show.jpg", backdropPath: "/bd.jpg" },
    "3000000129710001": { title: "Saiyan Saga", posterPath: "/s1.jpg" },
    "3000000129710002": { title: "Namek Saga", posterPath: "/s2.jpg" },
    "3000000129710003": { title: "Captain Ginyu Saga", posterPath: "/s3.jpg" },
  };
  const h = host({ catalog });
  assertEquals(h.kind("items/dbz-recut").body.art[0].url, "https://image.tmdb.org/t/p/w500/show.jpg");
  assertEquals(h.kind("items/arc-2").body.art[0].url, "https://image.tmdb.org/t/p/w500/s2.jpg");
  assertEquals(h.kind("items/arc-4").body.art[0].url, "https://image.tmdb.org/t/p/w500/show.jpg");
});

Deno.test("first play is pending, the job searches once and lists Team Kienzan's packs only", () => {
  const h = host();
  const item = h.kind("items/ep-012").body;
  const first = h.kind("resolve", { item });
  assertEquals(first.body.pending, true);
  assertEquals(h.call("/ether/job/search", { item }).body.done, true);
  assertEquals(h.listed.sort(), [HQ.title, LITE.title].sort());
  const r = h.kind("resolve", { item });
  assertEquals(r.status, 200);
  const [best, next] = r.body.sources;
  assertEquals(best.id, "lite");
  assertEquals(best.release.infoHash, LITE.infoHash);
  assertEquals(best.release.file, "[Team Kienzan] Dragon Ball Z Recut [V3][x264][480p-Lite]/Dragon Ball Z Recut - 012 [V3][480p-Lite].mkv");
  assertEquals(next.id, "hq");
  // A second job does nothing: the search is kept for a day.
  h.call("/ether/job/search", { item });
  assertEquals(h.listed.length, 2);
});

Deno.test("extras and the alternate cut resolve to their own files", () => {
  const h = host();
  h.call("/ether/job/search", {});
  for (const [id, file] of [["ep-005.5", "Recut - 005.5 [V3][480p-Lite].mkv"], ["ep-049alt", "Recut - 049 Alt [V3][480p-Lite].mkv"], ["ep-049", "Recut - 049 [V3][480p-Lite].mkv"], ["ep-128", "Recut - 128 [V3][480p-Lite].mkv"]]) {
    const r = h.kind("resolve", { item: h.kind("items/" + id).body });
    assert(r.body.sources[0].release.file.endsWith(file), id + " " + r.body.sources[0].release.file);
  }
});

Deno.test("preferred quality HQ plays first; Usenet single episodes are found by name", () => {
  const h = host({ settings: { quality: "hq", sources: "usenet_first" }, results: [LITE, HQ, NZB] });
  h.call("/ether/job/search", {});
  const ids = h.kind("resolve", { item: { id: "ep-012" } }).body.sources.map((s) => s.id);
  assertEquals(ids, ["hq", "usenet-lite", "lite"]);
  const other = h.kind("resolve", { item: { id: "ep-013" } }).body.sources.map((s) => s.id);
  assertEquals(other, ["hq", "lite"]);
});

Deno.test("a refused copy is skipped; no debrid means no torrents", () => {
  let h = host();
  h.call("/ether/job/search", {});
  const ids = h.kind("resolve", { item: { id: "ep-001" }, client: { exclude: ["lite"] } }).body.sources.map((s) => s.id);
  assertEquals(ids, ["hq"]);
  // Without debrid, torrents aren't listed or offered; Usenet still is.
  h = host({ debrid: false, results: [LITE, NZB] });
  h.call("/ether/job/search", {});
  assertEquals(h.listed, []);
  assertEquals(h.kind("resolve", { item: { id: "ep-012" } }).body.sources.map((s) => s.id), ["usenet-lite"]);
  assertEquals(h.kind("resolve", { item: { id: "ep-001" } }).status, 404);
});

Deno.test("nothing found is a 404 the viewer sees as not available", () => {
  const h = host({ results: [OTHER, MANGA, KAI] });
  h.call("/ether/job/search", {});
  const r = h.kind("resolve", { item: { id: "ep-001" } });
  assertEquals([r.status, r.body.error.code], [404, "no_release_found"]);
  assertEquals(h.listed, []);
});

Deno.test("change feed: same cursor is empty, an old one gets every item", () => {
  const h = host();
  const first = h.kind("changes", {}).body;
  assertEquals(first.upserts.length, 0);
  assertEquals(h.kind("changes", { cursor: first.nextCursor }).body.upserts.length, 0);
  assertEquals(h.kind("changes", { cursor: "v1.old" }).body.upserts.length, 1 + 5 + 134);
});
