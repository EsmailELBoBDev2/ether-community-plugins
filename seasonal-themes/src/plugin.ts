// Seasonal Themes: decorations, greetings and seasonal collections.
//
// Ether reads GET /ether/seasons (contributes.seasons) and draws the winning
// occasion on the console, the viewer portal and Jellyfin Web, and greets on
// Silo's sign-in. A schedule keeps a movie and a TV collection per occasion,
// shown in the apps only while the occasion lasts.
import { corners, decorations, type Corner, type Style } from "./decorations.ts";
import { BIRTHDAY_KEYWORDS, categories, ETHER_BIRTHDAY, type Keyword, MASCOT_BIRTHDAY, occasions, PRIORITY, type When } from "./occasions.ts";

declare const ether: any;

type Req = { method: string; path: string; query?: Record<string, string | string[]>; body?: unknown };
type Row = Record<string, unknown>;

type Settings = {
  style: Style;
  corner: Corner;
  surfaces: string[];
  greetings: boolean;
  viewerChoice: boolean;
  collections: boolean;
  enabled: Set<string>;
  etherBirthday: boolean;
  serverBirthday: boolean;
  birthdays: Row[];
  customize: Row[];
  custom: Row[];
};

export type SeasonOccasion = {
  id: string;
  name: string;
  when: When;
  priority: number;
  accent?: string;
  css?: string;
  greeting?: string;
  since?: number;
  viewers?: number[];
  /** Always on: Ether shows it to every viewer and lists it as locked. */
  locked?: boolean;
  /** Plugin-side only (stripped from the route reply): collection keywords. */
  movies?: Keyword[];
  tv?: Keyword[];
};

const ok = (body: unknown) => ({ status: 200, body });
const SURFACES = ["console", "portal", "jellyfin", "silo"];
const HEX = /^#[0-9a-fA-F]{6}$/;

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function rows(v: unknown): Row[] {
  return Array.isArray(v) ? v.filter((r): r is Row => !!r && typeof r === "object" && !Array.isArray(r)) : [];
}

function readSettings(extra?: Record<string, unknown>): Settings {
  let raw: Record<string, unknown> = {};
  try {
    const s = ether.settings.get();
    if (s && typeof s === "object") raw = { ...s };
  } catch {
    raw = {};
  }
  if (extra) raw = { ...raw, ...extra };
  const bool = (k: string, d: boolean) => (typeof raw[k] === "boolean" ? (raw[k] as boolean) : d);
  const style = ["whisper", "touch", "celebrate"].includes(str(raw.style)) ? (str(raw.style) as Style) : "touch";
  const corner = corners.includes(str(raw.corner) as Corner) ? (str(raw.corner) as Corner) : "bottom-right";
  const surfaces = Array.isArray(raw.surfaces) ? raw.surfaces.filter((s) => SURFACES.includes(String(s))).map(String) : SURFACES;
  const enabled = new Set<string>();
  for (const c of categories) {
    if (!bool(`${c.id}_on`, true)) continue;
    const list = raw[`${c.id}_list`];
    const picked = Array.isArray(list) ? list.map(String) : occasions.filter((o) => o.category === c.id).map((o) => o.id);
    for (const id of picked) enabled.add(id);
  }
  return {
    style,
    corner,
    surfaces,
    greetings: bool("greetings", true),
    viewerChoice: bool("viewerChoice", true),
    collections: bool("collections", true),
    enabled,
    etherBirthday: bool("etherBirthday", true),
    serverBirthday: bool("serverBirthday", true),
    birthdays: rows(raw.birthdays),
    customize: rows(raw.customize),
    custom: rows(raw.custom),
  };
}

const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** "03-17", "12-01 to 12-26", "12-01 - 12-26" → a yearly When; null if bad. */
export function parseDates(text: string): When | null {
  const parts = text.trim().split(/\s*(?:\bto\b|\buntil\b|\.\.|–|—|\s-\s)\s*/i);
  if (parts.length > 2 || !parts.every((p) => MMDD.test(p))) return null;
  const [from, to = from] = parts;
  const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  for (const p of [from, to]) {
    const [m, d] = p.split("-").map(Number);
    if (d > days[m - 1]) return null;
  }
  return { dates: [{ from, to, yearly: true }] };
}

function slug(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "occasion";
}

function look(id: string, s: Settings) {
  const d = decorations[id] ?? decorations["birthday"];
  return { accent: d.accent, css: d.css(s.style, s.corner) };
}

/** "christmas, santa claus" typed in settings: each name is looked up on TMDB. */
export function keywordList(text: string): Keyword[] {
  const seen = new Set<string>();
  const out: Keyword[] = [];
  for (const part of text.split(",")) {
    const name = part.trim().toLowerCase().slice(0, 60);
    if (!name || seen.has(name)) continue;
    seen.add(name);
    out.push({ name });
  }
  return out.slice(0, 8);
}

/** Applies a "Change an occasion" row on top of an occasion. */
function customized(o: SeasonOccasion, s: Settings, key: string): SeasonOccasion {
  const row = s.customize.find((r) => str(r.occasion) === key);
  if (!row) return o;
  const out = { ...o };
  if (str(row.name)) out.name = str(row.name);
  const when = str(row.dates) ? parseDates(str(row.dates)) : null;
  if (when) out.when = when;
  if (HEX.test(str(row.accent))) out.accent = str(row.accent);
  if (str(row.greeting)) out.greeting = str(row.greeting);
  if (str(row.css)) out.css = String(row.css);
  const own = keywordList(str(row.keyword));
  if (own.length) {
    out.movies = own;
    out.tv = own;
  }
  return out;
}

/** Every occasion this server celebrates, with the owner's changes applied. */
export function buildOccasions(s: Settings, installedAt: string, now = new Date()): SeasonOccasion[] {
  const out: SeasonOccasion[] = [];
  for (const o of occasions) {
    if (!s.enabled.has(o.id)) continue;
    out.push(customized({ id: o.id, name: o.name, when: o.when, priority: o.priority, ...look(o.look ?? o.id, s), greeting: o.greeting, movies: o.movies, tv: o.tv }, s, o.id));
  }
  const year = now.getFullYear();
  if (s.etherBirthday && year > ETHER_BIRTHDAY.since) {
    const base = look("ether-birthday", s);
    out.push(customized({
      id: "ether-birthday", name: "Ether's birthday", when: parseDates(ETHER_BIRTHDAY.date)!, priority: PRIORITY.ether,
      ...base, greeting: "Happy {ordinal} birthday, Ether!", since: ETHER_BIRTHDAY.since, movies: BIRTHDAY_KEYWORDS, tv: BIRTHDAY_KEYWORDS,
    }, s, "ether-birthday"));
  }
  // Always on, and not open to "Change an occasion".
  out.push({
    id: MASCOT_BIRTHDAY.id, name: MASCOT_BIRTHDAY.name, when: parseDates(MASCOT_BIRTHDAY.date)!, priority: PRIORITY.mascot,
    ...look(MASCOT_BIRTHDAY.id, s), greeting: MASCOT_BIRTHDAY.greeting, locked: true, movies: BIRTHDAY_KEYWORDS, tv: BIRTHDAY_KEYWORDS,
  });
  const installed = /^(\d{4})-(\d{2}-\d{2})$/.exec(installedAt);
  if (s.serverBirthday && installed && year > Number(installed[1])) {
    out.push(customized({
      id: "server-birthday", name: "Server birthday", when: parseDates(installed[2])!, priority: PRIORITY.server,
      ...look("server-birthday", s), greeting: "This server turns {years} today. Happy birthday!",
      since: Number(installed[1]), movies: BIRTHDAY_KEYWORDS, tv: BIRTHDAY_KEYWORDS,
    }, s, "server-birthday"));
  }
  s.birthdays.forEach((r, i) => {
    const name = str(r.name);
    const when = parseDates(str(r.date));
    if (!name || !when) return;
    const viewer = Number(r.viewer);
    const person = customized({
      id: `birthday-${i + 1}`, name: `${name}'s birthday`, when, priority: PRIORITY.person,
      ...look("birthday", s), greeting: `Happy birthday, ${name}!`, movies: BIRTHDAY_KEYWORDS, tv: BIRTHDAY_KEYWORDS,
    }, s, "birthday");
    person.name = `${name}'s birthday`;
    person.when = when;
    if (str(r.greeting)) person.greeting = str(r.greeting);
    if (Number.isInteger(viewer) && viewer > 0) person.viewers = [viewer];
    out.push(person);
  });
  const used = new Set<string>();
  s.custom.forEach((r) => {
    const name = str(r.name);
    const when = parseDates(str(r.dates));
    if (!name || !when) return;
    let id = `custom-${slug(name)}`;
    while (used.has(id)) id += "-x";
    used.add(id);
    const base = look(str(r.look) || "birthday", s);
    out.push({
      id, name, when, priority: PRIORITY.custom,
      accent: HEX.test(str(r.accent)) ? str(r.accent) : base.accent,
      css: str(r.css) ? String(r.css) : base.css,
      greeting: str(r.greeting) || `Happy ${name}!`,
      movies: keywordList(str(r.keyword)),
      tv: keywordList(str(r.keyword)),
    });
  });
  if (!s.greetings) for (const o of out) o.greeting = "";
  return out;
}

function query(req: Req, key: string): string {
  const v = req.query?.[key];
  return Array.isArray(v) ? String(v[0] ?? "") : String(v ?? "");
}

function seasonsReply(req: Req) {
  const s = readSettings();
  const list = buildOccasions(s, query(req, "installedAt"));
  return {
    surfaces: s.surfaces,
    // Ether lets each viewer switch themes off for themselves when this is on.
    viewerChoice: s.viewerChoice,
    occasions: list.map(({ movies: _m, tv: _t, ...o }) => o),
  };
}

// ---- Settings validation -------------------------------------------------

export function validate(raw: Record<string, unknown>): Record<string, string> {
  const errors: Record<string, string> = {};
  rows(raw.birthdays).forEach((r, i) => {
    if (!str(r.name)) errors[`birthdays.${i}.name`] = "Add a name.";
    if (!parseDates(str(r.date)) || str(r.date).length !== 5) errors[`birthdays.${i}.date`] = "Use month-day, like 04-10.";
  });
  const seen = new Set<string>();
  rows(raw.customize).forEach((r, i) => {
    const id = str(r.occasion);
    if (!id) errors[`customize.${i}.occasion`] = "Pick an occasion.";
    else if (seen.has(id)) errors[`customize.${i}.occasion`] = "This occasion is already changed above.";
    seen.add(id);
    if (str(r.dates) && !parseDates(str(r.dates))) errors[`customize.${i}.dates`] = "Use 03-17 or 12-01 to 12-26.";
    if (str(r.accent) && !HEX.test(str(r.accent))) errors[`customize.${i}.accent`] = "Use a colour like #e3424f.";
  });
  rows(raw.custom).forEach((r, i) => {
    if (!str(r.name)) errors[`custom.${i}.name`] = "Add a name.";
    if (!parseDates(str(r.dates))) errors[`custom.${i}.dates`] = "Use 03-17 or 12-01 to 12-26.";
    if (str(r.accent) && !HEX.test(str(r.accent))) errors[`custom.${i}.accent`] = "Use a colour like #e3424f.";
  });
  return errors;
}

// ---- Collections ---------------------------------------------------------

function isActive(when: When): boolean {
  try {
    return Boolean(ether.calendar.active(when));
  } catch {
    return false;
  }
}

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
}

type CollectionPlan = { key: string; name: string; movies: Keyword[]; tv: Keyword[]; accent?: string; active: boolean };

/** One movie and one TV collection per occasion; birthdays share one pair. */
export function collectionPlans(list: SeasonOccasion[], active: (w: When) => boolean): CollectionPlan[] {
  const plans = new Map<string, CollectionPlan>();
  for (const o of list) {
    if (!o.movies?.length && !o.tv?.length) continue;
    const birthday = o.id.startsWith("birthday-") || o.id === "ether-birthday" || o.id === "server-birthday" || o.id === MASCOT_BIRTHDAY.id;
    const key = birthday ? "birthday" : o.id;
    const prev = plans.get(key);
    const on = active(o.when);
    if (prev) {
      prev.active = prev.active || on;
      continue;
    }
    plans.set(key, { key, name: birthday ? "Birthday" : o.name, movies: o.movies ?? [], tv: o.tv ?? [], accent: o.accent, active: on });
  }
  return [...plans.values()];
}

const keywordsOf = (plan: CollectionPlan, media: "movie" | "show") => (media === "movie" ? plan.movies : plan.tv);

function upsert(plan: CollectionPlan, media: "movie" | "show", show: boolean): boolean {
  const id = `seasonal-${plan.key}-${media === "movie" ? "movies" : "tv"}`;
  const keywords = keywordsOf(plan, media);
  const spec = {
    id,
    name: `${plan.name} ${media === "movie" ? "movies" : "TV"}`,
    description: `Seasonal Themes: titles tagged ${keywords.map((k) => `"${k.name}"`).join(" or ")} on TMDB. Apps show it only while ${plan.name} lasts.`,
    mediaType: media,
    sources: keywords.map((k) => (k.id ? { kind: "tmdbKeyword", id: k.id, label: k.name } : { kind: "tmdbKeyword", label: k.name })),
    match: "any",
    rules: [],
    exclude: [],
    sort: "popularity",
    sortDesc: true,
    limit: 60,
    refresh: plan.active ? "daily" : "weekly",
    artwork: { mode: "auto", ...(plan.accent ? { accent: plan.accent } : {}) },
    browseInApps: show,
  };
  const digest = hash(JSON.stringify(spec));
  const kvKey = `collection:${id}`;
  let last: string | null = null;
  try {
    last = ether.kv.get(kvKey);
  } catch {
    last = null;
  }
  if (last === digest) return false;
  ether.collections.upsert(spec);
  try {
    ether.kv.put(kvKey, digest);
  } catch {
    // The next pass writes it again; harmless.
  }
  return true;
}

/**
 * Keeps the collections in step. `all` builds every occasion's pair (the
 * page button); the schedule only creates the ones that are on now and
 * updates the ones that already exist.
 */
function syncCollections(all: boolean): { changed: number; total: number } {
  const s = readSettings();
  const plans = collectionPlans(buildOccasions(s, kvInstalledAt()), isActive);
  let changed = 0, total = 0;
  for (const plan of plans) {
    for (const media of ["movie", "show"] as const) {
      if (!keywordsOf(plan, media).length) continue;
      total++;
      const id = `seasonal-${plan.key}-${media === "movie" ? "movies" : "tv"}`;
      let exists = false;
      try {
        exists = ether.kv.get(`collection:${id}`) != null;
      } catch {
        exists = false;
      }
      if (!all && !exists && !(plan.active && s.collections)) continue;
      if (upsert(plan, media, s.collections && plan.active)) changed++;
    }
  }
  return { changed, total };
}

// The schedule has no installedAt query; remember the last one Ether sent.
function kvInstalledAt(): string {
  try {
    return ether.kv.get("installedAt") ?? "";
  } catch {
    return "";
  }
}

function rememberInstalledAt(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
  try {
    if (ether.kv.get("installedAt") !== v) ether.kv.put("installedAt", v);
  } catch {
    // Read-only paths cannot write; the next allowed call does.
  }
}

// ---- Page ----------------------------------------------------------------

function statusPage() {
  const s = readSettings();
  const list = buildOccasions(s, kvInstalledAt());
  const today = list.filter((o) => isActive(o.when)).sort((a, b) => b.priority - a.priority)[0];
  return {
    title: "Seasonal Themes",
    spec: {
      specVersion: 1,
      layout: "detail",
      header: [{ kind: "page-header", title: { $: "title" }, description: { $: "subtitle" } }],
      body: [
        { kind: "stat-tile", iconKey: "calendar", accent: "primary", label: "$t:page_today", value: { $: "today" } },
        { kind: "stat-tile", iconKey: "sparkles", accent: "primary", label: "$t:page_enabled", value: { $: "count" } },
        {
          kind: "panel",
          title: "$t:page_manage",
          blocks: [
            { kind: "text", content: "$t:page_sync_hint" },
            { kind: "widget", widget: "ether.actionButton", props: { label: "$t:page_sync", action: "syncCollections" } },
          ],
        },
      ],
    },
    data: {
      title: "Seasonal Themes",
      subtitle: "Holidays and birthdays decorate Ether, greet your viewers and bring their own collections.",
      today: today ? today.name : "No occasion today",
      count: String(list.length),
    },
  };
}

export function handle(req: Req) {
  try {
    if (req.path === "/ether/seasons") {
      rememberInstalledAt(query(req, "installedAt"));
      return ok(seasonsReply(req));
    }
    if (req.path === "/ether/configure") {
      const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
      return ok({ errors: validate(body) });
    }
    if (req.path === "/ether/health") return ok({ status: "ok" });
    if (req.path === "/ether/test") {
      const n = buildOccasions(readSettings(), kvInstalledAt()).length;
      return ok({ ok: true, message: `${n} occasions switched on.` });
    }
    if (req.path === "/ether/job/collections") return ok(syncCollections(false));
    if (req.path === "/ether/action/syncCollections") {
      const r = syncCollections(true);
      return ok({ toast: `Seasonal collections are up to date (${r.changed} changed).`, refresh: true });
    }
    if (req.path === "/ether/view/status") return ok(statusPage());
    return { status: 404, body: { error: { code: "not_found", message: "Route not found." } } };
  } catch (e) {
    return { status: 500, body: { error: { code: "internal", message: String((e as Error)?.message ?? e) } } };
  }
}

(globalThis as any).handle = handle;
