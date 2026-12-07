// deno run -A tools/schema.ts
// Writes settings.schema.json and i18n/en.json from src/occasions.ts so the
// settings always list exactly the occasions the plugin knows.
import { categories, occasions } from "../src/occasions.ts";
import { corners, decorationIds } from "../src/decorations.ts";

const strings: Record<string, string> = {
  name: "Seasonal Themes",
  summary: "Decorations, greetings and seasonal collections for holidays and birthdays.",
  page_label: "Seasonal Themes",
  page_today: "Today",
  page_nothing: "No occasion today",
  page_enabled: "Occasions switched on",
  page_collections: "Seasonal collections",
  page_manage: "Collections",
  page_sync: "Build collections now",
  page_sync_hint: "A movie and a TV collection per occasion, shown in apps only while it lasts.",

  group_general: "General",
  group_general_desc: "How the decorations look and where they appear.",
  style: "Decoration style",
  style_hint: "Touch adds a light ornament and a little motion; Whisper is a thin line; Celebrate shows more.",
  style_whisper: "Whisper",
  style_touch: "Touch",
  style_celebrate: "Celebrate",
  corner: "Ornament position",
  corner_hint: "Where the menorah, lantern or moon sits; snow, stars and lights stay along the top.",
  corner_bottom_right: "Bottom right corner",
  corner_bottom_left: "Bottom left corner",
  corner_top_right: "Top right, under the header",
  surfaces: "Show decorations on",
  surfaces_hint: "Emby, Plex and Vela get the seasonal collections instead.",
  surface_console: "Ether console",
  surface_portal: "Viewer portal (/ether/me)",
  surface_jellyfin: "Jellyfin Web",
  surface_silo: "Silo sign-in greeting",
  greetings: "Greet once a day",
  greetings_hint: "Shows a short greeting, such as Happy Diwali, the first time someone opens Ether that day.",
  viewer_choice: "Let viewers turn themes off",
  viewer_choice_hint: "Viewers can switch all or single themes off for themselves on /ether/me, except on Jellyfin Web and Silo.",
  collections: "Seasonal collections",
  collections_hint: "Builds a movie and a TV collection per occasion; apps show them only while the occasion lasts.",

  category_on: "Show these occasions",
  category_list: "Occasions",
  category_list_hint: "Untick any you do not want.",

  group_birthdays: "Birthdays",
  group_birthdays_desc: "Birthdays win over every other occasion on their day.",
  ether_birthday: "Ether's birthday",
  ether_birthday_hint: "19 October, the day Ether's first commit was made.",
  server_birthday: "This server's birthday",
  server_birthday_hint: "The day Ether was first set up on this server, every year.",
  mascot_birthday: "Birthday of the mascot, Esmail EL BoB",
  mascot_birthday_hint: "10 April, the birthday of Ether's Discord mascot, and always on.",
  people: "People",
  people_hint: "Add a birthday with a name and a date such as 04-10.",
  people_add: "Add a birthday",
  person_name: "Name",
  person_date: "Date (MM-DD)",
  person_viewer: "Only for this viewer",
  person_viewer_hint: "Leave empty so everyone sees it.",
  person_greeting: "Greeting",
  person_greeting_hint: "Leave empty for Happy birthday, followed by the name.",

  group_customize: "Change an occasion",
  group_customize_desc: "Rename an occasion, move its dates, or give it your own colour, greeting or CSS.",
  customize: "Changes",
  customize_hint: "Pick an occasion, then fill in only what you want to change.",
  customize_add: "Change an occasion",
  col_occasion: "Occasion",
  col_name: "Name",
  col_dates: "Dates",
  col_dates_hint: "One day like 03-17, or a range like 12-01 to 12-26; empty keeps the usual dates.",
  col_look: "Start from the look of",
  col_accent: "Colour",
  col_greeting: "Greeting",
  col_keyword: "Collection keywords",
  col_keyword_hint: "TMDB keywords for the movie and TV collections, separated by commas, such as christmas, santa claus.",
  col_css: "CSS",
  col_css_hint: "Styles the ::before and ::after of the season layer; leave it empty for the built-in look.",

  group_custom: "Your own occasions",
  group_custom_desc: "Add days that matter to you, with their own look, greeting and collections.",
  custom: "Occasions",
  custom_hint: "Give each one a name and dates; everything else is optional.",
  custom_add: "Add an occasion",

  occ_birthday: "Birthday",
  occ_ether_birthday: "Ether's birthday",
  occ_server_birthday: "Server birthday",
  occ_esmail_el_bob_birthday: "Birthday of the mascot, Esmail EL BoB",
};

for (const c of categories) {
  strings[`cat_${c.id}`] = c.title;
  strings[`cat_${c.id}_desc`] = c.hint;
}
for (const o of occasions) strings[`occ_${o.id.replace(/-/g, "_")}`] = o.name;

const occ = (id: string) => ({ value: id, label: `$t:occ_${id.replace(/-/g, "_")}` });
const allOccasionOptions = [
  ...occasions.map((o) => occ(o.id)),
  occ("birthday"),
  occ("ether-birthday"),
  occ("server-birthday"),
];
const lookOptions = decorationIds.map((id) => occ(id));

const text = (key: string, label: string, hint?: string) => ({
  key,
  kind: "text",
  label: `$t:${label}`,
  ...(hint ? { hint: `$t:${hint}` } : {}),
});
const color = { key: "accent", kind: "color", label: "$t:col_accent" };
const css = { key: "css", kind: "textarea", label: "$t:col_css", hint: "$t:col_css_hint", code: true, lines: 8 };

const schema = {
  groups: [
    {
      id: "general",
      title: "$t:group_general",
      description: "$t:group_general_desc",
      fields: [
        {
          key: "style",
          kind: "select",
          label: "$t:style",
          hint: "$t:style_hint",
          default: "touch",
          options: ["whisper", "touch", "celebrate"].map((v) => ({ value: v, label: `$t:style_${v}` })),
        },
        {
          key: "corner",
          kind: "select",
          label: "$t:corner",
          hint: "$t:corner_hint",
          default: "bottom-right",
          options: corners.map((v) => ({ value: v, label: `$t:corner_${v.replace(/-/g, "_")}` })),
        },
        {
          key: "surfaces",
          kind: "multiSelect",
          label: "$t:surfaces",
          hint: "$t:surfaces_hint",
          default: ["console", "portal", "jellyfin", "silo"],
          options: ["console", "portal", "jellyfin", "silo"].map((v) => ({ value: v, label: `$t:surface_${v}` })),
        },
        { key: "greetings", kind: "bool", label: "$t:greetings", hint: "$t:greetings_hint", default: true },
        { key: "viewerChoice", kind: "bool", label: "$t:viewer_choice", hint: "$t:viewer_choice_hint", default: true },
        { key: "collections", kind: "bool", label: "$t:collections", hint: "$t:collections_hint", default: true },
      ],
    },
    ...categories.map((c) => ({
      id: `cat_${c.id}`,
      title: `$t:cat_${c.id}`,
      description: `$t:cat_${c.id}_desc`,
      fields: [
        { key: `${c.id}_on`, kind: "bool", label: "$t:category_on", default: true },
        {
          key: `${c.id}_list`,
          kind: "multiSelect",
          label: "$t:category_list",
          hint: "$t:category_list_hint",
          default: occasions.filter((o) => o.category === c.id).map((o) => o.id),
          options: occasions.filter((o) => o.category === c.id).map((o) => occ(o.id)),
        },
      ],
    })),
    {
      id: "birthdays",
      title: "$t:group_birthdays",
      description: "$t:group_birthdays_desc",
      fields: [
        { key: "etherBirthday", kind: "bool", label: "$t:ether_birthday", hint: "$t:ether_birthday_hint", default: true },
        { key: "serverBirthday", kind: "bool", label: "$t:server_birthday", hint: "$t:server_birthday_hint", default: true },
        // Shown so owners know it is there; it cannot be switched off.
        { key: "mascotBirthday", kind: "bool", label: "$t:mascot_birthday", hint: "$t:mascot_birthday_hint", default: true, disabled: true },
        {
          key: "birthdays",
          kind: "rows",
          label: "$t:people",
          hint: "$t:people_hint",
          addLabel: "$t:people_add",
          default: [],
          columns: [
            text("name", "person_name"),
            text("date", "person_date"),
            { key: "viewer", kind: "viewer", label: "$t:person_viewer", hint: "$t:person_viewer_hint" },
            text("greeting", "person_greeting", "person_greeting_hint"),
          ],
        },
      ],
    },
    {
      id: "customize",
      title: "$t:group_customize",
      description: "$t:group_customize_desc",
      advanced: true,
      fields: [
        {
          key: "customize",
          kind: "rows",
          label: "$t:customize",
          hint: "$t:customize_hint",
          addLabel: "$t:customize_add",
          default: [],
          columns: [
            { key: "occasion", kind: "select", label: "$t:col_occasion", options: allOccasionOptions },
            text("name", "col_name"),
            text("dates", "col_dates", "col_dates_hint"),
            color,
            text("greeting", "col_greeting"),
            text("keyword", "col_keyword", "col_keyword_hint"),
            css,
          ],
        },
      ],
    },
    {
      id: "custom",
      title: "$t:group_custom",
      description: "$t:group_custom_desc",
      advanced: true,
      fields: [
        {
          key: "custom",
          kind: "rows",
          label: "$t:custom",
          hint: "$t:custom_hint",
          addLabel: "$t:custom_add",
          default: [],
          columns: [
            text("name", "col_name"),
            text("dates", "col_dates", "col_dates_hint"),
            { key: "look", kind: "select", label: "$t:col_look", options: lookOptions },
            color,
            text("greeting", "col_greeting"),
            text("keyword", "col_keyword", "col_keyword_hint"),
            css,
          ],
        },
      ],
    },
  ],
};

const root = new URL("..", import.meta.url);
Deno.writeTextFileSync(new URL("settings.schema.json", root), JSON.stringify(schema, null, 2) + "\n");
Deno.mkdirSync(new URL("i18n", root), { recursive: true });
Deno.writeTextFileSync(new URL("i18n/en.json", root), JSON.stringify(strings, null, 2) + "\n");
for (const [k, v] of Object.entries(strings)) {
  if (k.endsWith("_hint") || k.endsWith("_desc") || k === "summary") {
    if (v.length > 120) console.warn("too long:", k, v.length);
  } else if (v.length > 40) console.warn("label too long:", k, v.length);
}
console.log("wrote settings.schema.json and i18n/en.json:", Object.keys(strings).length, "strings");
