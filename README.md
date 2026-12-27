# Ether community plugins

Content plugins for [Ether](https://github.com/braedonsaunders/ether). Each folder is the unpacked source of the package attached to the matching release, so a release asset can be rebuilt from this repository byte for byte with `ether plugin pack`.

| Folder | Plugin id | Version | What it adds |
| --- | --- | --- | --- |
| `sports-replays/` | `community.sports-replays` | 0.3.0 | A Sports Replays library: replays of finished events, as leagues, seasons and events. Schedules come from the sportarr.net public metadata service, or from TheSportsDB with the owner's API key. For live games use Ether's built-in Sports plugin. |
| `seasonal-themes/` | `community.october.halloween` | 2.0.0 | Holiday and birthday decorations on the console, the viewer portal and Jellyfin Web, a daily greeting, and a movie and a TV collection per occasion. Formerly October After Dark. Needs the seasons hook proposed upstream. |
| `theporndb/` | `community.theporndb.adult` | 1.18.10 | An Adult library from ThePornDB (scenes, movies, JAV) and optional hentai from AniList. Needs the owner's own ThePornDB token. |
| `dbz-recut/` | `community.dbzrecut` | 0.1.2 | Team Kienzan's Dragon Ball Z Recut (the manga-accurate fan edit) as a library of arcs and episodes, played through the owner's indexers. |
| `books/` | `ether.books` | 1.1.3 | Books, Audiobooks and Comics & Manga libraries. Not in the marketplace, see below. |
| `music/` | `ether.music` | 0.1.16 | A Music library. Not in the marketplace, see below. |

## Provenance

- **Sports Replays** was written for this repository. MIT. Versions up to 0.1.3 were published as `community.sports` ("Sports"); it was renamed so it does not clash with Ether's own live Sports plugin.
- **ThePornDB** was written for Ether as a community plugin. MIT.
- **Dragon Ball Z Recut** was written for this repository. MIT. Its playback approach follows the One Pace plugin (willych/ether-plugin-one-pace, MIT).
- **Seasonal Themes** replaces Ether's October After Dark example under the same id. The code is new. MIT.
- **Books** is a modified build of the existing `ether.books` plugin (MIT, author "Ether"). The changes are listed below. Authorship of the original stays with its author; the id is unchanged so the changes can be reviewed and adopted upstream.
- **Music** is a modified build of the existing `ether.music` plugin. Its manifest states no licence and no author, and none is added here. It is published only so its upstream author can review the change below. If you are that author and want it removed, open an issue.

## Books and Music are kept for reference only

`ether.books` and `ether.music` are Ether's own plugin ids. Their maintainer reviewed these builds and is porting the useful parts into the first-party sources (duplicate audiobooks collapsing, stricter ebook matching, backfilling empty artists and albums), so these builds are not published in the marketplace and should not be installed over the official ones. The folders stay here as a record of what was proposed.

## Known gap: Books and Music sources

The Books changes (1.0.6 – 1.0.11) were made in `books/dist/plugin.js`, the bundle the runtime loads. `books/src/*.ts` is the original TypeScript and does **not** contain them yet, so rebuilding `dist/` from `src/` would drop them. The same is partly true of Music. Sports Replays has one source file and `dist/plugin.js` is identical to `src/plugin.js`.

## What changed

### `community.theporndb.adult`

- ThePornDB, removing stored titles: if one sync would remove more than half of the library, Ether removes nothing and pauses. This can happen after an update when the library is mostly AniList titles. Open the library's settings: **Library sync** says how many titles it is about. **Remove the … missing items** carries the removal out; **Keep existing items** leaves them listed, though the plugin still refuses to open or play a title its rules bar.
- 1.18.10: the first sync also removes 18 stored titles that 1.18.9 bars but ThePornDB's word search does not return.
- 1.18.9: "Lolita" in a title, description or alias is barred as well, not only as a tag, unless it is the name of a performer the title credits. The first sync removes stored titles.
- 1.18.8: the first sync also removes stored titles that ThePornDB's word search does not return, and reads further into its results.
- 1.18.7: titles that sexualise minors are always left out, from every source, and removed if an earlier version stored them (`src/barred.ts`). AniList titles need its "Primarily Adult Cast" tag. The Live Cams tab, its settings and its three addresses are gone.
- 1.18.6: a title's studio is shown on its page in Vela (the `studios` field is now a fact).
- 1.18.5: the plugin declares itself adult (manifest `adult` and `behaviorHints.adult`), so Ether treats its library as 18+: off for viewers until the owner turns it on for them.
- 1.18.4: a JAV title whose ThePornDB row has no product code still searches by it, taken from its external id or the start of its title (ACHJ-106 searched nothing before).
- 1.18.3: opening a performer, studio or tag page is no longer held to the sync's share, so her titles load while a sync runs.
- 1.18.2: the sync and catalogue fills use at most 14 ThePornDB requests a minute, so search, item details and playback matching still get through while a sync catches up. Before, the sync used the whole allowance and searches hit the cooldown.
- 1.18.1: when ThePornDB rate-limits a sync part-way, the sync keeps what it already read and continues from that page next time. Before, it started the pass again from page 1, spent the limit again and never finished, which also left no requests for search.
- 1.18.0: live search finds performers, studios and directors. A `theporndb.net/performers/…` link (numeric id, UUID or slug), `performer_<id>` or a bare number of 5 to 9 digits (read as a performer id; a number that is no performer is searched as text) lists that performer's newest scenes, movies and JAV. `/performer-sites/…` links lead to the performer too. A `/sites/…` or `/networks/…` link or `site_<id>` lists the studio's newest titles, and a `/directors/…` link or `director_<id>` the director's. A plain name that is exactly a performer or studio adds their newest titles ahead of the text matches. A 16 character scene hash, a JAV code such as `ABP-123`, a release name such as `Site.2023-01-01.Name.XXX`, a studio's own scene link and a `myanimelist.net/anime/<id>` link are found too.
- 1.17.1: ThePornDB now refuses more than 25 results per page (HTTP 422), so the newest-releases sync was skipping scenes, movies and JAV. Pages are now 25 long, and the page limits are four times higher so a sync still reaches as far back.
- 1.17.0: live search is on. A pasted `theporndb.net/scenes/…`, `/movies/…` or `/jav/…` link (slug or UUID), a bare UUID, an item id (`scene_<id>`, `movie_<id>`, `jav_<id>`, `hentai_<id>[-<episode>]`) or an `anilist.co/anime/<id>` link finds that exact title, which Ether then keeps in the library. An unknown slug is searched by its words; other text runs the normal search.
- 1.16.3: when ThePornDB refuses the date-filtered newest-releases listing (HTTP 422), the sync reads the plain newest-first listing and stops at the window's start; if that is refused too, the kind is skipped for the pass, ThePornDB's reason is logged, and the next pass reads those days again. Errors now carry the reason ThePornDB gives. Tests in `tests/theporndb/`.

### `community.sports-replays`

- 0.3.0: live search finds teams. A `thesportsdb.com/team/<id>` link, `team.php?t=<id>`, `tm-<id>`, a bare TheSportsDB team id or a team's exact name returns its recent finished events with their leagues and seasons. "A vs B", "A v B" and "B @ A" find the game in either team order, and a release name's date picks the game on that day.
- 0.2.0: live search. A TheSportsDB event or league link, `ts-<id>`, `ev-<id>`, a bare event number, `lg-…` or `se-…` finds that exact event, league or season with its parents, so Ether keeps it in the library even when the league is not in the settings; other words search events and league names. New `items/{id}` detail route.
- 0.1.4: renamed from `community.sports` / "Sports". The TheSportsDB key is a secret. A missing or refused key stops the sync at once (400 / 401) instead of retrying. The connection test checks the selected source. The first sync pages the top level by league so it stays inside the request budget. A `/changes` feed refreshes only leagues in use, so an unused library makes no requests. Fighting and wrestling leagues share the Combat shelf. Derbies (Manchester United v Manchester City) are told apart. Month-name dates are read. A year-only release with the teams the other way round is no longer matched. Permissions: `sources` is now `search`. The `probe` action is gone. Tests in `tests/sports-replays/`.

- 0.1.3: TheSportsDB can be chosen as the catalogue source, with an API-key setting. sportarr.net stays the default and is used when no key is set. Each source has its own cache and request pacing. A refused key stops the sync with a clear message. New network permission: `www.thesportsdb.com`.
- 0.1.2: seasons report `childCount` / `leafCount`; feeder series (F1 Academy, F2, F3 and similar) no longer match a Formula 1 event.
- 0.1.1: request pacing for sportarr.net (15 requests a minute, honours `Retry-After`), so a sync either completes or fails cleanly; empty cached show lists are not treated as results.

### `ether.books` 1.1.0 – 1.1.3: Comics & Manga

A third library, `comics`, in the same plugin. The code is one hand-written module, [`books/src/comics.js`](books/src/comics.js), inserted into `books/dist/plugin.js` before `src/plugin.ts`, plus a few hooks in the bundle (settings, router, the resolver's category, query builder and scorer dispatch).

- **Catalogue.** Manga, manhwa and manhua from AniList (free, no key; popular, trending or newest; adult titles off by default). MangaUpdates fills in volume counts AniList leaves empty for ongoing series. Western comics from Metron (free account): the owner's followed series (`Batman (2016)` picks one run) and issues released in the last N weeks.
- **Items.** One playable book per manga volume or comic issue (`series` + `series_number`), read like a book (CBZ, PDF, EPUB), presented as books in Jellyfin/Emby and Vela.
- **Matching.** Series title plus volume (`v07`, `Vol.07`, `Vol 7`, `- 07`) or issue number (`150`, `#150`, `v3 150`). Other volumes or issues, ranges, chapter releases and annuals are rejected; CBZ ranks first because Ether's reader cannot open CBR.
- **Cost.** The catalogue is cached for hours; a sync looks up MangaUpdates once per series (cached for a week). Item detail calls never wait on MangaUpdates or Metron. No `/changes`: Ether re-walks the cached list.
- **Checked on a live server.** 60 manga series became 1,367 volumes. "Chainsaw Man Vol. 7" matched 4 indexer releases; the Usenet check found all sampled articles; Jellyfin's `/Items/{id}/Download` streamed the 197 MB CBZ, and its central directory lists all 197 pages. "Batman 150" and "Saga 066" return releases in category 7030. Metron itself was not exercised (no account on the test server).

### `ether.books` 1.0.6 – 1.0.11

- 1.0.6: `browse` includes items already stored, so a catalogue refresh that returns fewer items no longer trips the host's 50 % delete guard.
- 1.0.7: `POST /ether/action/probe` diagnostic.
- 1.0.8: duplicate recordings of one audiobook collapse into one entry; narrators are merged; the copy with playable parts is kept.
- 1.0.9: merged LibriVox recordings are remembered in KV (`alt:<kind>:<id>`) and offered as extra sources in `resolve`.
- 1.0.10: stricter ebook release scoring: another language is a different edition, a longer title containing the wanted one is a different work, subtitle editions are accepted, a missing author is penalised.
- 1.0.11: for audiobooks merged before 1.0.9, other LibriVox recordings of the same work are looked up by title once and cached for a week.

### `ether.music` 0.1.16

- Artists stored without albums, and albums stored without tracks, are backfilled on sync.

## Building

```sh
deno test -A tests/sports-replays/
ether plugin check ./sports-replays
ether plugin pack -o community.sports-replays-0.2.0.etherpkg ./sports-replays
```
