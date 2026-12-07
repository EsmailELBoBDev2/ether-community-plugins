// Seasonal decorations as plain CSS.
//
// Ether draws one decoration layer per screen and gives the plugin two
// pseudo-elements to dress, `.ether-season::before` (an ornament) and
// `.ether-season::after` (a light motion). Ether positions the layer, keeps
// it under the pointer, hides it during playback and stops all motion for
// viewers who ask for reduced motion. On Jellyfin Web, which only loads CSS,
// Ether maps the same two pseudo-elements onto <body>. So a decoration only
// ever uses those two selectors, position: fixed and its own keyframes.

export type Style = "whisper" | "touch" | "celebrate";

/** Where the single ornament sits. Particles, lights and bunting stay at the top. */
export type Corner = "bottom-right" | "bottom-left" | "top-right";
export const corners: Corner[] = ["bottom-right", "bottom-left", "top-right"];

// Ornaments sit in a screen corner so they never cover a title or a poster
// row; "top-right" hangs them under the header as the first version did.
function spot(c: Corner): string {
  if (c === "top-right") return "top: calc(var(--season-top, 0px) + 10px); right: clamp(96px, 19vw, 360px)";
  return `bottom: 14px; ${side(c)}: clamp(16px, 2.5vw, 48px)`;
}
const side = (c: Corner) => (c === "bottom-left" ? "left" : "right");
// Corner ornaments are drawn a little smaller than the ones under the header.
const fit = (c: Corner, n: number) => Math.round(c === "top-right" ? n : n * .8);

const url = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

// Deterministic pseudo-random numbers, so a decoration is identical on every
// screen and every refresh.
function seeded(seed: number) {
  let s = seed % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

const S = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;

// ---------- particle shapes (drawn in a 24 x 24 box) ----------
export const shapes = {
  dot: (c: string, r = 3) => `<circle cx="12" cy="12" r="${r}" fill="${c}"/>`,
  heart: (c: string) => `<path fill="${c}" d="M12 21s-8.5-5.3-10.6-10.1C-.2 6.9 2.4 2 6.6 2c2.3 0 4 1.3 5.4 3.2C13.4 3.3 15.1 2 17.4 2c4.2 0 6.8 4.9 5.2 8.9C20.5 15.7 12 21 12 21z"/>`,
  clover: (c: string) => `<g fill="${c}"><circle cx="12" cy="7" r="4.6"/><circle cx="7" cy="12.5" r="4.6"/><circle cx="17" cy="12.5" r="4.6"/></g><path d="M12 13c0 4 1 7 3 9" stroke="${c}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
  leaf: (c: string) => `<path fill="${c}" d="M20 3C9 3 3 9 4 19c0 0 1 1 2 1 9 0 15-6 14-17z"/><path d="M5 20C9 14 12 11 17 7" stroke="rgba(0,0,0,.25)" stroke-width="1.2" fill="none"/>`,
  petal: (c: string) => `<path fill="${c}" d="M12 2c4 4 5 9 0 18C7 11 8 6 12 2z"/>`,
  confetti: (c: string) => `<rect x="8" y="5" width="7" height="13" rx="1.2" fill="${c}" transform="rotate(28 12 12)"/>`,
  sparkle: (c: string) => `<path fill="${c}" d="M12 3l1.8 7.2L21 12l-7.2 1.8L12 21l-1.8-7.2L3 12l7.2-1.8z"/>`,
  balloon: (c: string) => `<ellipse cx="12" cy="9" rx="6.5" ry="8" fill="${c}"/><ellipse cx="9.5" cy="6" rx="1.6" ry="2.6" fill="#fff" opacity=".35"/><path d="M12 17q-2 3 1 7" stroke="rgba(255,255,255,.55)" stroke-width=".8" fill="none"/>`,
  lotus: (c: string) => `<ellipse cx="12" cy="13" rx="9" ry="7" fill="${c}" opacity=".25"/><path fill="${c}" d="M12 5c2.5 3 2.5 7 0 10-2.5-3-2.5-7 0-10zM5 9c3 .5 5.5 3 7 6-3.4.2-6.4-2-7-6zm14 0c-.6 4-3.6 6.2-7 6 1.5-3 4-5.5 7-6z"/>`,
};

type Motion = { shapes: string[]; dir: "down" | "up"; seconds: number; area: "top" | "right" | "full"; size?: [number, number]; opacity?: number; seed?: number; layers?: number };

// A sky of slow particles drawn as tiled background layers. Each layer has
// its own tile size, so layers drift at different speeds and never line up.
export function sky(m: Motion): string {
  const rnd = seeded(m.seed ?? 7);
  const tiles: [number, number][] = ([[523, 611], [397, 467], [613, 701], [349, 419], [457, 523], [571, 643]] as [number, number][]).slice(0, m.layers ?? 4);
  const [lo, hi] = m.size ?? [9, 15];
  const images: string[] = [], sizes: string[] = [], from: string[] = [], to: string[] = [];
  tiles.forEach(([w, h], i) => {
    // Two or three shapes per tile at unrelated spots, so repeats never form rows.
    let body = "";
    const count = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < count; k++) {
      const shape = m.shapes[(i + k) % m.shapes.length];
      const s = lo + (hi - lo) * rnd();
      const x = 10 + (w - 40) * rnd(), y = 10 + (h - 40) * rnd(), rot = Math.round(-40 + 80 * rnd());
      body += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot} ${(s / 2).toFixed(1)} ${(s / 2).toFixed(1)}) scale(${(s / 24).toFixed(3)})">${shape}</g>`;
    }
    images.push(url(S(w, h, body)));
    sizes.push(`${w}px ${h}px`);
    const ox = Math.round(w * rnd()), oy = Math.round(h * rnd()), dx = Math.round((rnd() - .5) * 160);
    from.push(`${ox}px ${oy}px`);
    to.push(`${ox + dx}px ${m.dir === "down" ? oy + h : oy - h}px`);
  });
  const mask = m.area === "top"
    ? "linear-gradient(#000 0 30%, transparent 58%)"
    : m.area === "right"
      ? "linear-gradient(90deg, transparent 55%, #000 88%)"
      : "linear-gradient(#000 0 70%, transparent)";
  return `.ether-season::after {
  content: ""; position: fixed; inset: 0; pointer-events: none;
  background-image: ${images.join(", ")};
  background-size: ${sizes.join(", ")};
  background-position: ${from.join(", ")};
  -webkit-mask-image: ${mask}; mask-image: ${mask};
  opacity: ${m.opacity ?? .85};
  animation: ether-season-sky ${m.seconds}s linear infinite;
}
@keyframes ether-season-sky { to { background-position: ${to.join(", ")}; } }
`;
}

// ---------- ornaments ----------

// A string of lights along the top edge of the screen.
export function lights(colors: string[], wire = "#2c3442"): string {
  const w = 360, n = 9;
  let bulbs = "";
  for (let i = 0; i < n; i++) {
    const x = (i + .5) * (w / n), t = (x % 180) / 180, sag = 12 * 4 * t * (1 - t) + 3;
    const c = colors[i % colors.length];
    bulbs += `<rect x="${(x - 1.6).toFixed(1)}" y="${(sag - 1).toFixed(1)}" width="3.2" height="3" fill="#3a4352"/><ellipse cx="${x.toFixed(1)}" cy="${(sag + 6.5).toFixed(1)}" rx="3" ry="4.6" fill="${c}"/><ellipse cx="${x.toFixed(1)}" cy="${(sag + 6.5).toFixed(1)}" rx="7" ry="8" fill="${c}" opacity=".18"/>`;
  }
  const svg = S(w, 34, `<path d="M0 3 Q90 18 180 3 T360 3" stroke="${wire}" stroke-width="1.3" fill="none"/>${bulbs}`);
  return `.ether-season::before {
  content: ""; position: fixed; left: 0; right: 0; top: var(--season-top, 0px); height: 34px; pointer-events: none;
  background: ${url(svg)} repeat-x 0 0 / 360px 34px;
  animation: ether-season-twinkle 3.2s ease-in-out infinite alternate;
}
@keyframes ether-season-twinkle { from { filter: brightness(.85) saturate(.9); } to { filter: brightness(1.3) saturate(1.15); } }
`;
}

// Bunting or papel picado across the top edge.
export function bunting(colors: string[], picado = false): string {
  const w = 420, n = 7;
  let flags = "";
  for (let i = 0; i < n; i++) {
    const x = (i + .5) * (w / n), t = (x % 210) / 210, sag = 9 * 4 * t * (1 - t) + 2, c = colors[i % colors.length], half = w / n * .38;
    flags += picado
      ? `<g transform="translate(${x.toFixed(1)} ${sag.toFixed(1)})"><path d="M${-half} 0h${2 * half}v17l-${half / 2} 4-${half / 2}-4-${half / 2} 4-${half / 2}-4z" fill="${c}" opacity=".92"/><circle cy="8" r="2.4" fill="#000" opacity=".35"/><circle cx="${-half * .55}" cy="6" r="1.3" fill="#000" opacity=".3"/><circle cx="${half * .55}" cy="6" r="1.3" fill="#000" opacity=".3"/><path d="M${-half * .6} 13h${half * 1.2}" stroke="#000" stroke-width="1" stroke-dasharray="2 2" opacity=".3"/></g>`
      : `<path d="M${(x - half).toFixed(1)} ${sag.toFixed(1)}L${(x + half).toFixed(1)} ${sag.toFixed(1)}L${x.toFixed(1)} ${(sag + 16).toFixed(1)}z" fill="${c}" opacity=".92"/>`;
  }
  const svg = S(w, 34, `<path d="M0 2 Q105 12 210 2 T420 2" stroke="rgba(255,255,255,.28)" stroke-width="1" fill="none"/>${flags}`);
  return `.ether-season::before {
  content: ""; position: fixed; left: 0; right: 0; top: var(--season-top, 0px); height: 34px; pointer-events: none;
  background: ${url(svg)} repeat-x 0 0 / 420px 34px;
  transform-origin: 50% 0; animation: ether-season-flutter 5s ease-in-out infinite;
}
@keyframes ether-season-flutter { 0%,100% { transform: skewX(0) scaleY(1); } 50% { transform: skewX(-1.5deg) scaleY(.96); } }
`;
}

// One hanging ornament near the top right that sways from its string.
export function hanging(svg: string, w: number, h: number, c: Corner = "top-right"): string {
  if (c !== "top-right") {
    const W = fit(c, w), H = fit(c, h);
    return `.ether-season::before {
  content: ""; position: fixed; ${spot(c)}; width: ${W}px; height: ${H}px; pointer-events: none;
  background: ${url(svg)} no-repeat 0 0 / ${W}px ${H}px;
  animation: ether-season-bob 6s ease-in-out infinite;
}
@keyframes ether-season-bob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-6px); } }
`;
  }
  return `.ether-season::before {
  content: ""; position: fixed; top: var(--season-top, 0px); right: clamp(96px, 19vw, 360px); width: ${w}px; height: ${h}px; pointer-events: none;
  background: ${url(svg)} no-repeat 0 0 / ${w}px ${h}px;
  transform-origin: 50% 0; animation: ether-season-sway 6s ease-in-out infinite;
}
@keyframes ether-season-sway { 0%,100% { transform: rotate(-3.5deg); } 50% { transform: rotate(3.5deg); } }
`;
}

// A still ornament with a soft glow, for the second pseudo-element.
function glowAfter(svg: string, w: number, h: number, c: Corner, seconds = 5): string {
  const W = fit(c, w), H = fit(c, h);
  return `.ether-season::after {
  content: ""; position: fixed; ${spot(c)}; width: ${W}px; height: ${H}px; pointer-events: none;
  background: ${url(svg)} no-repeat 0 0 / ${W}px ${H}px;
  animation: ether-season-glow ${seconds}s ease-in-out infinite;
}
@keyframes ether-season-glow { 0%,100% { opacity: .7; } 50% { opacity: 1; } }
`;
}

const lanternCN = (x: number) => `<g transform="translate(${x} 0)"><line x1="15" y1="0" x2="15" y2="22" stroke="#d6a64a" stroke-width="1.2"/><rect x="9" y="20" width="12" height="4" rx="1" fill="#d6a64a"/><ellipse cx="15" cy="38" rx="13" ry="15" fill="#d8262f"/><ellipse cx="11" cy="33" rx="6" ry="8" fill="#ffcf6b" opacity=".3"/><path d="M5 38h20M8 29q7 9 0 18M22 29q-7 9 0 18" stroke="#a5121c" stroke-width=".8" fill="none" opacity=".7"/><rect x="9" y="52" width="12" height="4" rx="1" fill="#d6a64a"/><path d="M13 56v14M15 56v16M17 56v14" stroke="#e4b04a" stroke-width="1"/></g>`;
const fanous = (x: number, drop: number, k: number) => `<g transform="translate(${x} 0) scale(${k})"><line x1="20" y1="0" x2="20" y2="${drop}" stroke="#c9a35a" stroke-width="1"/><g transform="translate(0 ${drop - 14})"><circle cx="20" cy="15" r="2.4" fill="none" stroke="#e0b866" stroke-width="1.2"/><path d="M12 30 Q20 14 28 30Z" fill="#e0b866"/><rect x="10" y="30" width="20" height="3" fill="#b88a3a"/><ellipse cx="20" cy="48" rx="17" ry="21" fill="#ffc861" opacity=".2"/><path d="M10 33h20l-3 30H13z" fill="#ffcc6a" opacity=".92"/><path d="M10 33h20l-3 30H13zM20 33v30M15 33l-1 30M25 33l1 30" fill="none" stroke="#b88a3a" stroke-width="1.1"/><path d="M13 63h14l-4 7h-6z" fill="#e0b866"/><circle cx="20" cy="73" r="2" fill="#e0b866"/></g></g>`;
const crescent = (x: number, y: number, s: number, c = "#f6d98c") => `<g transform="translate(${x} ${y}) scale(${s / 40})"><circle cx="20" cy="20" r="26" fill="${c}" opacity=".12"/><path fill="${c}" d="M26 4a17 17 0 1 0 10 28A14 14 0 1 1 26 4z"/></g>`;
const star = (x: number, y: number, s: number, c = "#ffe7a8") => `<path transform="translate(${x} ${y}) scale(${s / 20})" fill="${c}" d="M10 0l2.3 7.7L20 10l-7.7 2.3L10 20l-2.3-7.7L0 10l7.7-2.3z"/>`;
const diya = (x: number) => `<g transform="translate(${x} 0)"><ellipse cx="17" cy="9" rx="7" ry="10" fill="#ffd27a" opacity=".28"/><path d="M17 2c3 4 3 7 0 10-3-3-3-6 0-10z" fill="#ffb627"/><path d="M17 5.5c1.4 2.2 1.4 4 0 6-1.4-2-1.4-3.8 0-6z" fill="#fff3c4"/><path d="M3 14h28c-2 8-7 11-14 11S5 22 3 14z" fill="#c8642b"/><path d="M3 14h28" stroke="#f0a040" stroke-width="1.6"/><path d="M8 18h18" stroke="#f4c06a" stroke-width="1" stroke-dasharray="2 2"/></g>`;
const egg = (x: number, c: string, s: string) => `<g transform="translate(${x} 0)"><ellipse cx="12" cy="17" rx="10" ry="13" fill="${c}"/><path d="M3 15q4.5-3 9 0t9 0" stroke="${s}" stroke-width="2" fill="none"/><path d="M3.5 20q4.25 2.5 8.5 0t8.5 0" stroke="#fff" stroke-width="1.2" fill="none" opacity=".7"/></g>`;
const bat = (x: number, y: number, k: number) => `<g transform="translate(${x} ${y}) scale(${k})" fill="#120d17" stroke="rgba(255,255,255,.18)" stroke-width=".6"><path d="M32 10c-3-6-9-9-16-8 3 2 3 5 1 7-3-1-6 0-8 2 3 0 5 2 5 5-3 0-5 2-6 4 6-3 13-3 18 1 2-4 4-6 6-6s4 2 6 6c5-4 12-4 18-1-1-2-3-4-6-4 0-3 2-5 5-5-2-2-5-3-8-2-2-2-2-5 1-7-7-1-13 2-16 8z"/><circle cx="32" cy="12" r="3.4"/></g>`;

function burst(color: string, r: number) {
  let rays = "";
  for (let a = 0; a < 16; a++) {
    const ang = (a / 16) * Math.PI * 2, x2 = Math.cos(ang) * r, y2 = Math.sin(ang) * r;
    rays += `<line x1="${(x2 * .42).toFixed(1)}" y1="${(y2 * .42).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/><circle cx="${(x2 * 1.1).toFixed(1)}" cy="${(y2 * 1.1).toFixed(1)}" r="1.5" fill="${color}"/>`;
  }
  return S(r * 2.4, r * 2.4, `<g transform="translate(${r * 1.2} ${r * 1.2})">${rays}</g>`);
}
function fireworks(a: string, b: string, c: Corner): string {
  const top = c === "top-right";
  const big = top ? "top: calc(var(--season-top, 0px) + 18px); right: clamp(120px, 22vw, 420px)" : `bottom: 56px; ${side(c)}: clamp(72px, 7vw, 150px)`;
  const small = top ? "top: calc(var(--season-top, 0px) + 64px); right: clamp(40px, 12vw, 260px)" : `bottom: 12px; ${side(c)}: clamp(16px, 2.5vw, 48px)`;
  return `.ether-season::before, .ether-season::after {
  content: ""; position: fixed; pointer-events: none; opacity: 0; transform-origin: 50% 50%;
  animation: ether-season-burst 5.5s ease-out infinite;
}
.ether-season::before { ${big}; width: 96px; height: 96px; background: ${url(burst(a, 40))} no-repeat 0 0 / 96px 96px; }
.ether-season::after { ${small}; width: 72px; height: 72px; background: ${url(burst(b, 30))} no-repeat 0 0 / 72px 72px; animation-delay: 2.4s; }
@keyframes ether-season-burst { 0% { transform: scale(.15); opacity: 0; } 10% { opacity: 1; } 65% { opacity: .9; } 100% { transform: scale(1); opacity: 0; } }
`;
}

// ---------- the occasions ----------

export type Decoration = { accent: string; css: (style: Style, corner?: Corner) => string };

// "whisper" keeps only the colour and a thin line at the top; "touch" adds
// one ornament and a light motion; "celebrate" lets the motion fill the
// screen.
function pick(style: Style, accent: string, ornament: string, motion: string, line?: string) {
  const whisper = `.ether-season::before { content: ""; position: fixed; left: 0; right: 0; top: var(--season-top, 0px); height: 3px; pointer-events: none; background: ${line ?? accent}; opacity: .9; }\n`;
  if (style === "whisper") return whisper;
  if (style === "celebrate") return ornament + motion.replace(/mask-image: [^;]+;/g, "mask-image: none;");
  return ornament + motion;
}

export const decorations: Record<string, Decoration> = {
  christmas: {
    accent: "#e3424f",
    css: (st, c: Corner = "bottom-right") => pick(st, "#e3424f", lights(["#ff5a5f", "#ffd166", "#6ee7a8", "#7cc4ff"]),
      sky({ shapes: [shapes.dot("#fff", 3), shapes.dot("#fff", 2.2), shapes.dot("#fff", 3.6), shapes.dot("#fff", 1.8)], dir: "down", seconds: 22, area: "top", size: [8, 14], layers: 6, opacity: .75, seed: 11 }),
      "repeating-linear-gradient(90deg,#e3424f 0 18px,#f4f1ea 18px 24px,#2f9e62 24px 42px,#f4f1ea 42px 48px)"),
  },
  "new-year": {
    accent: "#f2c14e",
    css: (st, c: Corner = "bottom-right") => st === "whisper" ? pick(st, "#f2c14e", "", "", "linear-gradient(90deg,#f2c14e,#ff8fab,#9bd4ff)") : fireworks("#f2c14e", "#ff8fab", c),
  },
  hanukkah: {
    accent: "#74b9ff",
    css: (st, c: Corner = "bottom-right") => {
      let candles = "";
      for (let i = 0; i < 9; i++) {
        const x = 8 + i * 14, tall = i === 4 ? 6 : 0;
        candles += `<rect x="${x}" y="${18 - tall}" width="5" height="${20 + tall}" rx="1" fill="#dbe7ff"/><ellipse cx="${x + 2.5}" cy="${12 - tall}" rx="5" ry="6" fill="#ffd166" opacity=".25"/><path d="M${x + 2.5} ${6 - tall}c2 3 2 5 0 8-2-3-2-5 0-8z" fill="#ffd166"/>`;
      }
      const menorah = S(140, 64, `${candles}<path d="M10 40h120M70 40v18M52 60h36" stroke="#c9d6ea" stroke-width="3" stroke-linecap="round"/>`);
      return pick(st, "#74b9ff", glowAfter(menorah, 140, 64, c, 2.6).replace(/::after/g, "::before"),
        sky({ shapes: [shapes.sparkle("#cfe3ff"), shapes.sparkle("#74b9ff")], dir: "down", seconds: 26, area: "top", size: [7, 11], opacity: .7, seed: 5 }));
    },
  },
  ramadan: {
    accent: "#f2c46b",
    css: (st, c: Corner = "bottom-right") => pick(st, "#f2c46b",
      hanging(S(150, 120, `${fanous(4, 40, .85)}${fanous(46, 26, .66)}${crescent(96, 34, 40)}${star(86, 30, 9)}${star(140, 70, 7)}${star(124, 86, 6)}`), 150, 120, c),
      sky({ shapes: [shapes.sparkle("#ffe7a8"), shapes.dot("#ffe7a8", 1.8)], dir: "down", seconds: 34, area: "top", size: [6, 10], opacity: .55, seed: 3 })),
  },
  "eid-al-fitr": {
    accent: "#57c48b",
    css: (st, c: Corner = "bottom-right") => pick(st, "#57c48b", lights(["#ffd27a", "#fff1c1", "#ffd27a", "#8fe3b5"], "#38443d"),
      glowAfter(S(70, 70, `${crescent(14, 10, 46)}${star(6, 8, 9)}`), 70, 70, c)),
  },
  "eid-al-adha": {
    accent: "#4fb58a",
    css: (st, c: Corner = "bottom-right") => pick(st, "#4fb58a", lights(["#ffd27a", "#fff1c1", "#ffd27a", "#9ad8ff"], "#38443d"),
      glowAfter(S(70, 70, `${crescent(14, 10, 46)}${star(6, 8, 9)}`), 70, 70, c)),
  },
  "lunar-new-year": {
    accent: "#e8b04a",
    css: (st, c: Corner = "bottom-right") => pick(st, "#e8b04a", hanging(S(80, 80, `${lanternCN(0)}${lanternCN(44)}`), 80, 80, c),
      sky({ shapes: [shapes.sparkle("#ffd27a"), shapes.dot("#ff6b6b", 2)], dir: "down", seconds: 30, area: "top", size: [6, 10], opacity: .6, seed: 8 })),
  },
  "mid-autumn": {
    accent: "#f7d488",
    css: (st, c: Corner = "bottom-right") => pick(st, "#f7d488",
      glowAfter(S(160, 160, `<defs><radialGradient id="m" cx=".4" cy=".4" r=".6"><stop offset="0" stop-color="#fff6d8"/><stop offset=".6" stop-color="#f2d58a"/><stop offset="1" stop-color="#e2b75a"/></radialGradient><radialGradient id="g"><stop offset=".55" stop-color="#f7d488" stop-opacity=".35"/><stop offset="1" stop-color="#f7d488" stop-opacity="0"/></radialGradient></defs><circle cx="80" cy="80" r="80" fill="url(#g)"/><circle cx="80" cy="80" r="44" fill="url(#m)"/><circle cx="66" cy="70" r="7" fill="#e2b75a" opacity=".35"/><circle cx="92" cy="94" r="5" fill="#e2b75a" opacity=".3"/>`), 160, 160, c, 7).replace(/::after/g, "::before"),
      sky({ shapes: [shapes.sparkle("#fff1c1")], dir: "down", seconds: 40, area: "top", size: [5, 8], opacity: .5, seed: 2, layers: 3 })),
  },
  diwali: {
    accent: "#ffb627",
    css: (st, c: Corner = "bottom-right") => pick(st, "#ffb627",
      glowAfter(S(130, 30, `${diya(0)}${diya(48)}${diya(96)}`), 130, 30, c, 1.8).replace(/::after/g, "::before"),
      sky({ shapes: [shapes.sparkle("#ffd27a"), shapes.dot("#ffb627", 1.8)], dir: "down", seconds: 28, area: "top", size: [6, 10], opacity: .65, seed: 9 })),
  },
  holi: {
    accent: "#ff5fa2",
    css: (st, c: Corner = "bottom-right") => st === "whisper" ? pick(st, "#ff5fa2", "", "", "linear-gradient(90deg,#ff5fa2,#ffd43b,#4dd4ff,#8ce99a)") : `.ether-season::after {
  content: ""; position: fixed; left: 0; right: 0; top: -12vh; height: 46vh; pointer-events: none; filter: blur(34px); opacity: .42;
  background: radial-gradient(closest-side, #ff5fa2, transparent) 62% 30% / 30vw 30vw no-repeat, radial-gradient(closest-side, #ffd43b, transparent) 80% 60% / 22vw 22vw no-repeat, radial-gradient(closest-side, #4dd4ff, transparent) 45% 20% / 26vw 26vw no-repeat, radial-gradient(closest-side, #8ce99a, transparent) 95% 15% / 18vw 18vw no-repeat;
  animation: ether-season-holi 14s ease-in-out infinite alternate;
}
@keyframes ether-season-holi { to { background-position: 58% 40%, 86% 50%, 40% 30%, 92% 25%; } }
`,
  },
  vesak: {
    accent: "#f6c453",
    css: (st, c: Corner = "bottom-right") => pick(st, "#f6c453", "", sky({ shapes: [shapes.lotus("#ffd27a"), shapes.lotus("#ffb3c7")], dir: "up", seconds: 30, area: "right", size: [16, 22], opacity: .7, seed: 6 })),
  },
  valentines: {
    accent: "#ff7a9c",
    css: (st, c: Corner = "bottom-right") => pick(st, "#ff7a9c", "", sky({ shapes: [shapes.heart("#ff7a9c"), shapes.heart("#ffb3c7"), shapes.heart("#ff4d79")], dir: "up", seconds: 26, area: "right", size: [10, 16], opacity: .75, seed: 14 })),
  },
  "st-patricks": {
    accent: "#40c057",
    css: (st, c: Corner = "bottom-right") => pick(st, "#40c057", "", sky({ shapes: [shapes.clover("#51cf66"), shapes.clover("#2f9e44")], dir: "down", seconds: 26, area: "top", size: [11, 16], opacity: .8, seed: 17 })),
  },
  carnival: {
    accent: "#b25cff",
    css: (st, c: Corner = "bottom-right") => pick(st, "#b25cff", bunting(["#b25cff", "#ffd43b", "#20c997", "#ff6b6b", "#4dabf7"]),
      sky({ shapes: [shapes.confetti("#ffd43b"), shapes.confetti("#b25cff"), shapes.confetti("#20c997"), shapes.confetti("#ff6b6b")], dir: "down", seconds: 18, area: "top", size: [10, 14], opacity: .8, seed: 21 })),
  },
  easter: {
    accent: "#c8a2ff",
    css: (st, c: Corner = "bottom-right") => pick(st, "#c8a2ff",
      `.ether-season::before {
  content: ""; position: fixed; ${side(c)}: clamp(24px, 6vw, 120px); bottom: 0; width: 112px; height: 30px; pointer-events: none;
  background: ${url(S(112, 30, `${egg(0, "#ffd6e7", "#ff8fb1")}${egg(28, "#d0ebff", "#74c0fc")}${egg(56, "#d3f9d8", "#69db7c")}${egg(84, "#fff3bf", "#ffd43b")}`))} no-repeat 0 0 / 112px 30px;
  animation: ether-season-peek 9s ease-in-out infinite;
}
@keyframes ether-season-peek { 0%, 70%, 100% { transform: translateY(22px); } 80%, 92% { transform: translateY(0); } }
`, sky({ shapes: [shapes.petal("#ffc9de"), shapes.petal("#fff0f6")], dir: "down", seconds: 28, area: "top", size: [12, 17], opacity: .75, seed: 4 })),
  },
  "easter-orthodox": { accent: "#9bd17b", css: (st, c: Corner = "bottom-right") => decorations.easter.css(st, c).replace(/#c8a2ff/g, "#9bd17b") },
  nowruz: {
    accent: "#69db7c",
    css: (st, c: Corner = "bottom-right") => pick(st, "#69db7c", "", sky({ shapes: [shapes.petal("#ffc9de"), shapes.petal("#ffffff"), shapes.leaf("#8ce99a")], dir: "down", seconds: 30, area: "top", size: [12, 17], opacity: .7, seed: 12 })),
  },
  passover: {
    accent: "#4dabf7",
    css: (st, c: Corner = "bottom-right") => pick(st, "#4dabf7", lights(["#e7f1ff", "#4dabf7", "#e7f1ff", "#a5d8ff"]), ""),
  },
  "rosh-hashanah": {
    accent: "#e8a13a",
    css: (st, c: Corner = "bottom-right") => pick(st, "#e8a13a", "", sky({ shapes: [shapes.sparkle("#ffd27a"), shapes.dot("#e8a13a", 2)], dir: "down", seconds: 32, area: "top", size: [6, 10], opacity: .6, seed: 13 })),
  },
  halloween: {
    accent: "#ff8a2b",
    css: (st, c: Corner = "bottom-right") => pick(st, "#ff8a2b",
      `.ether-season::before {
  content: ""; position: fixed; left: 0; top: calc(var(--season-top, 0px) + 70px); width: 120px; height: 56px; pointer-events: none;
  background: ${url(S(120, 56, `${bat(0, 4, .62)}${bat(58, 26, .42)}`))} no-repeat 0 0 / 120px 56px;
  animation: ether-season-bats 16s linear infinite;
}
@keyframes ether-season-bats { 0% { transform: translate(-140px, 10px); opacity: 0; } 6% { opacity: .9; } 30% { transform: translate(30vw, -16px); } 55% { transform: translate(58vw, 14px); } 75% { transform: translate(100vw, -8px); opacity: .9; } 76%, 100% { transform: translate(110vw, 0); opacity: 0; } }
`,
      `.ether-season::after {
  content: ""; position: fixed; right: 0; top: var(--season-top, 0px); width: 120px; height: 120px; pointer-events: none; opacity: .22;
  background: ${url(S(100, 100, `<g stroke="#e8e4f2" stroke-width=".8" fill="none"><path d="M100 0L20 80M100 0L0 40M100 0L60 100M100 0L0 0M100 0L100 100"/><path d="M84 0Q86 10 100 16M68 0Q70 22 100 32M50 0Q54 34 100 52M30 0Q38 48 100 74"/></g>`))} no-repeat 0 0 / 120px 120px;
}
`),
  },
  "dia-de-muertos": {
    accent: "#ff9f1c",
    css: (st, c: Corner = "bottom-right") => pick(st, "#ff9f1c", bunting(["#ff5d8f", "#ffb627", "#4cc9f0", "#9b5de5", "#80ed99"], true),
      sky({ shapes: [shapes.petal("#ff9f1c"), shapes.petal("#ffb627")], dir: "down", seconds: 28, area: "top", size: [11, 16], opacity: .7, seed: 15 })),
  },
  "thanksgiving-us": {
    accent: "#e8873a",
    css: (st, c: Corner = "bottom-right") => pick(st, "#e8873a", "", sky({ shapes: [shapes.leaf("#e8873a"), shapes.leaf("#c2552d"), shapes.leaf("#e0b04a")], dir: "down", seconds: 28, area: "top", size: [12, 17], opacity: .8, seed: 18 })),
  },
  "thanksgiving-ca": { accent: "#d9480f", css: (st, c: Corner = "bottom-right") => decorations["thanksgiving-us"].css(st, c).replace(/#e8873a/g, "#d9480f") },
  birthday: {
    accent: "#ff8fb1",
    css: (st, c: Corner = "bottom-right") => pick(st, "#ff8fb1",
      `.ether-season::before {
  content: ""; position: fixed; ${side(c)}: clamp(16px, 4vw, 96px); bottom: -34px; width: 68px; height: 90px; pointer-events: none; opacity: .85;
  background: ${url(S(90, 120, `<g transform="translate(0 30) scale(1.6)">${shapes.balloon("#ff8fb1")}</g><g transform="translate(30 0) scale(1.9)">${shapes.balloon("#ffd166")}</g><g transform="translate(56 40) scale(1.4)">${shapes.balloon("#74c0fc")}</g>`))} no-repeat 0 0 / 68px 90px;
  animation: ether-season-float 7s ease-in-out infinite;
}
@keyframes ether-season-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-14px); } }
`, sky({ shapes: [shapes.confetti("#ff8fb1"), shapes.confetti("#ffd166"), shapes.confetti("#74c0fc"), shapes.confetti("#8ce99a"), shapes.confetti("#b197fc")], dir: "down", seconds: 16, area: "top", size: [10, 14], opacity: .85, seed: 23, layers: 5 })),
  },
};

// Ether's birthday, the server's birthday and Esmail EL BoB's birthday wear
// the birthday look in their own colours.
decorations["ether-birthday"] = { accent: "#6ee7df", css: (st, c: Corner = "bottom-right") => decorations.birthday.css(st, c).replace(/#ff8fb1/g, "#6ee7df") };
decorations["server-birthday"] = { accent: "#b197fc", css: (st, c: Corner = "bottom-right") => decorations.birthday.css(st, c).replace(/#ff8fb1/g, "#b197fc") };
decorations["esmail-el-bob-birthday"] = { accent: "#ffa94d", css: (st, c: Corner = "bottom-right") => decorations.birthday.css(st, c).replace(/#ff8fb1/g, "#ffa94d") };

export const decorationIds = Object.keys(decorations);
