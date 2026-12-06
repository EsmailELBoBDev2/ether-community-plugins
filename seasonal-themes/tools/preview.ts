// deno run -A tools/preview.ts out.html [style]
import { decorations, type Style } from "../src/decorations.ts";
const [out, style = "touch"] = Deno.args;
const base = `.ether-season{position:fixed;inset:0;pointer-events:none;z-index:50;overflow:hidden}
@media (prefers-reduced-motion:reduce){.ether-season::before,.ether-season::after{animation:none!important}}`;
const page = (id: string, accent: string, css: string) => `<!doctype html><html><head><style>
body{margin:0;font:13px system-ui;background:#0b0f17;color:#eef4fb;--accent:${accent};--season-top:49px}
.bar{display:flex;gap:16px;align-items:center;height:48px;padding:0 18px;border-bottom:1px solid #ffffff12;background:#0e131d}
.logo{font-weight:760;font-size:18px}.logo i{color:var(--accent);font-style:normal}.nav span:first-child{box-shadow:inset 0 -2px 0 var(--accent)}
.nav{display:flex;gap:14px;color:#ffffff99}.av{margin-left:auto;width:24px;height:24px;border-radius:50%;background:var(--accent)}
.hero{margin:14px 18px;height:96px;border-radius:11px;padding:16px;background:radial-gradient(120% 140% at 85% 20%,color-mix(in srgb,var(--accent) 26%,transparent),transparent 60%),#141b29}
.hero b{font-size:18px}.btn{display:inline-block;margin-top:26px;padding:4px 14px;border-radius:99px;background:var(--accent);color:#000;font-weight:600}
.row{display:grid;grid-template-columns:repeat(6,1fr);gap:9px;margin:0 18px}.row div{height:92px;border-radius:7px;background:#1a2233}
${base}
${css}
</style></head><body><div class="bar"><span class="logo">eth<i>e</i>r</span><span class="nav"><span>Home</span><span>Movies</span><span>TV</span></span><span class="av"></span></div>
<div class="hero"><b>${id}</b><br><span class="btn">Play</span></div><div class="row"><div></div><div></div><div></div><div></div><div></div><div></div></div>
<div class="ether-season" aria-hidden="true"></div></body></html>`;
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
let html = `<!doctype html><html><head><meta charset="utf-8"><title>Seasonal CSS preview</title><style>body{margin:0;padding:24px;background:#05070b;color:#ccd;font:13px system-ui}.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(520px,1fr));gap:20px}iframe{width:100%;height:300px;border:0;border-radius:12px;box-shadow:0 0 0 1px #1b2230}b{display:block;margin:6px 2px 0}</style></head><body><h2>Real plugin CSS · style: ${style}</h2><div class="g">`;
for (const [id, d] of Object.entries(decorations)) {
  html += `<div><iframe srcdoc="${esc(page(id, d.accent, d.css(style as Style)))}"></iframe><b>${id}</b></div>`;
}
Deno.writeTextFileSync(out, html + "</div></body></html>");
console.log("wrote", out, Object.keys(decorations).length, "occasions");
