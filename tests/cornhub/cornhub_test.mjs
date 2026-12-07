// Runs cornhub/dist/plugin.js against a stand-in Ether host and stand-in site pages.
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const code = fs.readFileSync(fileURLToPath(new URL("../../cornhub/dist/plugin.js", import.meta.url)), "utf8");
const assert = (ok, msg) => { if (!ok) throw new Error(msg); };

const uploader = { username: "cobbers", display_name: "Cobbers" };
const video = (id, extra = {}) => ({
  link_id: id, title: "Video " + id, thumbnails: 7, qualities: 15, length: 23000,
  views: 100, likes: 9, dislikes: 1, comment_count: 4, created_at: "2023-01-06T13:56:16.000Z", ...extra,
});
const page = (pageProps) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps } })}</script></html>`;
const SITE = {
  "/model": page({ models: [{ username: "cobbers" }] }),
  "/model/cobbers": page({ model: { ...uploader, videos: [video("ch1"), video("ch2", { qualities: 31 })] } }),
  "/": page({ data: { hot: [video("ch2", { uploader }), video("ch3", { uploader, thumbnails: 0 })], new_videos: [] } }),
  "/video/ch1": page({ video: { ...video("ch1"), uploader } }),
};

function install({ calendar, quality = "1080" } = {}) {
  globalThis.ether = {
    log() {},
    settings: { get: () => ({ quality }) },
    http: { fetch: (req) => {
      const path = req.url.replace("https://cornhub.website", "");
      return SITE[path] ? { status: 200, body: SITE[path] } : { status: 404, body: "" };
    } },
  };
  if (calendar !== undefined) globalThis.ether.calendar = { active: (w) => { assert(w.dates[0].from === "04-01", "asks for April 1"); return calendar; } };
  if (!globalThis.handle) (0, eval)(code);
}
const call = (path, body = {}) => globalThis.handle({ path, body });

Deno.test("browse lists every video once with its metadata", () => {
  install({ calendar: true });
  const r = call("/ether/v1/kinds/cornhub/browse", { limit: 200 });
  assert(r.status === 200, "status " + r.status);
  const ids = r.body.items.map((i) => i.id);
  assert(ids.join() === "ch1,ch2,ch3", "ids " + ids);
  const one = r.body.items[0];
  assert(one.fields.model[0] === "Cobbers" && one.fields.duration === 23 && one.fields.quality === "1080p", "fields " + JSON.stringify(one.fields));
  assert(one.rating === 9 && one.year === 2023 && one.playable, "rating/year");
  assert(one.art[0].url === "https://cornhub.objectdepot.net/thumbnail/ch1/hq.jpg", "thumb");
  assert(r.body.items[2].art.length === 0, "no thumbnail when the site has none");
  assert(!r.body.items.some((i) => i.unavailable), "never marked unavailable");
});

Deno.test("resolve orders qualities from the preferred one down, then up", () => {
  install({ calendar: true });
  const r = call("/ether/v1/kinds/cornhub/resolve", { item: { id: "ch2", hints: { link: "ch2", q: 15, ms: 23000 } } });
  assert(r.body.sources.map((s) => s.id).join() === "corn-1080,corn-720,corn-480,corn-360", JSON.stringify(r.body));
  const s = r.body.sources[0];
  assert(s.url === "https://cornhub.objectdepot.net/video/ch2/1080.mp4" && s.pattern === "range" && s.durationSec === 23, "source");
  assert(s.headers["Accept-Encoding"] === "identity", "identity encoding");
  const four = call("/ether/v1/kinds/cornhub/resolve", { item: { hints: { link: "ch2", q: 31 } }, client: { exclude: ["corn-1080"] } });
  assert(four.body.sources.map((x) => x.id).join() === "corn-720,corn-480,corn-360,corn-2160", "4K last, excluded skipped");
});

Deno.test("resolve plays only on April Fools' Day", () => {
  install({ calendar: false });
  const r = call("/ether/v1/kinds/cornhub/resolve", { item: { hints: { link: "ch1", q: 15 } } });
  assert(r.status === 200 && r.body.sources.length === 0 && /April/.test(r.body.reason), JSON.stringify(r.body));
});

Deno.test("without ether.calendar the server's local date decides", () => {
  install({});
  const now = new Date();
  const r = call("/ether/v1/kinds/cornhub/resolve", { item: { hints: { link: "ch1", q: 15 } } });
  const april1 = now.getMonth() === 3 && now.getDate() === 1;
  assert((r.body.sources.length > 0) === april1, "local date fallback");
});

Deno.test("items route and unknown ids", () => {
  install({ calendar: true });
  assert(call("/ether/v1/kinds/cornhub/items/ch1").body.title === "Video ch1", "item");
  assert(call("/ether/v1/kinds/cornhub/items/nope").status === 404, "missing item");
  assert(call("/ether/v1/kinds/cornhub/items/..%2F").status === 404, "bad id");
});
