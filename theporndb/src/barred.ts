// Titles that sexualise minors never enter the library: not from a sync, a
// search, a pasted link or id, and not from what an earlier version stored.
// This is not a setting.

// BARRED_RULES names this version of the rules in the sync cursor. Raise it
// when they change, so the next sync removes stored titles they now bar.
export const BARRED_RULES = "|b4";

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

// "Lolita" is a theme, but also a performer's name. The name of someone the
// title credits is let through; every other use bars it.
const LOLITA = /(^|[^\p{L}\p{N}])lolita/u;
const LOLITA_NAME = /(^|[^\p{L}\p{N}])lolita(?=$|[^\p{L}\p{N}])/gu;

function lolitaTheme(credited: string[], texts: unknown[]): boolean {
  const cast = credited.map((n) => plain(n).trim().toLowerCase()).filter((n) => LOLITA.test(n));
  return texts.some((t) => {
    let s = plain(t).toLowerCase();
    if (cast.length > 0) {
      for (const name of cast) s = s.split(name).join(" ");
      s = s.replace(LOLITA_NAME, "$1");
    }
    return LOLITA.test(s);
  });
}

// Titles these rules bar that ThePornDB's word search does not return: often
// only a tag or the description says so. The removal names them outright.
export const BARRED_IDS = [
  "jav_06d5d968-cf02-44d7-aea6-c1d772929098",
  "jav_101d5cfb-7142-455e-918b-cbbc819b0114",
  "jav_2952a00f-2e8b-49a8-a4f9-f03ac78fea89",
  "jav_2c3c15f4-6b64-4696-8eec-f68b985063f1",
  "jav_323d31a1-a53a-477e-9817-8115a4143ee1",
  "jav_37a8343d-d84c-4f56-9cd7-40caaffbf697",
  "jav_37bb855d-eca9-4471-8e12-3ce16f0dc528",
  "jav_38dd8b1b-bdd3-4a8e-b11b-3053f5d105bc",
  "jav_3f2d5252-f9be-4601-bb44-bc5df0772cef",
  "jav_48ecf344-3c1d-4a41-9f41-911ff0591902",
  "jav_5144959b-f413-458d-9b83-1beac371675d",
  "jav_68183fd9-e273-4192-bcee-a50e3b13c712",
  "jav_6a503293-53cc-4083-a3b4-d930ad63f697",
  "jav_6b5f9951-ed9a-470f-90ab-9d5b2d5255f2",
  "jav_7a13f757-fb98-4a12-b65e-2992dcb452d5",
  "jav_91465629-be13-45cf-8ae0-a61463c6e8c1",
  "jav_956914aa-2d69-47cc-a13f-bf7faa574de0",
  "jav_9a44c28c-ac80-4a14-8485-a7a0e7c8a6b9",
  "jav_a92c1d1f-6619-4c0a-9070-6d6de9cea62a",
  "jav_cf433673-7d80-4d02-a857-e9faf21c8368",
  "jav_d016202c-8b2c-4d69-8a02-85fea0531bba",
  "jav_d8a54004-831e-49fc-bd6b-731e7d11e9f2",
  "jav_f79a7df3-7134-4306-a302-fc8dae5bb0e3",
  "movie_0d12c822-869c-47e9-a9c9-f19e4f9f566c",
  "movie_5192c8a8-9138-4c40-b718-dfc26288827e",
  "movie_679e9fed-893b-40cb-a9c9-8ffac2669ad2",
  "movie_716c9ae8-2dd9-47f9-859f-dd497c00c8df",
  "movie_7c8d3102-cb66-4251-931f-f89a8ea6434a",
  "movie_ab238c0a-0aa4-488b-8600-b5d2461b37fa",
  "movie_ba0f9658-04a5-46c4-8743-7524e8a5be04",
  "movie_e26418b2-8447-46c7-98a6-8564cd526266",
  "movie_f4de7100-8283-4056-b02d-9d321766e8fb",
  "scene_27574c1a-b98e-41ec-9298-2743d1c3b079",
  "scene_3d11e625-9c01-494b-b884-78c12733ff36",
];
const BARRED_UUIDS = new Set(BARRED_IDS.map((id) => id.slice(id.indexOf("_") + 1)));

function barredUuid(id: unknown): boolean {
  return typeof id === "string" && BARRED_UUIDS.has(id.replace(/^(scene|movie|jav)_/, "").toLowerCase());
}

// barredRecord checks a ThePornDB record, or a title Ether stored from one.
export function barredRecord(rec: any): boolean {
  if (!rec || typeof rec !== "object") return false;
  if ([rec.id, rec._id, rec.uuid].some(barredUuid)) return true;
  const tags = [...names(rec.tags), ...names(rec.fields?.tags)];
  if (tags.some((t) => plain(t).trim().toLowerCase() === "lolita")) return true;
  const texts = [rec.title, rec.description, rec.summary, ...tags, ...names(rec.aliases), ...names(rec.hints?.aliases)];
  const cast = [...names(rec.performers), ...names(rec.fields?.performers), ...names(rec.hints?.performers)];
  return barredText(...texts) || lolitaTheme(cast, texts);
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
