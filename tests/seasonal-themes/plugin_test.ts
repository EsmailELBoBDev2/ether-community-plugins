// deno test -A tests/seasonal-themes/
import { assert, assertEquals } from "jsr:@std/assert@1";
import { decorations } from "../../seasonal-themes/src/decorations.ts";

type KV = Map<string, string>;
function fakeEther(settings: Record<string, unknown>, active: (w: unknown) => boolean = () => false) {
  const kv: KV = new Map();
  const upserts: Record<string, unknown>[] = [];
  (globalThis as any).ether = {
    settings: { get: () => settings },
    kv: { get: (k: string) => kv.get(k) ?? null, put: (k: string, v: string) => void kv.set(k, v) },
    calendar: { active },
    collections: { upsert: (spec: Record<string, unknown>) => void upserts.push(spec) },
  };
  return { kv, upserts };
}

const mod = await import("../../seasonal-themes/src/plugin.ts");
const { handle, parseDates, validate, buildOccasions } = mod;

Deno.test("dates accept a day or a range and reject nonsense", () => {
  assertEquals(parseDates("03-17"), { dates: [{ from: "03-17", to: "03-17", yearly: true }] });
  assertEquals(parseDates("12-01 to 12-26"), { dates: [{ from: "12-01", to: "12-26", yearly: true }] });
  assertEquals(parseDates("12-20 - 01-06"), { dates: [{ from: "12-20", to: "01-06", yearly: true }] });
  for (const bad of ["", "13-01", "02-30", "April 10", "04-10 to", "1-2"]) assertEquals(parseDates(bad), null, bad);
});

Deno.test("the seasons route lists switched-on occasions with their look", () => {
  fakeEther({ islamic_on: false, asian_list: ["diwali"], surfaces: ["console", "jellyfin"] });
  const res = handle({ method: "GET", path: "/ether/seasons", query: { installedAt: "2025-12-06" } });
  assertEquals(res.status, 200);
  const body = res.body as { surfaces: string[]; occasions: { id: string; css: string; keyword?: string }[] };
  assertEquals(body.surfaces, ["console", "jellyfin"]);
  assertEquals((body as { viewerChoice?: boolean }).viewerChoice, true);
  const ids = body.occasions.map((o) => o.id);
  assert(ids.includes("christmas") && ids.includes("diwali"));
  assert(!ids.includes("ramadan") && !ids.includes("holi"), "switched-off occasions are left out");
  assert(ids.includes("server-birthday"), "the server turns one next year");
  for (const o of body.occasions) {
    assert(o.css && o.css.includes(".ether-season"), `${o.id} has CSS`);
    assertEquals(o.keyword, undefined);
  }
});

Deno.test("birthdays, changes and custom occasions", () => {
  fakeEther({});
  const list = buildOccasions({
    style: "touch", corner: "bottom-right", surfaces: [], greetings: true, viewerChoice: true, collections: true,
    enabled: new Set(["christmas"]), etherBirthday: true, serverBirthday: false,
    birthdays: [{ name: "Esmail EL BoB", date: "04-10", viewer: 3 }, { name: "No date" }],
    customize: [{ occasion: "christmas", name: "Xmas", dates: "12-20 to 12-26", accent: "#00ff00", css: ".ether-season::before{content:'x'}" }],
    custom: [{ name: "Family day", dates: "06-01", look: "valentines" }],
  }, "", new Date(2027, 0, 5));
  const byId = Object.fromEntries(list.map((o) => [o.id, o]));
  assertEquals(byId["christmas"].name, "Xmas");
  assertEquals(byId["christmas"].when, { dates: [{ from: "12-20", to: "12-26", yearly: true }] });
  assertEquals(byId["christmas"].accent, "#00ff00");
  assertEquals(byId["christmas"].css, ".ether-season::before{content:'x'}");
  assertEquals(byId["birthday-1"].viewers, [3]);
  assertEquals(byId["birthday-1"].greeting, "Happy birthday, Esmail EL BoB!");
  assertEquals(byId["birthday-1"].priority, 100);
  assertEquals(byId["birthday-2"], undefined);
  assertEquals(byId["ether-birthday"].since, 2026);
  assertEquals(byId["custom-family-day"].name, "Family day");
  assert(byId["custom-family-day"].css!.includes("ether-season"));
});

Deno.test("no greetings when the owner turns them off", () => {
  fakeEther({});
  const list = buildOccasions({
    style: "whisper", corner: "bottom-right", surfaces: [], greetings: false, viewerChoice: true, collections: true, enabled: new Set(["halloween"]),
    etherBirthday: false, serverBirthday: false, birthdays: [], customize: [], custom: [],
  }, "");
  // Halloween and the always-on Esmail EL BoB's birthday, both silent.
  assertEquals(list.map((o) => o.greeting), ["", ""]);
});

Deno.test("configure points at the row and column that is wrong", () => {
  const errors = validate({
    birthdays: [{ name: "", date: "4/10" }],
    customize: [{ occasion: "christmas", dates: "soon" }, { occasion: "christmas" }],
    custom: [{ name: "Day", dates: "06-01", accent: "green" }],
  });
  assertEquals(Object.keys(errors).sort(), [
    "birthdays.0.date", "birthdays.0.name", "custom.0.accent", "customize.0.dates", "customize.1.occasion",
  ]);
  assertEquals(validate({ birthdays: [{ name: "A", date: "04-10" }] }), {});
});

Deno.test("collections: the schedule shows only what is on, and writes only changes", () => {
  const onNow = (w: any) => w?.holidays?.includes("christmas");
  const { upserts } = fakeEther({ christian_list: ["christmas", "easter"] }, onNow);
  handle({ method: "POST", path: "/ether/job/collections" });
  const names = upserts.map((u) => u.id);
  assertEquals(names, ["seasonal-christmas-movies", "seasonal-christmas-tv"]);
  assertEquals(upserts[0].browseInApps, true);
  assertEquals(upserts[0].sources, [{ kind: "tmdbKeyword", id: 207317, label: "christmas" }]);
  assertEquals(upserts[0].match, "any");
  assertEquals(upserts[1].mediaType, "show");
  handle({ method: "POST", path: "/ether/job/collections" });
  assertEquals(upserts.length, 2, "unchanged collections are not rewritten");
});

Deno.test("collections: the button builds every pair, hidden outside its dates", () => {
  const { upserts } = fakeEther({}, () => false);
  const res = handle({ method: "POST", path: "/ether/action/syncCollections" });
  assertEquals(res.status, 200);
  assert(upserts.length > 30);
  assert(upserts.every((u) => u.browseInApps === false));
  assert(upserts.some((u) => u.id === "seasonal-ramadan-movies"));
});

Deno.test("ornaments sit in the chosen corner, not over the page under the header", () => {
  for (const id of ["hanukkah", "ramadan", "eid-al-fitr", "mid-autumn", "diwali", "lunar-new-year", "new-year"]) {
    const corner = decorations[id].css("touch", "bottom-right");
    assert(!corner.includes("top: calc(var(--season-top, 0px) +"), `${id} still hangs under the header`);
    assert(corner.includes("bottom:"), `${id} has no bottom position`);
    assert(decorations[id].css("touch", "bottom-left").includes("left: clamp("), `${id} ignores bottom-left`);
    assert(decorations[id].css("touch", "top-right").includes("var(--season-top"), `${id} ignores top-right`);
  }
});

Deno.test("collections: no empty TV collections, pinned ids, and your own keywords", () => {
  const { upserts } = fakeEther({ customize: [{ occasion: "christmas", keyword: "Santa Claus, christmas eve, santa claus" }] }, () => false);
  handle({ method: "POST", path: "/ether/action/syncCollections" });
  const ids = new Set(upserts.map((u) => u.id));
  assert(ids.has("seasonal-hanukkah-movies"));
  assert(!ids.has("seasonal-hanukkah-tv"), "TMDB tags no Hanukkah shows");
  assert(!ids.has("seasonal-nowruz-movies") && !ids.has("seasonal-nowruz-tv"), "TMDB tags nothing for Nowruz");
  const vesak = upserts.find((u) => u.id === "seasonal-vesak-movies")!;
  assertEquals((vesak.sources as any[]).map((s) => s.id), [384678, 5722]);
  const christmas = upserts.find((u) => u.id === "seasonal-christmas-tv")!;
  assertEquals(christmas.sources, [{ kind: "tmdbKeyword", label: "santa claus" }, { kind: "tmdbKeyword", label: "christmas eve" }]);
  for (const u of upserts) assert((u.sources as any[]).length > 0, `${u.id} has no keywords`);
});

Deno.test("Esmail EL BoB's birthday is always on and locked", () => {
  // Every group and birthday switched off: the mascot's birthday stays.
  fakeEther({
    seasons_on: false, christian_on: false, jewish_on: false, islamic_on: false, asian_on: false, world_on: false,
    etherBirthday: false, serverBirthday: false, mascotBirthday: false,
    customize: [{ occasion: "esmail-el-bob-birthday", name: "Nope", dates: "01-01" }],
  });
  const res = handle({ method: "GET", path: "/ether/seasons", query: {} });
  const body = res.body as { occasions: { id: string; name: string; when: unknown; locked?: boolean; priority: number }[] };
  assertEquals(body.occasions.map((o) => o.id), ["esmail-el-bob-birthday"]);
  const [mascot] = body.occasions;
  assertEquals(mascot.name, "Esmail EL BoB's birthday");
  assertEquals(mascot.when, { dates: [{ from: "04-10", to: "04-10", yearly: true }] });
  assertEquals(mascot.locked, true);
  assert(mascot.priority < 100, "a person's own birthday still wins on the same day");

  // The owner sees the switch, but cannot change it.
  const schema = JSON.parse(Deno.readTextFileSync(new URL("../../seasonal-themes/settings.schema.json", import.meta.url)));
  const field = schema.groups.flatMap((g: { fields: Record<string, unknown>[] }) => g.fields).find((f: Record<string, unknown>) => f.key === "mascotBirthday");
  assertEquals(field, { key: "mascotBirthday", kind: "bool", label: "$t:mascot_birthday", hint: "$t:mascot_birthday_hint", default: true, disabled: true });
});
