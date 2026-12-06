// The occasions Seasonal Themes knows, grouped the way the settings show
// them. Dates use Ether's calendar: `holiday` ids are computed by Ether
// (lunar and moving feasts included); `dates` are yearly MM-DD ranges.

export type When = {
  holidays?: string[];
  dates?: { from: string; to: string; yearly?: boolean }[];
};

export type Category = "seasons" | "christian" | "jewish" | "islamic" | "asian" | "world";

export type Occasion = {
  id: string;
  name: string;
  category: Category;
  when: When;
  /** Higher wins when two overlap; short feasts beat month-long seasons. */
  priority: number;
  greeting: string;
  /** TMDB keyword the movie and TV collections are built from. */
  keyword: string;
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
  { id: "new-year", name: "New Year", category: "seasons", when: holiday("new-year"), priority: 30, greeting: "Happy New Year!", keyword: "new year's eve" },
  { id: "valentines", name: "Valentine's Day", category: "seasons", when: holiday("valentines"), priority: 20, greeting: "Happy Valentine's Day!", keyword: "valentine's day" },
  { id: "st-patricks", name: "St Patrick's day", category: "seasons", when: yearly("03-15", "03-17"), priority: 20, greeting: "Happy St Patrick's Day!", keyword: "st. patrick's day" },
  { id: "carnival", name: "Carnival", category: "seasons", when: holiday("carnival"), priority: 20, greeting: "Happy Carnival!", keyword: "carnival" },
  { id: "halloween", name: "Halloween", category: "seasons", when: holiday("halloween"), priority: 10, greeting: "Happy Halloween!", keyword: "halloween" },
  { id: "thanksgiving-us", name: "Thanksgiving (US)", category: "seasons", when: holiday("thanksgiving-us"), priority: 20, greeting: "Happy Thanksgiving!", keyword: "thanksgiving" },
  { id: "thanksgiving-ca", name: "Thanksgiving (Canada)", category: "seasons", when: holiday("thanksgiving-ca"), priority: 20, greeting: "Happy Thanksgiving!", keyword: "thanksgiving" },

  { id: "christmas", name: "Christmas", category: "christian", when: holiday("christmas"), priority: 10, greeting: "Merry Christmas!", keyword: "christmas" },
  { id: "easter", name: "Easter", category: "christian", when: holiday("easter"), priority: 20, greeting: "Happy Easter!", keyword: "easter" },
  { id: "easter-orthodox", name: "Orthodox Easter", category: "christian", when: holiday("easter-orthodox"), priority: 20, greeting: "Happy Easter!", keyword: "easter" },

  { id: "hanukkah", name: "Hanukkah", category: "jewish", when: holiday("hanukkah"), priority: 20, greeting: "Happy Hanukkah!", keyword: "hanukkah" },
  { id: "passover", name: "Passover", category: "jewish", when: holiday("passover"), priority: 20, greeting: "Happy Passover!", keyword: "passover" },
  { id: "rosh-hashanah", name: "Rosh Hashanah", category: "jewish", when: holiday("rosh-hashanah"), priority: 20, greeting: "Shana tova!", keyword: "rosh hashanah" },

  { id: "ramadan", name: "Ramadan", category: "islamic", when: holiday("ramadan"), priority: 10, greeting: "Ramadan Kareem!", keyword: "ramadan" },
  { id: "eid-al-fitr", name: "Eid al-Fitr", category: "islamic", when: holiday("eid-al-fitr"), priority: 20, greeting: "Eid Mubarak!", keyword: "eid" },
  { id: "eid-al-adha", name: "Eid al-Adha", category: "islamic", when: holiday("eid-al-adha"), priority: 20, greeting: "Eid Mubarak!", keyword: "hajj" },

  { id: "lunar-new-year", name: "Lunar new year", category: "asian", when: holiday("lunar-new-year"), priority: 20, greeting: "Happy Lunar New Year!", keyword: "chinese new year" },
  { id: "mid-autumn", name: "Mid-Autumn Festival", category: "asian", when: holiday("mid-autumn"), priority: 20, greeting: "Happy Mid-Autumn Festival!", keyword: "mid-autumn festival" },
  { id: "diwali", name: "Diwali", category: "asian", when: holiday("diwali"), priority: 20, greeting: "Happy Diwali!", keyword: "diwali" },
  { id: "holi", name: "Holi", category: "asian", when: holiday("holi"), priority: 20, greeting: "Happy Holi!", keyword: "holi" },
  { id: "vesak", name: "Vesak", category: "asian", when: holiday("vesak"), priority: 20, greeting: "Happy Vesak!", keyword: "buddhism" },

  { id: "dia-de-muertos", name: "Día de Muertos", category: "world", when: holiday("dia-de-muertos"), priority: 20, greeting: "Feliz Día de Muertos!", keyword: "day of the dead" },
  { id: "nowruz", name: "Nowruz", category: "world", when: holiday("nowruz"), priority: 20, greeting: "Happy Nowruz!", keyword: "nowruz" },
];

/** Ether's first commit: 19 October 2026. */
export const ETHER_BIRTHDAY = { date: "10-19", since: 2026 };

export const PRIORITY = { person: 100, ether: 90, server: 80, custom: 40 };
