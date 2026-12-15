// Live search: a pasted TheSportsDB link or an id finds that exact event or league,
// with its parents, and words search events and leagues.
// Run: deno test -A tests/sports-replays/
import test from "node:test";
import assert from "node:assert/strict";
import { host, fakeCatalogue } from "./harness.mjs";

const year = new Date().getUTCFullYear();
const season = String(year);
const daysAgo = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 19) + "+00:00";
const row = (id, title, iso, extra = {}) => ({ idEvent: "ev-" + id, tsdbId: String(id), strEvent: title, strTimestamp: iso, dateEvent: iso.slice(0, 10), idLeague: "lg-000079", strSeason: season, ...extra });

// UFC, hub id lg-000079, TheSportsDB id 4443: two finished events and one upcoming.
const ufcEvents = [row(1967781, "UFC 300 Pereira vs Hill", daysAgo(30)), row(1967782, "UFC 301 Pantoja vs Erceg", daysAgo(10)), row(1967783, "UFC 302 Future vs Card", daysAgo(-20))];
const ufc = { id: "4443", name: "UFC", sport: "Fighting", seasons: [season], events: { [season]: () => ufcEvents } };

// sportarr with event lookups and searches on top of the harness catalogue.
function sportarr() {
  const base = fakeCatalogue({ leagues: [ufc] });
  return (req) => {
    const p = decodeURIComponent(req.url.split("/api/v2/json")[1] || "");
    let m;
    if ((m = /^\/lookup\/event\/(.+)$/.exec(p))) {
      const hit = ufcEvents.filter((e) => e.idEvent === m[1] || e.tsdbId === m[1]);
      return { status: 200, body: JSON.stringify({ data: hit }) };
    }
    if ((m = /^\/lookup\/league\/lg-000079$/.exec(p)) || /^\/lookup\/league\/h?000079$/.test(p)) return base({ url: "https://sportarr.net/api/v2/json/lookup/league/4443" });
    if ((m = /^\/search\/event\/(.+)$/.exec(p))) {
      const words = m[1].toLowerCase().split(" ");
      const hit = ufcEvents.filter((e) => words.every((w) => e.strEvent.toLowerCase().includes(w)));
      return { status: 200, body: JSON.stringify({ data: { search: hit } }) };
    }
    if (/^\/search\/league\//.test(p)) {
      const name = p.split("/").pop().toLowerCase();
      const hit = name === "ufc" ? [{ idLeague: "lg-000079", tsdbId: "4443", strLeague: "UFC", strSport: "Fighting" }] : [];
      return { status: 200, body: JSON.stringify({ data: { search: hit } }) };
    }
    return base(req);
  };
}
const search = (h, query, limit) => h.kind("search", { query, limit });
const ids = (r) => r.body.items.map((x) => x.id);
const eventTriple = (id) => ["lg-4443", "se-4443._." + season, id];

test("a TheSportsDB event link returns that event with its league and season", () => {
  for (const q of [
    "https://www.thesportsdb.com/event/1967781-ufc-300-pereira-vs-hill",
    "thesportsdb.com/event/1967781",
    "https://www.thesportsdb.com/event.php?e=1967781",
    "ts-1967781",
    "ev-1967781",
    "1967781",
  ]) {
    const h = host({ settings: { leagues: "" }, fetch: sportarr() });
    const r = search(h, q);
    assert.equal(r.status, 200, q);
    assert.deepEqual(ids(r), eventTriple("ev-1967781"), q);
    const [root, se, ev] = r.body.items;
    assert.equal(root.level, "league");
    assert.equal(se.parentId, root.id);
    assert.equal(ev.parentId, se.id);
    assert.equal(ev.playable, true);
    assert.equal(ev.index, 1);
  }
});

test("the same event comes back under the ids the sync uses", () => {
  const h = host({ settings: { leagues: "4443" }, fetch: sportarr() });
  const roots = h.walk("");
  const seasons = h.walk(roots[0].id);
  const events = h.walk(seasons[0].id);
  const r = search(h, "https://www.thesportsdb.com/event/1967782");
  assert.deepEqual(ids(r), [roots[0].id, seasons[0].id, "ev-1967782"]);
  assert.deepEqual(r.body.items[2], events.find((e) => e.id === "ev-1967782"));
});

test("an upcoming or unknown event finds nothing, and its link's words are searched", () => {
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  assert.deepEqual(ids(search(h, "ev-1967783")), []);
  assert.deepEqual(ids(search(h, "1234567")), []);
  const r = search(h, "https://www.thesportsdb.com/event/999999-ufc-301");
  assert.deepEqual(ids(r), eventTriple("ev-1967782"));
});

test("a league link or id returns its roots, seasons and newest events", () => {
  for (const q of ["https://www.thesportsdb.com/league/4443-ufc", "thesportsdb.com/league.php?l=4443", "lg-4443", "lg-000079"]) {
    const h = host({ settings: { leagues: "" }, fetch: sportarr() });
    const r = search(h, q);
    assert.deepEqual(ids(r), ["lg-4443", "se-4443._." + season, "ev-1967782", "ev-1967781"], q);
  }
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  assert.deepEqual(ids(search(h, "se-4443._." + season)), ["lg-4443", "se-4443._." + season, "ev-1967782", "ev-1967781"]);
  assert.equal(search(h, "lg-4443", 3).body.items.length, 3);
});

test("words search events and leagues", () => {
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  assert.deepEqual(ids(search(h, "pereira hill")), eventTriple("ev-1967781"));
  assert.deepEqual(ids(search(h, "ufc")), ["lg-4443", "se-4443._." + season, "ev-1967782", "ev-1967781"]);
  assert.deepEqual(ids(search(h, "nothing like it")), []);
});

test("TheSportsDB as the source looks events up there, under its own ids", () => {
  const h = host({
    settings: { source: "thesportsdb", leagues: "" }, secrets: { theSportsDbKey: "k" },
    fetch: (req) => {
      if (/lookupevent\.php\?id=1967781$/.test(req.url)) return { status: 200, body: JSON.stringify({ events: [{ idEvent: "1967781", strEvent: "UFC 300 Pereira vs Hill", strTimestamp: daysAgo(30), dateEvent: daysAgo(30).slice(0, 10), idLeague: "4443", strSeason: season }] }) };
      if (/lookupleague\.php\?id=4443$/.test(req.url)) return { status: 200, body: JSON.stringify({ leagues: [{ idLeague: "4443", strLeague: "UFC", strSport: "Fighting", strCurrentSeason: season }] }) };
      if (/eventsseason\.php/.test(req.url)) return { status: 200, body: JSON.stringify({ events: [{ idEvent: "1967781", strEvent: "UFC 300 Pereira vs Hill", strTimestamp: daysAgo(30), dateEvent: daysAgo(30).slice(0, 10) }] }) };
      return { status: 404, body: "" };
    },
  });
  assert.deepEqual(ids(search(h, "https://www.thesportsdb.com/event/1967781")), eventTriple("ts-1967781"));
  assert.deepEqual(ids(search(h, "ev-1967781")), []); // sportarr ids mean nothing to TheSportsDB
});

test("item details answer for a league, a season and an event", () => {
  const h = host({ settings: { leagues: "4443" }, fetch: sportarr() });
  const detail = (id) => h.kind("items/" + encodeURIComponent(id));
  assert.equal(detail("lg-4443").body.id, "lg-4443");
  assert.equal(detail("se-4443._." + season).body.id, "se-4443._." + season);
  assert.equal(detail("ev-1967781").body.title, "UFC 300 Pereira vs Hill");
  assert.equal(detail("ev-1967783").status, 404);
  assert.equal(detail("nonsense").status, 404);
});
