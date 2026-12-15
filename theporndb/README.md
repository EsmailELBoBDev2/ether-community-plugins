# ThePornDB (`community.theporndb.adult`)

Content-kind plugin that adds an **Adult** library backed by [ThePornDB](https://theporndb.net) (scenes, movies and JAV), with optional hentai from [AniList](https://anilist.co) and a **Live Cams** tab. Titles play through Ether's own sources: the owner's indexers, Usenet and debrid providers.

## Setup

1. In Ether, open **Plugins**, find **ThePornDB** in the catalogue (or upload the `.etherpkg` from this repository's releases), review the requested permissions, and install it.
2. Open **Plugins → ThePornDB → Setup**, paste your personal API token from `https://theporndb.net/user/profile`, and click **Save & test**.
3. Open **Viewers** and make sure any household or friend profile that should not see adult content has a content rating limit (unrated plugin items are blocked whenever a rating limit applies) or an **Allowed libraries** selection that leaves out **Adult**.

## Permissions

- **Network**
  - `api.theporndb.net`: scene, movie and JAV metadata, the newest-releases feed and the token check.
  - `graphql.anilist.co`: hentai titles, only when the hentai collection is turned on.
  - `chaturbate.com`, `www.camsoda.com`, `streaming-edge-front.livemediahost.com`: the Live Cams tab's room lists and streams.
- **Sources (`acquire`)**: searches the owner's configured indexers (the `6000` adult category family by default), checks debrid cache status, and hands matched releases to Ether's playback pipeline.
- **Secrets (`apiKey`)**: the personal ThePornDB token, sealed in Ether's secret store. It is never written to logs, views or artwork URLs.

## Behaviour

- **One library, several collections**: ThePornDB `scenes`, `movies` and `jav` records and AniList hentai map to one `adult` kind (`scene_<uuid>`, `movie_<uuid>`, `jav_<uuid>`, `hentai_<id>`) with indexed `content_type`, `studios`, `performers`, `tags`, `sku` and `site` fields. Trailers are never treated as playable sources, and image URLs must be credential-free HTTPS.
- **Find one title by link or id**: searching the library also asks ThePornDB live (`browse.liveSearch`). A pasted `theporndb.net/scenes/…`, `/movies/…` or `/jav/…` link (slug or UUID), a bare UUID (a scene), an item id (`scene_<id>`, `movie_<id>`, `jav_<id>`, `hentai_<id>[-<episode>]`) or an `anilist.co/anime/<id>` link fetches that exact record, which Ether then keeps in the library. A slug ThePornDB does not know is searched by its words; other text runs the normal search.
- **Incremental sync**: each refresh reads the releases since the last pass (one day of overlap). When ThePornDB refuses the date-filtered listing (HTTP 422), the sync walks the plain newest-first listing and stops at the window's start; if that is refused too, the kind is skipped for that pass, the reason ThePornDB gave is logged, and the next pass reads those days again.
- **Rate limits**: an HTTP `429` `Retry-After` cooldown is shared in plugin KV (`tpdb:ratelimit:until`) across pooled runtime instances.
- **Release matching**:
  - Product codes (`SKU`) normalise ASCII separators, and releases carrying a conflicting product code (compilation packs, mismatched `FC2-PPV` numbers) are rejected.
  - Studio scenes need studio plus a `YYYY.MM.DD` / `YY.MM.DD` release date (with `SxxEyy` episode checks and an undated, performer-corroborated fallback).
  - Movies match the title or studio-prefixed title and the release year, and reject image sets (`imageset` / `picset` / `photoset`).

## Building

`dist/plugin.js` is bundled from `src/` with esbuild:

```sh
deno run -A npm:esbuild@0.24.0 src/plugin.ts --bundle --format=iife --global-name=__plugin --target=es2020 --outfile=dist/plugin.js
```

Then `ether plugin check .` and `ether plugin pack .` from an Ether build.
