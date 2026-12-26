// The incremental /changes sync when ThePornDB refuses a listing with HTTP 422.
// Run: deno test -A tests/theporndb/
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const bundle = readFileSync(new URL("../../theporndb/dist/plugin.js", import.meta.url), "utf8");

// host loads the shipped bundle against a fake ThePornDB. refuse(url) decides
// which listings answer 422.
function host(refuse) {
  const kv = new Map();
  const urls = [];
  const warnings = [];
  globalThis.console = { ...console, warn: (m) => warnings.push(String(m)) };
  globalThis.ether = {
    kv: { get: (k) => kv.get(k) ?? null, put: (k, v) => kv.set(k, v), delete: (k) => kv.delete(k) },
    settings: {
      get: () => ({ includeScenes: true, includeMovies: true, includeJav: false, includeHentai: false, includeAllStudiosRecent: true }),
    },
    secret: { get: () => "token" },
    http: {
      fetch: (req) => {
        urls.push(req.url.replace("https://api.theporndb.net", ""));
        if (refuse(req.url)) {
          return {
            status: 422,
            headers: {},
            body: JSON.stringify({ message: "The given data was invalid.", errors: { date: ["The date is not a valid date."] } }),
          };
        }
        // Three pages, two days apart, newest first.
        const page = Number(new URL(req.url).searchParams.get("page"));
        const day = (n) => new Date(Date.parse("2026-12-03") - n * 864e5).toISOString().slice(0, 10);
        const data = Array.from({ length: 100 }, (_, i) => ({ id: `${page}-${i}`, title: `t${page}-${i}`, date: day(page * 2) }));
        return { status: 200, headers: {}, body: JSON.stringify({ data, meta: { last_page: 50 } }) };
      },
    },
  };
  (0, eval)(bundle);
  return {
    urls,
    warnings,
    changes(cursor, purged = true) {
      if (purged && /^[0-9-]+$/.test(cursor)) cursor += "|b2";
      const res = globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/changes", body: JSON.stringify({ cursor, limit: 500 }) });
      return { status: res.status, ...(typeof res.body === "string" ? JSON.parse(res.body) : res.body) };
    },
  };
}

test("a refused date filter falls back to the plain newest-first listing", () => {
  const h = host((url) => url.includes("date_operation"));
  const out = h.changes("2026-11-28");
  assert.equal(out.status, 200);
  assert.equal(out.complete, true);
  const scenes = h.urls.filter((u) => u.startsWith("/scenes"));
  assert.match(scenes[0], /date_operation/);
  assert.ok(scenes.slice(1).every((u) => !u.includes("date")), scenes.join("\n"));
  // Stops once a page reaches past the window instead of walking all 50 pages.
  assert.ok(scenes.length <= 5, scenes.join("\n"));
});

test("a kind refused outright is skipped, logged with ThePornDB's reason, and read again next pass", () => {
  const h = host(() => true);
  const out = h.changes("2026-11-28");
  assert.equal(out.status, 200);
  assert.equal(out.complete, true);
  assert.equal(out.nextCursor, "2026-11-28|b2");
  assert.ok(h.warnings.some((w) => w.includes("422") && w.includes("date: The date is not a valid date.")), h.warnings.join("\n"));
});

test("an accepted listing keeps the date filter and advances the cursor", () => {
  const h = host(() => false);
  const out = h.changes("2026-11-28");
  assert.equal(out.status, 200);
  assert.ok(h.urls.every((u) => u.includes("date_operation")), h.urls.join("\n"));
  if (out.complete) assert.notEqual(out.nextCursor, "2026-11-28|b2");
});

test("a rate limit part-way through keeps what was read and continues from there", () => {
  const h = host(() => false);
  const real = globalThis.ether.http.fetch;
  globalThis.ether.http.fetch = (req) =>
    new URL(req.url).searchParams.get("page") === "3" ? { status: 429, headers: { "Retry-After": "30" }, body: "" } : real(req);
  const out = h.changes("2026-11-20");
  assert.equal(out.status, 200);
  assert.equal(out.complete, false);
  assert.ok(Array.isArray(out.upserts));
  const state = JSON.parse(out.nextCursor);
  assert.equal(state.page, 3);
  assert.equal(state.since, "2026-11-20");
});

test("a rate limit on the first request still answers 429", () => {
  host(() => false);
  globalThis.ether.http.fetch = () => ({ status: 429, headers: { "Retry-After": "30" }, body: "" });
  const res = globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/changes", body: JSON.stringify({ cursor: "2026-11-20|b2", limit: 500 }) });
  assert.equal(res.status, 429);
});

test("the sync spends at most 14 requests a minute and leaves the rest for search", () => {
  const h = host(() => false);
  const out = h.changes("2026-10-01");
  assert.equal(out.status, 200);
  assert.equal(out.complete, false);
  assert.equal(h.urls.length, 14, h.urls.join("\n"));
  // The next sync call in the same minute is refused before it reaches ThePornDB.
  const again = globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/changes", body: JSON.stringify({ cursor: out.nextCursor, limit: 500 }) });
  assert.equal(again.status, 429);
  assert.equal(h.urls.length, 14);
  // Search still gets through.
  globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/search", body: JSON.stringify({ query: "some scene title", limit: 25 }) });
  assert.ok(h.urls.length > 14, "search made no request");
});

test("opening a performer page is not held back by the sync's share", () => {
  const h = host(() => false);
  h.changes("2026-10-01");
  assert.equal(h.urls.length, 14);
  globalThis.handle({ method: "POST", path: "/ether/v1/kinds/adult/expand", body: JSON.stringify({ facet: "performers", value: "Toa Kiyomiya", valueId: 1 }) });
  assert.ok(h.urls.length > 14, "expand made no request");
});
