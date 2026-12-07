// The occasions Seasonal Themes knows, grouped the way the settings show
// them. Dates use Ether's calendar: `holiday` ids are computed by Ether
// (lunar and moving feasts included); `dates` are yearly MM-DD ranges.

export type When = {
  holidays?: string[];
  dates?: { from: string; to: string; yearly?: boolean }[];
};

/** A TMDB keyword; the id pins it, so a search never picks a lookalike. */
export type Keyword = { id?: number; name: string };
export const kw = (id: number, name: string): Keyword => ({ id, name });

export type Category = "seasons" | "christian" | "jewish" | "islamic" | "asian" | "world";

export type Occasion = {
  id: string;
  name: string;
  category: Category;
  when: When;
  /** Higher wins when two overlap; short feasts beat month-long seasons. */
  priority: number;
  greeting: string;
  /** TMDB keywords of the movie collection; empty means no movie collection. */
  movies: Keyword[];
  /** TMDB keywords of the TV collection; empty where TMDB tags no shows for it. */
  tv: Keyword[];
  /** Decoration id in decorations.ts (defaults to id). */
  look?: string;
};

const holiday = (id: string): When => ({ holidays: [id] });
const yearly = (from: string, to = from): When => ({ dates: [{ from, to, yearly: true }] });

export const categories: { id: Category; title: string; hint: string }[] = [
  { id: "seasons", title: "Seasons and fun days", hint: "Fun days through the year, like New Year, Valentine's and Halloween." },
  { id: "christian", title: "Christian holidays", hint: "Days of the Christian year, like Christmas and Easter." },
  { id: "jewish", title: "Jewish holidays", hint: "Days of the Jewish year, like Hanukkah, Passover and Rosh Hashanah." },
  { id: "islamic", title: "Islamic holidays", hint: "Days of the Islamic year: Ramadan and both Eids." },
  { id: "asian", title: "Asian festivals", hint: "Festivals celebrated across Asia, such as Lunar New Year and Diwali." },
  { id: "world", title: "Around the world", hint: "Celebrations from other places, such as Día de Muertos and Nowruz." },
];

export const occasions: Occasion[] = [
  { id: "new-year", name: "New Year", category: "seasons", when: holiday("new-year"), priority: 30, greeting: "Happy New Year!", movies: [kw(613, "new year's eve")], tv: [kw(613, "new year's eve")] },
  { id: "valentines", name: "Valentine's Day", category: "seasons", when: holiday("valentines"), priority: 20, greeting: "Happy Valentine's Day!", movies: [kw(160404, "valentine's day")], tv: [kw(160404, "valentine's day")] },
  { id: "st-patricks", name: "St Patrick's day", category: "seasons", when: yearly("03-15", "03-17"), priority: 20, greeting: "Happy St Patrick's Day!", movies: [kw(209352, "st. patrick's day"), kw(10310, "leprechaun")], tv: [] },
  { id: "carnival", name: "Carnival", category: "seasons", when: holiday("carnival"), priority: 20, greeting: "Happy Carnival!", movies: [kw(3473, "carnival")], tv: [kw(3473, "carnival")] },
  { id: "halloween", name: "Halloween", category: "seasons", when: holiday("halloween"), priority: 10, greeting: "Happy Halloween!", movies: [kw(3335, "halloween")], tv: [kw(3335, "halloween")] },
  { id: "thanksgiving-us", name: "Thanksgiving (US)", category: "seasons", when: holiday("thanksgiving-us"), priority: 20, greeting: "Happy Thanksgiving!", movies: [kw(4543, "thanksgiving")], tv: [kw(4543, "thanksgiving")] },
  { id: "thanksgiving-ca", name: "Thanksgiving (Canada)", category: "seasons", when: holiday("thanksgiving-ca"), priority: 20, greeting: "Happy Thanksgiving!", movies: [kw(4543, "thanksgiving")], tv: [kw(4543, "thanksgiving")] },

  { id: "christmas", name: "Christmas", category: "christian", when: holiday("christmas"), priority: 10, greeting: "Merry Christmas!", movies: [kw(207317, "christmas")], tv: [kw(207317, "christmas")] },
  { id: "easter", name: "Easter", category: "christian", when: holiday("easter"), priority: 20, greeting: "Happy Easter!", movies: [kw(9921, "easter")], tv: [kw(9921, "easter")] },
  { id: "easter-orthodox", name: "Orthodox Easter", category: "christian", when: holiday("easter-orthodox"), priority: 20, greeting: "Happy Easter!", movies: [kw(9921, "easter")], tv: [kw(9921, "easter")] },

  { id: "hanukkah", name: "Hanukkah", category: "jewish", when: holiday("hanukkah"), priority: 20, greeting: "Happy Hanukkah!", movies: [kw(7328, "hanukkah"), kw(272884, "chanukah")], tv: [] },
  { id: "passover", name: "Passover", category: "jewish", when: holiday("passover"), priority: 20, greeting: "Happy Passover!", movies: [kw(194195, "passover"), kw(380872, "seder")], tv: [] },
  { id: "rosh-hashanah", name: "Rosh Hashanah", category: "jewish", when: holiday("rosh-hashanah"), priority: 20, greeting: "Shana tova!", movies: [kw(209053, "rosh hashanah"), kw(361469, "yom kippur"), kw(297738, "sukkot")], tv: [] },

  { id: "ramadan", name: "Ramadan", category: "islamic", when: holiday("ramadan"), priority: 10, greeting: "Ramadan Kareem!", movies: [kw(297545, "ramadan")], tv: [kw(297545, "ramadan")] },
  { id: "eid-al-fitr", name: "Eid al-Fitr", category: "islamic", when: holiday("eid-al-fitr"), priority: 20, greeting: "Eid Mubarak!", movies: [kw(335160, "eid al-fitr"), kw(298810, "eid"), kw(298809, "eid mubarak")], tv: [] },
  { id: "eid-al-adha", name: "Eid al-Adha", category: "islamic", when: holiday("eid-al-adha"), priority: 20, greeting: "Eid Mubarak!", movies: [kw(280047, "eid al-adha"), kw(230253, "hajj"), kw(230252, "mecca")], tv: [] },

  { id: "lunar-new-year", name: "Lunar new year", category: "asian", when: holiday("lunar-new-year"), priority: 20, greeting: "Happy Lunar New Year!", movies: [kw(250496, "chinese new year"), kw(356063, "lunar new year"), kw(373453, "spring festival")], tv: [kw(250496, "chinese new year"), kw(356063, "lunar new year"), kw(373453, "spring festival")] },
  { id: "mid-autumn", name: "Mid-Autumn Festival", category: "asian", when: holiday("mid-autumn"), priority: 20, greeting: "Happy Mid-Autumn Festival!", movies: [kw(367813, "moon festival"), kw(206911, "moon cakes")], tv: [] },
  { id: "diwali", name: "Diwali", category: "asian", when: holiday("diwali"), priority: 20, greeting: "Happy Diwali!", movies: [kw(289363, "diwali"), kw(373142, "diwali festival")], tv: [] },
  { id: "holi", name: "Holi", category: "asian", when: holiday("holi"), priority: 20, greeting: "Happy Holi!", movies: [kw(382845, "holi"), kw(279515, "festival of colors")], tv: [] },
  { id: "vesak", name: "Vesak", category: "asian", when: holiday("vesak"), priority: 20, greeting: "Happy Vesak!", movies: [kw(384678, "siddhartha gautama"), kw(5722, "buddha")], tv: [kw(384678, "siddhartha gautama"), kw(5722, "buddha")] },

  { id: "dia-de-muertos", name: "Día de Muertos", category: "world", when: holiday("dia-de-muertos"), priority: 20, greeting: "Feliz Día de Muertos!", movies: [kw(209789, "day of the dead"), kw(322048, "dia de los muertos")], tv: [] },
  { id: "nowruz", name: "Nowruz", category: "world", when: holiday("nowruz"), priority: 20, greeting: "Happy Nowruz!", movies: [], tv: [] },
];

/** Ether's first commit: 19 October 2026. */
export const ETHER_BIRTHDAY = { date: "10-19", since: 2026 };

/**
 * Esmail EL BoB, the mascot of Ether's Discord server, celebrates on
 * 10 April. It is always on: neither the owner nor a viewer can switch it off.
 */
export const MASCOT_BIRTHDAY = { id: "esmail-el-bob-birthday", date: "04-10", name: "Esmail EL BoB's birthday", greeting: "Happy birthday, Esmail EL BoB!" };

/** Birthdays share one collection pair. */
export const BIRTHDAY_KEYWORDS = [kw(1421, "birthday")];

export const PRIORITY = { person: 100, mascot: 95, ether: 90, server: 80, custom: 40 };
