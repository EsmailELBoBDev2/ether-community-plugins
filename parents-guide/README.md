# Parents Guide plugin

This hosted Ether plugin retrieves IMDb Parents Guide details for movies and shows, displays them in Ether's title inspector and opened item pages, and can add optional severity badges to posters. The IMDb GraphQL request, headers, response parsing, and guide cache live in the plugin; Ether core only renders the plugin's cached, title-scoped result.

The plugin is **off by default**. When enabled, it sends the GraphQL request and headers from the supplied working example to `api.graphql.imdb.com`. This is an IMDb web endpoint, so its availability and response shape may change.

## What appears

- A compact title panel with severity by category, descriptions, source attribution, coverage, cache freshness, and spoiler hiding.
- Vela's opened title page can show the full structured guide, including category levels and scene descriptions. Playback policy reads the plugin's existing cache only; a cache miss never triggers a provider request during playback.
- Optional poster badges for the highest severity categories. They are separately off by default and require enabling **Show poster badges** and choosing a severity threshold.
- A plugin status page with source health, cached title count, and refresh/clear actions.

The guide is exposed through a dedicated title-detail contribution and the existing title panel. Ether does not scan the library or edit bios, summaries, or media-server metadata. Vela can render the structured descriptions in its own formatted detail section.

## Build and install

From the Ether repository root:

```sh
python3 sdk/examples/parents-guide/build_package.py
```

This creates `/tmp/community.parentsguide-0.2.2.etherpkg`. In Ether's web console, open **Plugins → Install → Upload** and select that package. Review and accept the declared `api.graphql.imdb.com` network permission.

In the plugin's settings:

1. Set **Show content guide** to on. It defaults to off, so the panel won't fetch data or publish badges until enabled.
2. Run **Test connection** to try IMDb's Parents Guide for `tt0111161` using the configured GraphQL headers.
3. Open a movie or show in the Ether console's title inspector. The first open fetches its guide; later opens use the cache and refresh stale entries in the background.
4. To test poster badges, turn on **Show poster badges**, choose a severity threshold, and enable the **Content warnings** badge set under **Metadata → Artwork**.

The package contributes through Ether's `title.panel` and `title.detail` slots. The title detail hook is being added in the existing Ether pull request; until that change is available, the title panel and poster badges remain available.

When testing with Docker Compose, the plugin is installed into Ether's data volume through the web console; rebuilding the Ether image is not needed. To remove it after testing, uninstall it from **Plugins**.

## Offline checks

```sh
deno run -A --no-config tests/plugin.test.cjs
python3 build_package.py --check
```

The tests use synthetic GraphQL fixtures; they don't call IMDb live. To validate the package with Ether's own checker, build the `ether` CLI and run `ether plugin check /tmp/community.parentsguide-0.2.2.etherpkg`.
