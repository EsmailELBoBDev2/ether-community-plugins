// Titles that sexualise minors never enter the library: not from a sync, a
// search, a pasted link or id, and not from what an earlier version stored.
// This is not a setting.

// BARRED_RULES names this version of the rules in the sync cursor. Raise it
// when they change, so the next sync removes stored titles they now bar.
export const BARRED_RULES = "|b1";

const BARRED_WORDS =
  /(^|[^\p{L}\p{N}])(loli(s|con)?|shota(s|con|kon)?|toddler ?con|under ?aged?|pre ?teens?|jail ?bait)(?=$|[^\p{L}\p{N}])|ロリ|ショタ/iu;

function plain(s: unknown): string {
  return typeof s === "string" ? s.normalize("NFKC").replace(/[-_.]+/g, " ") : "";
}

function names(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list.map((t) => (typeof t === "string" ? t : typeof t?.name === "string" ? t.name : "")).filter(Boolean);
}

export function barredText(...texts: unknown[]): boolean {
  return texts.some((t) => BARRED_WORDS.test(plain(t)));
}

// barredRecord checks a ThePornDB record, or a title Ether stored from one.
export function barredRecord(rec: any): boolean {
  if (!rec || typeof rec !== "object") return false;
  const tags = [...names(rec.tags), ...names(rec.fields?.tags)];
  if (tags.some((t) => plain(t).trim().toLowerCase() === "lolita")) return true;
  return barredText(rec.title, rec.description, rec.summary, ...tags, ...names(rec.aliases), ...names(rec.hints?.aliases));
}

const ADULT_CAST = "primarily adult cast";
const MINOR_TAGS = new Set([
  "primarily child cast",
  "primarily teen cast",
  "age regression",
  "coming of age",
  "kids",
  "school",
  "school club",
  "boarding school",
]);
const MINOR_WORDS =
  /\b(minors?|child(ren)?|kids?|(little|young) (girl|boy|sister|brother)s?|school ?(girl|boy)s?|((elementary|primary|grade|middle|junior high|high) ?)?school|teen(s|age|aged|agers?)?)\b|\b(1[0-7]|[1-9]) years? old\b/i;

// barredAnime checks an AniList title. AniList no longer publishes its "Loli"
// and "Shota" tags, so their absence says nothing: a title is kept only when
// AniList marks its cast as adult and nothing else about it points to minors.
export function barredAnime(m: any): boolean {
  const tags = names(m?.tags).map((t) => t.trim().toLowerCase());
  if (!tags.includes(ADULT_CAST) || tags.some((t) => MINOR_TAGS.has(t))) return true;
  const texts = [m?.title?.romaji, m?.title?.english, m?.title?.native, m?.description, ...names(m?.synonyms), ...tags];
  return barredText(...texts) || texts.some((t) => MINOR_WORDS.test(plain(t)));
}
