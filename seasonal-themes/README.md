# Seasonal Themes

Holiday and birthday decorations for Ether, a short greeting once a day, and a movie and a TV collection for each occasion. Formerly "October After Dark" (same plugin id, `community.october.halloween`).

## What it does

- **Decorations.** On the day, the Ether console, the viewer portal (`/ether/me`) and Jellyfin Web get a light seasonal touch: string lights for Christmas, lanterns for Ramadan, diyas for Diwali, balloons for a birthday. They never cover a button, they hide while a video plays, and they stand still for people who ask their system for reduced motion.
- **Greetings.** The first time someone opens Ether that day: "Happy Diwali!", "Eid Mubarak!". Silo shows it on its sign-in screen.
- **Collections.** A movie collection per occasion, and a TV collection where TMDB tags shows for it, built from pinned TMDB keywords. Every app (Plex, Emby, Jellyfin, Vela, Silo) shows them in Collections only while the occasion lasts.
- **Birthdays.** Ether's birthday (19 October, its first commit), this server's birthday (the day Ether was set up), Esmail EL BoB's birthday (10 April, Ether's Discord mascot), and any people you add. A birthday beats every other occasion on its day, and can be shown to one viewer only.

## Occasions

| Group | Occasions |
| --- | --- |
| Seasons and fun days | New Year, Valentine's Day, St Patrick's Day, Carnival, Halloween, Thanksgiving (US and Canada) |
| Christian holidays | Christmas, Easter, Orthodox Easter |
| Jewish holidays | Hanukkah, Passover, Rosh Hashanah |
| Islamic holidays | Ramadan, Eid al-Fitr, Eid al-Adha |
| Asian festivals | Lunar New Year, Mid-Autumn Festival, Diwali, Holi, Vesak |
| Around the world | Día de Muertos, Nowruz |

Moving and lunar dates come from Ether's own calendar.

## Settings

- **General:** decoration style (Whisper, Touch, Celebrate), where decorations show, daily greetings, whether viewers may turn themes off for themselves, seasonal collections.
- **Viewers choose too:** with "Let viewers turn themes off" on, each viewer can switch every theme, or single occasions, off on their Ether page (`/ether/me`). Jellyfin Web and Silo are shared by everyone, so they keep the server's choice.
- **One group per category:** a switch for the whole group and a list to untick single occasions.
- **Birthdays:** Ether's and the server's birthdays, and a list of people (name, MM-DD date, optionally one viewer). Esmail EL BoB's birthday is listed too, but it is always on: its switch in the settings and its box on `/ether/me` are greyed out.
- **Change an occasion:** rename it, move its dates, or give it your own colour, greeting, collection keywords or CSS.
- **Your own occasions:** a name and dates, then optionally a starting look, colour, greeting, keywords and CSS.

### Writing CSS

Ether draws one full-screen layer, `.ether-season`, that can never be clicked. Style its `::before` (usually the ornament) and `::after` (usually something that moves). `var(--season-top)` is the height of the page header, so hang things below it. Name keyframes `ether-season-…`.

```css
.ether-season::before {
  content: "";
  position: fixed;
  top: var(--season-top, 0px);
  left: 0;
  right: 0;
  height: 3px;
  background: linear-gradient(90deg, #e3424f, #ffd54f, #3fb950);
}
```

## Needs

Ether with `contributes.seasons`, the `calendar.active` host call and the `textarea`, `color` and `rows` setting kinds (proposed upstream). Viewer opt-out needs an Ether that reads `viewerChoice`; older ones ignore it. Locked occasions and greyed-out switches need an Ether that reads `locked` and `disabled`; on older ones they work like any other occasion and switch. Without them the plugin installs nowhere.

## Building

```bash
deno run -A tools/schema.ts        # settings.schema.json and i18n/en.json from src/occasions.ts
(cd .. && deno run -A npm:esbuild@0.24.0 seasonal-themes/src/plugin.ts --bundle --format=iife --global-name=__plugin --target=es2020 --outfile=seasonal-themes/dist/plugin.js)
deno test -A ../tests/seasonal-themes/
deno run -A tools/preview.ts preview.html touch   # every decoration on a mock page
```
