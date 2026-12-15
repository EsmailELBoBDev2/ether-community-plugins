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

// English Premier League, hub id lg-000001, TheSportsDB id 4328: Arsenal (tm-000006, TheSportsDB 133604).
const ars = { idHomeTeam: "tm-000006", idLeague: "lg-000001" };
const eplEvents = [
  row(2494022, "Arsenal vs Chelsea", daysAgo(40), { ...ars, strHomeTeam: "Arsenal", strAwayTeam: "Chelsea" }),
  row(2494142, "Arsenal vs Bournemouth", daysAgo(3), { ...ars, strHomeTeam: "Arsenal", strAwayTeam: "Bournemouth" }),
  row(2494150, "Chelsea vs Fulham", daysAgo(5), { idLeague: "lg-000001", strHomeTeam: "Chelsea", strAwayTeam: "Fulham" }),
  row(2494199, "Arsenal vs Spurs", daysAgo(-7), { ...ars }),
];
const epl = { id: "4328", name: "English Premier League", sport: "Soccer", format: "TeamvsTeam", seasons: [season], events: { [season]: () => eplEvents } };
const arsenal = { idTeam: "tm-000006", tsdbId: "133604", strTeam: "Arsenal", strTeamShort: "ARS", strAlternate: "Arsenal FC, The Gunners" };

// sportarr with event lookups and searches on top of the harness catalogue.
function sportarr() {
  const base = fakeCatalogue({ leagues: [ufc, epl] });
  const all = ufcEvents.concat(eplEvents);
  return (req) => {
    const p = decodeURIComponent(req.url.split("/api/v2/json")[1] || "");
    let m;
    if ((m = /^\/lookup\/event\/(.+)$/.exec(p))) {
      const hit = all.filter((e) => e.idEvent === m[1] || e.tsdbId === m[1]);
      return { status: 200, body: JSON.stringify({ data: hit }) };
    }
    if ((m = /^\/lookup\/league\/lg-000079$/.exec(p)) || /^\/lookup\/league\/h?000079$/.test(p)) return base({ url: "https://sportarr.net/api/v2/json/lookup/league/4443" });
    if (/^\/lookup\/league\/lg-000001$/.test(p)) return base({ url: "https://sportarr.net/api/v2/json/lookup/league/4328" });
    if ((m = /^\/lookup\/team\/(.+)$/.exec(p))) {
      const hit = m[1] === "tm-000006" || m[1] === "133604" ? [arsenal] : [];
      return { status: 200, body: JSON.stringify({ data: hit }) };
    }
    if ((m = /^\/search\/team\/(.+)$/.exec(p))) {
      const hit = ["arsenal", "arsenal fc", "the gunners", "arsenal wom"].includes(m[1].toLowerCase()) ? [{ ...arsenal, idTeam: "tm-000099", strTeam: "Arsenal Women", strTeamShort: "", strAlternate: "" }, arsenal] : [];
      return { status: 200, body: JSON.stringify({ data: { search: hit } }) };
    }
    if ((m = /^\/schedule\/previous\/team\/(.+)$/.exec(p))) {
      const hit = m[1] === "tm-000006" ? eplEvents.filter((e) => e.idHomeTeam === "tm-000006") : [];
      return { status: 200, body: JSON.stringify({ data: hit }) };
    }
    if ((m = /^\/search\/event\/(.+)$/.exec(p))) {
      const want = m[1].toLowerCase();
      // Like sportarr: a "Home vs Away" search matches that order only.
      const hit = all.filter((e) => / vs /.test(want) ? e.strEvent.toLowerCase() === want : want.split(" ").every((w) => e.strEvent.toLowerCase().includes(w)));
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

const eplTriple = (id) => ["lg-4328", "se-4328._." + season, id];

test("a team link, team id or bare TheSportsDB team id returns the team's recent finished events, newest first", () => {
  for (const q of [
    "https://www.thesportsdb.com/team/133604-arsenal",
    "thesportsdb.com/team/133604",
    "https://www.thesportsdb.com/team.php?t=133604",
    "tm-000006",
    "133604",
  ]) {
    const h = host({ settings: { leagues: "" }, fetch: sportarr() });
    const r = search(h, q);
    assert.equal(r.status, 200, q);
    assert.deepEqual(ids(r), ["lg-4328", "se-4328._." + season, "ev-2494142", "ev-2494022"], q);
  }
});

test("a bare number that is an event stays an event", () => {
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  assert.deepEqual(ids(search(h, "2494150")), eplTriple("ev-2494150"));
  assert.ok(!h.urls.some((u) => u.includes("/lookup/team/")), h.urls.join("\n"));
});

test("an unknown team link searches the words of its name", () => {
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  const r = search(h, "https://www.thesportsdb.com/team/999999-arsenal");
  assert.deepEqual(ids(r), ["lg-4328", "se-4328._." + season, "ev-2494142", "ev-2494022"]);
});

test("a team's exact name finds its recent events; a near name does not", () => {
  for (const q of ["Arsenal", "arsenal fc", "The Gunners"]) {
    const h = host({ settings: { leagues: "" }, fetch: sportarr() });
    assert.deepEqual(ids(search(h, q)).slice(0, 4), ["lg-4328", "se-4328._." + season, "ev-2494142", "ev-2494022"], q);
  }
  const near = host({ settings: { leagues: "" }, fetch: sportarr() });
  assert.deepEqual(ids(search(near, "Arsenal Wom")), []);
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  search(h, "Arsenal");
  const before = h.urls.length;
  search(h, "Arsenal");
  assert.equal(h.urls.length, before, "team search and events are cached");
});

test("Team A vs Team B finds the game in either order, also as A v B and B @ A", () => {
  for (const q of ["Arsenal vs Chelsea", "Chelsea vs Arsenal", "Arsenal v Chelsea", "chelsea @ arsenal", "Arsenal versus Chelsea"]) {
    const h = host({ settings: { leagues: "" }, fetch: sportarr() });
    assert.deepEqual(ids(search(h, q)), eplTriple("ev-2494022"), q);
  }
});

test("a release name's date picks the game on that day", () => {
  const day = daysAgo(40).slice(0, 10);
  for (const q of [`English_Premier_League_${day}_Arsenal_vs_Chelsea`, `EPL.${day.replace(/-/g, ".")}.Arsenal.vs.Chelsea.1080p.WEB.h264`]) {
    const h = host({ settings: { leagues: "" }, fetch: sportarr() });
    assert.deepEqual(ids(search(h, q)), eplTriple("ev-2494022"), q);
  }
  const ufcDay = daysAgo(30).slice(0, 10).replace(/-/g, ".");
  const h = host({ settings: { leagues: "" }, fetch: sportarr() });
  assert.deepEqual(ids(search(h, `UFC.300.Pereira.vs.Hill.${ufcDay}.1080p.WEB`)), eventTriple("ev-1967781"));
});

test("TheSportsDB as the source finds a team by id and by name", () => {
  const h = host({
    settings: { source: "thesportsdb", leagues: "" }, secrets: { theSportsDbKey: "k" },
    fetch: (req) => {
      const ev = { idEvent: "2494142", strEvent: "Arsenal vs Bournemouth", strTimestamp: daysAgo(3), dateEvent: daysAgo(3).slice(0, 10), idLeague: "4328", strSeason: season };
      if (/lookupteam\.php\?id=133604$/.test(req.url)) return { status: 200, body: JSON.stringify({ teams: [{ idTeam: "133604", strTeam: "Arsenal" }] }) };
      if (/searchteams\.php\?t=Arsenal$/.test(req.url)) return { status: 200, body: JSON.stringify({ teams: [{ idTeam: "133604", strTeam: "Arsenal" }] }) };
      if (/eventslast\.php\?id=133604$/.test(req.url)) return { status: 200, body: JSON.stringify({ results: [ev] }) };
      if (/lookupleague\.php\?id=4328$/.test(req.url)) return { status: 200, body: JSON.stringify({ leagues: [{ idLeague: "4328", strLeague: "English Premier League", strSport: "Soccer", strSportFormat: "TeamvsTeam", strCurrentSeason: season }] }) };
      if (/eventsseason\.php/.test(req.url)) return { status: 200, body: JSON.stringify({ events: [ev] }) };
      return { status: 404, body: "" };
    },
  });
  assert.deepEqual(ids(search(h, "https://www.thesportsdb.com/team/133604-arsenal")), eplTriple("ts-2494142"));
  assert.deepEqual(ids(search(h, "Arsenal")), eplTriple("ts-2494142"));
  assert.deepEqual(ids(search(h, "tm-000006")), []); // sportarr ids mean nothing to TheSportsDB
});
