var __plugin = (() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: true });
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

  // seasonal-themes/src/plugin.ts
  var plugin_exports = {};
  __export(plugin_exports, {
    buildOccasions: () => buildOccasions,
    collectionPlans: () => collectionPlans,
    handle: () => handle,
    keywordList: () => keywordList,
    parseDates: () => parseDates,
    validate: () => validate
  });

  // seasonal-themes/src/decorations.ts
  var corners = ["bottom-right", "bottom-left", "top-right"];
  function spot(c) {
    if (c === "top-right") return "top: calc(var(--season-top, 0px) + 10px); right: clamp(96px, 19vw, 360px)";
    return `bottom: 14px; ${side(c)}: clamp(16px, 2.5vw, 48px)`;
  }
  var side = (c) => c === "bottom-left" ? "left" : "right";
  var fit = (c, n) => Math.round(c === "top-right" ? n : n * 0.8);
  var url = (svg) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  function seeded(seed) {
    let s = seed % 2147483647 || 1;
    return () => (s = s * 16807 % 2147483647) / 2147483647;
  }
  var S = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`;
  var shapes = {
    dot: (c, r = 3) => `<circle cx="12" cy="12" r="${r}" fill="${c}"/>`,
    heart: (c) => `<path fill="${c}" d="M12 21s-8.5-5.3-10.6-10.1C-.2 6.9 2.4 2 6.6 2c2.3 0 4 1.3 5.4 3.2C13.4 3.3 15.1 2 17.4 2c4.2 0 6.8 4.9 5.2 8.9C20.5 15.7 12 21 12 21z"/>`,
    clover: (c) => `<g fill="${c}"><circle cx="12" cy="7" r="4.6"/><circle cx="7" cy="12.5" r="4.6"/><circle cx="17" cy="12.5" r="4.6"/></g><path d="M12 13c0 4 1 7 3 9" stroke="${c}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`,
    leaf: (c) => `<path fill="${c}" d="M20 3C9 3 3 9 4 19c0 0 1 1 2 1 9 0 15-6 14-17z"/><path d="M5 20C9 14 12 11 17 7" stroke="rgba(0,0,0,.25)" stroke-width="1.2" fill="none"/>`,
    petal: (c) => `<path fill="${c}" d="M12 2c4 4 5 9 0 18C7 11 8 6 12 2z"/>`,
    confetti: (c) => `<rect x="8" y="5" width="7" height="13" rx="1.2" fill="${c}" transform="rotate(28 12 12)"/>`,
    sparkle: (c) => `<path fill="${c}" d="M12 3l1.8 7.2L21 12l-7.2 1.8L12 21l-1.8-7.2L3 12l7.2-1.8z"/>`,
    balloon: (c) => `<ellipse cx="12" cy="9" rx="6.5" ry="8" fill="${c}"/><ellipse cx="9.5" cy="6" rx="1.6" ry="2.6" fill="#fff" opacity=".35"/><path d="M12 17q-2 3 1 7" stroke="rgba(255,255,255,.55)" stroke-width=".8" fill="none"/>`,
    lotus: (c) => `<ellipse cx="12" cy="13" rx="9" ry="7" fill="${c}" opacity=".25"/><path fill="${c}" d="M12 5c2.5 3 2.5 7 0 10-2.5-3-2.5-7 0-10zM5 9c3 .5 5.5 3 7 6-3.4.2-6.4-2-7-6zm14 0c-.6 4-3.6 6.2-7 6 1.5-3 4-5.5 7-6z"/>`
  };
  function sky(m) {
    const rnd = seeded(m.seed ?? 7);
    const tiles = [[523, 611], [397, 467], [613, 701], [349, 419], [457, 523], [571, 643]].slice(0, m.layers ?? 4);
    const [lo, hi] = m.size ?? [9, 15];
    const images = [], sizes = [], from = [], to = [];
    tiles.forEach(([w, h], i) => {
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
      const ox = Math.round(w * rnd()), oy = Math.round(h * rnd()), dx = Math.round((rnd() - 0.5) * 160);
      from.push(`${ox}px ${oy}px`);
      to.push(`${ox + dx}px ${m.dir === "down" ? oy + h : oy - h}px`);
    });
    const mask = m.area === "top" ? "linear-gradient(#000 0 30%, transparent 58%)" : m.area === "right" ? "linear-gradient(90deg, transparent 55%, #000 88%)" : "linear-gradient(#000 0 70%, transparent)";
    return `.ether-season::after {
  content: ""; position: fixed; inset: 0; pointer-events: none;
  background-image: ${images.join(", ")};
  background-size: ${sizes.join(", ")};
  background-position: ${from.join(", ")};
  -webkit-mask-image: ${mask}; mask-image: ${mask};
  opacity: ${m.opacity ?? 0.85};
  animation: ether-season-sky ${m.seconds}s linear infinite;
}
@keyframes ether-season-sky { to { background-position: ${to.join(", ")}; } }
`;
  }
  function lights(colors, wire = "#2c3442") {
    const w = 360, n = 9;
    let bulbs = "";
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * (w / n), t = x % 180 / 180, sag = 12 * 4 * t * (1 - t) + 3;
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
  function bunting(colors, picado = false) {
    const w = 420, n = 7;
    let flags = "";
    for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * (w / n), t = x % 210 / 210, sag = 9 * 4 * t * (1 - t) + 2, c = colors[i % colors.length], half = w / n * 0.38;
      flags += picado ? `<g transform="translate(${x.toFixed(1)} ${sag.toFixed(1)})"><path d="M${-half} 0h${2 * half}v17l-${half / 2} 4-${half / 2}-4-${half / 2} 4-${half / 2}-4z" fill="${c}" opacity=".92"/><circle cy="8" r="2.4" fill="#000" opacity=".35"/><circle cx="${-half * 0.55}" cy="6" r="1.3" fill="#000" opacity=".3"/><circle cx="${half * 0.55}" cy="6" r="1.3" fill="#000" opacity=".3"/><path d="M${-half * 0.6} 13h${half * 1.2}" stroke="#000" stroke-width="1" stroke-dasharray="2 2" opacity=".3"/></g>` : `<path d="M${(x - half).toFixed(1)} ${sag.toFixed(1)}L${(x + half).toFixed(1)} ${sag.toFixed(1)}L${x.toFixed(1)} ${(sag + 16).toFixed(1)}z" fill="${c}" opacity=".92"/>`;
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
  function hanging(svg, w, h, c = "top-right") {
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
  function glowAfter(svg, w, h, c, seconds = 5) {
    const W = fit(c, w), H = fit(c, h);
    return `.ether-season::after {
  content: ""; position: fixed; ${spot(c)}; width: ${W}px; height: ${H}px; pointer-events: none;
  background: ${url(svg)} no-repeat 0 0 / ${W}px ${H}px;
  animation: ether-season-glow ${seconds}s ease-in-out infinite;
}
@keyframes ether-season-glow { 0%,100% { opacity: .7; } 50% { opacity: 1; } }
`;
  }
  var lanternCN = (x) => `<g transform="translate(${x} 0)"><line x1="15" y1="0" x2="15" y2="22" stroke="#d6a64a" stroke-width="1.2"/><rect x="9" y="20" width="12" height="4" rx="1" fill="#d6a64a"/><ellipse cx="15" cy="38" rx="13" ry="15" fill="#d8262f"/><ellipse cx="11" cy="33" rx="6" ry="8" fill="#ffcf6b" opacity=".3"/><path d="M5 38h20M8 29q7 9 0 18M22 29q-7 9 0 18" stroke="#a5121c" stroke-width=".8" fill="none" opacity=".7"/><rect x="9" y="52" width="12" height="4" rx="1" fill="#d6a64a"/><path d="M13 56v14M15 56v16M17 56v14" stroke="#e4b04a" stroke-width="1"/></g>`;
  var fanous = (x, drop, k) => `<g transform="translate(${x} 0) scale(${k})"><line x1="20" y1="0" x2="20" y2="${drop}" stroke="#c9a35a" stroke-width="1"/><g transform="translate(0 ${drop - 14})"><circle cx="20" cy="15" r="2.4" fill="none" stroke="#e0b866" stroke-width="1.2"/><path d="M12 30 Q20 14 28 30Z" fill="#e0b866"/><rect x="10" y="30" width="20" height="3" fill="#b88a3a"/><ellipse cx="20" cy="48" rx="17" ry="21" fill="#ffc861" opacity=".2"/><path d="M10 33h20l-3 30H13z" fill="#ffcc6a" opacity=".92"/><path d="M10 33h20l-3 30H13zM20 33v30M15 33l-1 30M25 33l1 30" fill="none" stroke="#b88a3a" stroke-width="1.1"/><path d="M13 63h14l-4 7h-6z" fill="#e0b866"/><circle cx="20" cy="73" r="2" fill="#e0b866"/></g></g>`;
  var crescent = (x, y, s, c = "#f6d98c") => `<g transform="translate(${x} ${y}) scale(${s / 40})"><circle cx="20" cy="20" r="26" fill="${c}" opacity=".12"/><path fill="${c}" d="M26 4a17 17 0 1 0 10 28A14 14 0 1 1 26 4z"/></g>`;
  var star = (x, y, s, c = "#ffe7a8") => `<path transform="translate(${x} ${y}) scale(${s / 20})" fill="${c}" d="M10 0l2.3 7.7L20 10l-7.7 2.3L10 20l-2.3-7.7L0 10l7.7-2.3z"/>`;
  var diya = (x) => `<g transform="translate(${x} 0)"><ellipse cx="17" cy="9" rx="7" ry="10" fill="#ffd27a" opacity=".28"/><path d="M17 2c3 4 3 7 0 10-3-3-3-6 0-10z" fill="#ffb627"/><path d="M17 5.5c1.4 2.2 1.4 4 0 6-1.4-2-1.4-3.8 0-6z" fill="#fff3c4"/><path d="M3 14h28c-2 8-7 11-14 11S5 22 3 14z" fill="#c8642b"/><path d="M3 14h28" stroke="#f0a040" stroke-width="1.6"/><path d="M8 18h18" stroke="#f4c06a" stroke-width="1" stroke-dasharray="2 2"/></g>`;
  var egg = (x, c, s) => `<g transform="translate(${x} 0)"><ellipse cx="12" cy="17" rx="10" ry="13" fill="${c}"/><path d="M3 15q4.5-3 9 0t9 0" stroke="${s}" stroke-width="2" fill="none"/><path d="M3.5 20q4.25 2.5 8.5 0t8.5 0" stroke="#fff" stroke-width="1.2" fill="none" opacity=".7"/></g>`;
  var bat = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})" fill="#120d17" stroke="rgba(255,255,255,.18)" stroke-width=".6"><path d="M32 10c-3-6-9-9-16-8 3 2 3 5 1 7-3-1-6 0-8 2 3 0 5 2 5 5-3 0-5 2-6 4 6-3 13-3 18 1 2-4 4-6 6-6s4 2 6 6c5-4 12-4 18-1-1-2-3-4-6-4 0-3 2-5 5-5-2-2-5-3-8-2-2-2-2-5 1-7-7-1-13 2-16 8z"/><circle cx="32" cy="12" r="3.4"/></g>`;
  function burst(color, r) {
    let rays = "";
    for (let a = 0; a < 16; a++) {
      const ang = a / 16 * Math.PI * 2, x2 = Math.cos(ang) * r, y2 = Math.sin(ang) * r;
      rays += `<line x1="${(x2 * 0.42).toFixed(1)}" y1="${(y2 * 0.42).toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="1.8" stroke-linecap="round"/><circle cx="${(x2 * 1.1).toFixed(1)}" cy="${(y2 * 1.1).toFixed(1)}" r="1.5" fill="${color}"/>`;
    }
    return S(r * 2.4, r * 2.4, `<g transform="translate(${r * 1.2} ${r * 1.2})">${rays}</g>`);
  }
  function fireworks(a, b, c) {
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
  function pick(style, accent, ornament, motion, line) {
    const whisper = `.ether-season::before { content: ""; position: fixed; left: 0; right: 0; top: var(--season-top, 0px); height: 3px; pointer-events: none; background: ${line ?? accent}; opacity: .9; }
`;
    if (style === "whisper") return whisper;
    if (style === "celebrate") return ornament + motion.replace(/mask-image: [^;]+;/g, "mask-image: none;");
    return ornament + motion;
  }
  var decorations = {
    christmas: {
      accent: "#e3424f",
      css: (st, c = "bottom-right") => pick(
        st,
        "#e3424f",
        lights(["#ff5a5f", "#ffd166", "#6ee7a8", "#7cc4ff"]),
        sky({ shapes: [shapes.dot("#fff", 3), shapes.dot("#fff", 2.2), shapes.dot("#fff", 3.6), shapes.dot("#fff", 1.8)], dir: "down", seconds: 22, area: "top", size: [8, 14], layers: 6, opacity: 0.75, seed: 11 }),
        "repeating-linear-gradient(90deg,#e3424f 0 18px,#f4f1ea 18px 24px,#2f9e62 24px 42px,#f4f1ea 42px 48px)"
      )
    },
    "new-year": {
      accent: "#f2c14e",
      css: (st, c = "bottom-right") => st === "whisper" ? pick(st, "#f2c14e", "", "", "linear-gradient(90deg,#f2c14e,#ff8fab,#9bd4ff)") : fireworks("#f2c14e", "#ff8fab", c)
    },
    hanukkah: {
      accent: "#74b9ff",
      css: (st, c = "bottom-right") => {
        let candles = "";
        for (let i = 0; i < 9; i++) {
          const x = 8 + i * 14, tall = i === 4 ? 6 : 0;
          candles += `<rect x="${x}" y="${18 - tall}" width="5" height="${20 + tall}" rx="1" fill="#dbe7ff"/><ellipse cx="${x + 2.5}" cy="${12 - tall}" rx="5" ry="6" fill="#ffd166" opacity=".25"/><path d="M${x + 2.5} ${6 - tall}c2 3 2 5 0 8-2-3-2-5 0-8z" fill="#ffd166"/>`;
        }
        const menorah = S(140, 64, `${candles}<path d="M10 40h120M70 40v18M52 60h36" stroke="#c9d6ea" stroke-width="3" stroke-linecap="round"/>`);
        return pick(
          st,
          "#74b9ff",
          glowAfter(menorah, 140, 64, c, 2.6).replace(/::after/g, "::before"),
          sky({ shapes: [shapes.sparkle("#cfe3ff"), shapes.sparkle("#74b9ff")], dir: "down", seconds: 26, area: "top", size: [7, 11], opacity: 0.7, seed: 5 })
        );
      }
    },
    ramadan: {
      accent: "#f2c46b",
      css: (st, c = "bottom-right") => pick(
        st,
        "#f2c46b",
        hanging(S(150, 120, `${fanous(4, 40, 0.85)}${fanous(46, 26, 0.66)}${crescent(96, 34, 40)}${star(86, 30, 9)}${star(140, 70, 7)}${star(124, 86, 6)}`), 150, 120, c),
        sky({ shapes: [shapes.sparkle("#ffe7a8"), shapes.dot("#ffe7a8", 1.8)], dir: "down", seconds: 34, area: "top", size: [6, 10], opacity: 0.55, seed: 3 })
      )
    },
    "eid-al-fitr": {
      accent: "#57c48b",
      css: (st, c = "bottom-right") => pick(
        st,
        "#57c48b",
        lights(["#ffd27a", "#fff1c1", "#ffd27a", "#8fe3b5"], "#38443d"),
        glowAfter(S(70, 70, `${crescent(14, 10, 46)}${star(6, 8, 9)}`), 70, 70, c)
      )
    },
    "eid-al-adha": {
      accent: "#4fb58a",
      css: (st, c = "bottom-right") => pick(
        st,
        "#4fb58a",
        lights(["#ffd27a", "#fff1c1", "#ffd27a", "#9ad8ff"], "#38443d"),
        glowAfter(S(70, 70, `${crescent(14, 10, 46)}${star(6, 8, 9)}`), 70, 70, c)
      )
    },
    "lunar-new-year": {
      accent: "#e8b04a",
      css: (st, c = "bottom-right") => pick(
        st,
        "#e8b04a",
        hanging(S(80, 80, `${lanternCN(0)}${lanternCN(44)}`), 80, 80, c),
        sky({ shapes: [shapes.sparkle("#ffd27a"), shapes.dot("#ff6b6b", 2)], dir: "down", seconds: 30, area: "top", size: [6, 10], opacity: 0.6, seed: 8 })
      )
    },
    "mid-autumn": {
      accent: "#f7d488",
      css: (st, c = "bottom-right") => pick(
        st,
        "#f7d488",
        glowAfter(S(160, 160, `<defs><radialGradient id="m" cx=".4" cy=".4" r=".6"><stop offset="0" stop-color="#fff6d8"/><stop offset=".6" stop-color="#f2d58a"/><stop offset="1" stop-color="#e2b75a"/></radialGradient><radialGradient id="g"><stop offset=".55" stop-color="#f7d488" stop-opacity=".35"/><stop offset="1" stop-color="#f7d488" stop-opacity="0"/></radialGradient></defs><circle cx="80" cy="80" r="80" fill="url(#g)"/><circle cx="80" cy="80" r="44" fill="url(#m)"/><circle cx="66" cy="70" r="7" fill="#e2b75a" opacity=".35"/><circle cx="92" cy="94" r="5" fill="#e2b75a" opacity=".3"/>`), 160, 160, c, 7).replace(/::after/g, "::before"),
        sky({ shapes: [shapes.sparkle("#fff1c1")], dir: "down", seconds: 40, area: "top", size: [5, 8], opacity: 0.5, seed: 2, layers: 3 })
      )
    },
    diwali: {
      accent: "#ffb627",
      css: (st, c = "bottom-right") => pick(
        st,
        "#ffb627",
        glowAfter(S(130, 30, `${diya(0)}${diya(48)}${diya(96)}`), 130, 30, c, 1.8).replace(/::after/g, "::before"),
        sky({ shapes: [shapes.sparkle("#ffd27a"), shapes.dot("#ffb627", 1.8)], dir: "down", seconds: 28, area: "top", size: [6, 10], opacity: 0.65, seed: 9 })
      )
    },
    holi: {
      accent: "#ff5fa2",
      css: (st, c = "bottom-right") => st === "whisper" ? pick(st, "#ff5fa2", "", "", "linear-gradient(90deg,#ff5fa2,#ffd43b,#4dd4ff,#8ce99a)") : `.ether-season::after {
  content: ""; position: fixed; left: 0; right: 0; top: -12vh; height: 46vh; pointer-events: none; filter: blur(34px); opacity: .42;
  background: radial-gradient(closest-side, #ff5fa2, transparent) 62% 30% / 30vw 30vw no-repeat, radial-gradient(closest-side, #ffd43b, transparent) 80% 60% / 22vw 22vw no-repeat, radial-gradient(closest-side, #4dd4ff, transparent) 45% 20% / 26vw 26vw no-repeat, radial-gradient(closest-side, #8ce99a, transparent) 95% 15% / 18vw 18vw no-repeat;
  animation: ether-season-holi 14s ease-in-out infinite alternate;
}
@keyframes ether-season-holi { to { background-position: 58% 40%, 86% 50%, 40% 30%, 92% 25%; } }
`
    },
    vesak: {
      accent: "#f6c453",
      css: (st, c = "bottom-right") => pick(st, "#f6c453", "", sky({ shapes: [shapes.lotus("#ffd27a"), shapes.lotus("#ffb3c7")], dir: "up", seconds: 30, area: "right", size: [16, 22], opacity: 0.7, seed: 6 }))
    },
    valentines: {
      accent: "#ff7a9c",
      css: (st, c = "bottom-right") => pick(st, "#ff7a9c", "", sky({ shapes: [shapes.heart("#ff7a9c"), shapes.heart("#ffb3c7"), shapes.heart("#ff4d79")], dir: "up", seconds: 26, area: "right", size: [10, 16], opacity: 0.75, seed: 14 }))
    },
    "st-patricks": {
      accent: "#40c057",
      css: (st, c = "bottom-right") => pick(st, "#40c057", "", sky({ shapes: [shapes.clover("#51cf66"), shapes.clover("#2f9e44")], dir: "down", seconds: 26, area: "top", size: [11, 16], opacity: 0.8, seed: 17 }))
    },
    carnival: {
      accent: "#b25cff",
      css: (st, c = "bottom-right") => pick(
        st,
        "#b25cff",
        bunting(["#b25cff", "#ffd43b", "#20c997", "#ff6b6b", "#4dabf7"]),
        sky({ shapes: [shapes.confetti("#ffd43b"), shapes.confetti("#b25cff"), shapes.confetti("#20c997"), shapes.confetti("#ff6b6b")], dir: "down", seconds: 18, area: "top", size: [10, 14], opacity: 0.8, seed: 21 })
      )
    },
    easter: {
      accent: "#c8a2ff",
      css: (st, c = "bottom-right") => pick(
        st,
        "#c8a2ff",
        `.ether-season::before {
  content: ""; position: fixed; ${side(c)}: clamp(24px, 6vw, 120px); bottom: 0; width: 112px; height: 30px; pointer-events: none;
  background: ${url(S(112, 30, `${egg(0, "#ffd6e7", "#ff8fb1")}${egg(28, "#d0ebff", "#74c0fc")}${egg(56, "#d3f9d8", "#69db7c")}${egg(84, "#fff3bf", "#ffd43b")}`))} no-repeat 0 0 / 112px 30px;
  animation: ether-season-peek 9s ease-in-out infinite;
}
@keyframes ether-season-peek { 0%, 70%, 100% { transform: translateY(22px); } 80%, 92% { transform: translateY(0); } }
`,
        sky({ shapes: [shapes.petal("#ffc9de"), shapes.petal("#fff0f6")], dir: "down", seconds: 28, area: "top", size: [12, 17], opacity: 0.75, seed: 4 })
      )
    },
    "easter-orthodox": { accent: "#9bd17b", css: (st, c = "bottom-right") => decorations.easter.css(st, c).replace(/#c8a2ff/g, "#9bd17b") },
    nowruz: {
      accent: "#69db7c",
      css: (st, c = "bottom-right") => pick(st, "#69db7c", "", sky({ shapes: [shapes.petal("#ffc9de"), shapes.petal("#ffffff"), shapes.leaf("#8ce99a")], dir: "down", seconds: 30, area: "top", size: [12, 17], opacity: 0.7, seed: 12 }))
    },
    passover: {
      accent: "#4dabf7",
      css: (st, c = "bottom-right") => pick(st, "#4dabf7", lights(["#e7f1ff", "#4dabf7", "#e7f1ff", "#a5d8ff"]), "")
    },
    "rosh-hashanah": {
      accent: "#e8a13a",
      css: (st, c = "bottom-right") => pick(st, "#e8a13a", "", sky({ shapes: [shapes.sparkle("#ffd27a"), shapes.dot("#e8a13a", 2)], dir: "down", seconds: 32, area: "top", size: [6, 10], opacity: 0.6, seed: 13 }))
    },
    halloween: {
      accent: "#ff8a2b",
      css: (st, c = "bottom-right") => pick(
        st,
        "#ff8a2b",
        `.ether-season::before {
  content: ""; position: fixed; left: 0; top: calc(var(--season-top, 0px) + 70px); width: 120px; height: 56px; pointer-events: none;
  background: ${url(S(120, 56, `${bat(0, 4, 0.62)}${bat(58, 26, 0.42)}`))} no-repeat 0 0 / 120px 56px;
  animation: ether-season-bats 16s linear infinite;
}
@keyframes ether-season-bats { 0% { transform: translate(-140px, 10px); opacity: 0; } 6% { opacity: .9; } 30% { transform: translate(30vw, -16px); } 55% { transform: translate(58vw, 14px); } 75% { transform: translate(100vw, -8px); opacity: .9; } 76%, 100% { transform: translate(110vw, 0); opacity: 0; } }
`,
        `.ether-season::after {
  content: ""; position: fixed; right: 0; top: var(--season-top, 0px); width: 120px; height: 120px; pointer-events: none; opacity: .22;
  background: ${url(S(100, 100, `<g stroke="#e8e4f2" stroke-width=".8" fill="none"><path d="M100 0L20 80M100 0L0 40M100 0L60 100M100 0L0 0M100 0L100 100"/><path d="M84 0Q86 10 100 16M68 0Q70 22 100 32M50 0Q54 34 100 52M30 0Q38 48 100 74"/></g>`))} no-repeat 0 0 / 120px 120px;
}
`
      )
    },
    "dia-de-muertos": {
      accent: "#ff9f1c",
      css: (st, c = "bottom-right") => pick(
        st,
        "#ff9f1c",
        bunting(["#ff5d8f", "#ffb627", "#4cc9f0", "#9b5de5", "#80ed99"], true),
        sky({ shapes: [shapes.petal("#ff9f1c"), shapes.petal("#ffb627")], dir: "down", seconds: 28, area: "top", size: [11, 16], opacity: 0.7, seed: 15 })
      )
    },
    "thanksgiving-us": {
      accent: "#e8873a",
      css: (st, c = "bottom-right") => pick(st, "#e8873a", "", sky({ shapes: [shapes.leaf("#e8873a"), shapes.leaf("#c2552d"), shapes.leaf("#e0b04a")], dir: "down", seconds: 28, area: "top", size: [12, 17], opacity: 0.8, seed: 18 }))
    },
    "thanksgiving-ca": { accent: "#d9480f", css: (st, c = "bottom-right") => decorations["thanksgiving-us"].css(st, c).replace(/#e8873a/g, "#d9480f") },
    birthday: {
      accent: "#ff8fb1",
      css: (st, c = "bottom-right") => pick(
        st,
        "#ff8fb1",
        `.ether-season::before {
  content: ""; position: fixed; ${side(c)}: clamp(16px, 4vw, 96px); bottom: -34px; width: 68px; height: 90px; pointer-events: none; opacity: .85;
  background: ${url(S(90, 120, `<g transform="translate(0 30) scale(1.6)">${shapes.balloon("#ff8fb1")}</g><g transform="translate(30 0) scale(1.9)">${shapes.balloon("#ffd166")}</g><g transform="translate(56 40) scale(1.4)">${shapes.balloon("#74c0fc")}</g>`))} no-repeat 0 0 / 68px 90px;
  animation: ether-season-float 7s ease-in-out infinite;
}
@keyframes ether-season-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-14px); } }
`,
        sky({ shapes: [shapes.confetti("#ff8fb1"), shapes.confetti("#ffd166"), shapes.confetti("#74c0fc"), shapes.confetti("#8ce99a"), shapes.confetti("#b197fc")], dir: "down", seconds: 16, area: "top", size: [10, 14], opacity: 0.85, seed: 23, layers: 5 })
      )
    }
  };
  decorations["ether-birthday"] = { accent: "#6ee7df", css: (st, c = "bottom-right") => decorations.birthday.css(st, c).replace(/#ff8fb1/g, "#6ee7df") };
  decorations["server-birthday"] = { accent: "#b197fc", css: (st, c = "bottom-right") => decorations.birthday.css(st, c).replace(/#ff8fb1/g, "#b197fc") };
  decorations["esmail-el-bob-birthday"] = { accent: "#ffa94d", css: (st, c = "bottom-right") => decorations.birthday.css(st, c).replace(/#ff8fb1/g, "#ffa94d") };
  var decorationIds = Object.keys(decorations);

  // seasonal-themes/src/occasions.ts
  var kw = (id, name) => ({ id, name });
  var holiday = (id) => ({ holidays: [id] });
  var yearly = (from, to = from) => ({ dates: [{ from, to, yearly: true }] });
  var categories = [
    { id: "seasons", title: "Seasons and fun days", hint: "Fun days through the year, like New Year, Valentine's and Halloween." },
    { id: "christian", title: "Christian holidays", hint: "Days of the Christian year, like Christmas and Easter." },
    { id: "jewish", title: "Jewish holidays", hint: "Days of the Jewish year, like Hanukkah, Passover and Rosh Hashanah." },
    { id: "islamic", title: "Islamic holidays", hint: "Days of the Islamic year: Ramadan and both Eids." },
    { id: "asian", title: "Asian festivals", hint: "Festivals celebrated across Asia, such as Lunar New Year and Diwali." },
    { id: "world", title: "Around the world", hint: "Celebrations from other places, such as D\xEDa de Muertos and Nowruz." }
  ];
  var occasions = [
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
    { id: "dia-de-muertos", name: "D\xEDa de Muertos", category: "world", when: holiday("dia-de-muertos"), priority: 20, greeting: "Feliz D\xEDa de Muertos!", movies: [kw(209789, "day of the dead"), kw(322048, "dia de los muertos")], tv: [] },
    { id: "nowruz", name: "Nowruz", category: "world", when: holiday("nowruz"), priority: 20, greeting: "Happy Nowruz!", movies: [], tv: [] }
  ];
  var ETHER_BIRTHDAY = { date: "10-19", since: 2026 };
  var MASCOT_BIRTHDAY = { id: "esmail-el-bob-birthday", date: "04-10", name: "Esmail EL BoB's birthday", greeting: "Happy birthday, Esmail EL BoB!" };
  var BIRTHDAY_KEYWORDS = [kw(1421, "birthday")];
  var PRIORITY = { person: 100, mascot: 95, ether: 90, server: 80, custom: 40 };

  // seasonal-themes/src/plugin.ts
  var ok = (body) => ({ status: 200, body });
  var SURFACES = ["console", "portal", "jellyfin", "silo"];
  var HEX = /^#[0-9a-fA-F]{6}$/;
  function str(v) {
    return typeof v === "string" ? v.trim() : "";
  }
  function rows(v) {
    return Array.isArray(v) ? v.filter((r) => !!r && typeof r === "object" && !Array.isArray(r)) : [];
  }
  function readSettings(extra) {
    let raw = {};
    try {
      const s = ether.settings.get();
      if (s && typeof s === "object") raw = { ...s };
    } catch {
      raw = {};
    }
    if (extra) raw = { ...raw, ...extra };
    const bool = (k, d) => typeof raw[k] === "boolean" ? raw[k] : d;
    const style = ["whisper", "touch", "celebrate"].includes(str(raw.style)) ? str(raw.style) : "touch";
    const corner = corners.includes(str(raw.corner)) ? str(raw.corner) : "bottom-right";
    const surfaces = Array.isArray(raw.surfaces) ? raw.surfaces.filter((s) => SURFACES.includes(String(s))).map(String) : SURFACES;
    const enabled = /* @__PURE__ */ new Set();
    for (const c of categories) {
      if (!bool(`${c.id}_on`, true)) continue;
      const list = raw[`${c.id}_list`];
      const picked = Array.isArray(list) ? list.map(String) : occasions.filter((o) => o.category === c.id).map((o) => o.id);
      for (const id of picked) enabled.add(id);
    }
    return {
      style,
      corner,
      surfaces,
      greetings: bool("greetings", true),
      viewerChoice: bool("viewerChoice", true),
      collections: bool("collections", true),
      enabled,
      etherBirthday: bool("etherBirthday", true),
      serverBirthday: bool("serverBirthday", true),
      birthdays: rows(raw.birthdays),
      customize: rows(raw.customize),
      custom: rows(raw.custom)
    };
  }
  var MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
  function parseDates(text) {
    const parts = text.trim().split(/\s*(?:\bto\b|\buntil\b|\.\.|–|—|\s-\s)\s*/i);
    if (parts.length > 2 || !parts.every((p) => MMDD.test(p))) return null;
    const [from, to = from] = parts;
    const days = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    for (const p of [from, to]) {
      const [m, d] = p.split("-").map(Number);
      if (d > days[m - 1]) return null;
    }
    return { dates: [{ from, to, yearly: true }] };
  }
  function slug(s) {
    return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "occasion";
  }
  function look(id, s) {
    const d = decorations[id] ?? decorations["birthday"];
    return { accent: d.accent, css: d.css(s.style, s.corner) };
  }
  function keywordList(text) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const part of text.split(",")) {
      const name = part.trim().toLowerCase().slice(0, 60);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      out.push({ name });
    }
    return out.slice(0, 8);
  }
  function customized(o, s, key) {
    const row = s.customize.find((r) => str(r.occasion) === key);
    if (!row) return o;
    const out = { ...o };
    if (str(row.name)) out.name = str(row.name);
    const when = str(row.dates) ? parseDates(str(row.dates)) : null;
    if (when) out.when = when;
    if (HEX.test(str(row.accent))) out.accent = str(row.accent);
    if (str(row.greeting)) out.greeting = str(row.greeting);
    if (str(row.css)) out.css = String(row.css);
    const own = keywordList(str(row.keyword));
    if (own.length) {
      out.movies = own;
      out.tv = own;
    }
    return out;
  }
  function buildOccasions(s, installedAt, now = /* @__PURE__ */ new Date()) {
    const out = [];
    for (const o of occasions) {
      if (!s.enabled.has(o.id)) continue;
      out.push(customized({ id: o.id, name: o.name, when: o.when, priority: o.priority, ...look(o.look ?? o.id, s), greeting: o.greeting, movies: o.movies, tv: o.tv }, s, o.id));
    }
    const year = now.getFullYear();
    if (s.etherBirthday && year > ETHER_BIRTHDAY.since) {
      const base = look("ether-birthday", s);
      out.push(customized({
        id: "ether-birthday",
        name: "Ether's birthday",
        when: parseDates(ETHER_BIRTHDAY.date),
        priority: PRIORITY.ether,
        ...base,
        greeting: "Happy {ordinal} birthday, Ether!",
        since: ETHER_BIRTHDAY.since,
        movies: BIRTHDAY_KEYWORDS,
        tv: BIRTHDAY_KEYWORDS
      }, s, "ether-birthday"));
    }
    out.push({
      id: MASCOT_BIRTHDAY.id,
      name: MASCOT_BIRTHDAY.name,
      when: parseDates(MASCOT_BIRTHDAY.date),
      priority: PRIORITY.mascot,
      ...look(MASCOT_BIRTHDAY.id, s),
      greeting: MASCOT_BIRTHDAY.greeting,
      locked: true,
      movies: BIRTHDAY_KEYWORDS,
      tv: BIRTHDAY_KEYWORDS
    });
    const installed = /^(\d{4})-(\d{2}-\d{2})$/.exec(installedAt);
    if (s.serverBirthday && installed && year > Number(installed[1])) {
      out.push(customized({
        id: "server-birthday",
        name: "Server birthday",
        when: parseDates(installed[2]),
        priority: PRIORITY.server,
        ...look("server-birthday", s),
        greeting: "This server turns {years} today. Happy birthday!",
        since: Number(installed[1]),
        movies: BIRTHDAY_KEYWORDS,
        tv: BIRTHDAY_KEYWORDS
      }, s, "server-birthday"));
    }
    s.birthdays.forEach((r, i) => {
      const name = str(r.name);
      const when = parseDates(str(r.date));
      if (!name || !when) return;
      const viewer = Number(r.viewer);
      const person = customized({
        id: `birthday-${i + 1}`,
        name: `${name}'s birthday`,
        when,
        priority: PRIORITY.person,
        ...look("birthday", s),
        greeting: `Happy birthday, ${name}!`,
        movies: BIRTHDAY_KEYWORDS,
        tv: BIRTHDAY_KEYWORDS
      }, s, "birthday");
      person.name = `${name}'s birthday`;
      person.when = when;
      if (str(r.greeting)) person.greeting = str(r.greeting);
      if (Number.isInteger(viewer) && viewer > 0) person.viewers = [viewer];
      out.push(person);
    });
    const used = /* @__PURE__ */ new Set();
    s.custom.forEach((r) => {
      const name = str(r.name);
      const when = parseDates(str(r.dates));
      if (!name || !when) return;
      let id = `custom-${slug(name)}`;
      while (used.has(id)) id += "-x";
      used.add(id);
      const base = look(str(r.look) || "birthday", s);
      out.push({
        id,
        name,
        when,
        priority: PRIORITY.custom,
        accent: HEX.test(str(r.accent)) ? str(r.accent) : base.accent,
        css: str(r.css) ? String(r.css) : base.css,
        greeting: str(r.greeting) || `Happy ${name}!`,
        movies: keywordList(str(r.keyword)),
        tv: keywordList(str(r.keyword))
      });
    });
    if (!s.greetings) for (const o of out) o.greeting = "";
    return out;
  }
  function query(req, key) {
    const v = req.query?.[key];
    return Array.isArray(v) ? String(v[0] ?? "") : String(v ?? "");
  }
  function seasonsReply(req) {
    const s = readSettings();
    const list = buildOccasions(s, query(req, "installedAt"));
    return {
      surfaces: s.surfaces,
      // Ether lets each viewer switch themes off for themselves when this is on.
      viewerChoice: s.viewerChoice,
      occasions: list.map(({ movies: _m, tv: _t, ...o }) => o)
    };
  }
  function validate(raw) {
    const errors = {};
    rows(raw.birthdays).forEach((r, i) => {
      if (!str(r.name)) errors[`birthdays.${i}.name`] = "Add a name.";
      if (!parseDates(str(r.date)) || str(r.date).length !== 5) errors[`birthdays.${i}.date`] = "Use month-day, like 04-10.";
    });
    const seen = /* @__PURE__ */ new Set();
    rows(raw.customize).forEach((r, i) => {
      const id = str(r.occasion);
      if (!id) errors[`customize.${i}.occasion`] = "Pick an occasion.";
      else if (seen.has(id)) errors[`customize.${i}.occasion`] = "This occasion is already changed above.";
      seen.add(id);
      if (str(r.dates) && !parseDates(str(r.dates))) errors[`customize.${i}.dates`] = "Use 03-17 or 12-01 to 12-26.";
      if (str(r.accent) && !HEX.test(str(r.accent))) errors[`customize.${i}.accent`] = "Use a colour like #e3424f.";
    });
    rows(raw.custom).forEach((r, i) => {
      if (!str(r.name)) errors[`custom.${i}.name`] = "Add a name.";
      if (!parseDates(str(r.dates))) errors[`custom.${i}.dates`] = "Use 03-17 or 12-01 to 12-26.";
      if (str(r.accent) && !HEX.test(str(r.accent))) errors[`custom.${i}.accent`] = "Use a colour like #e3424f.";
    });
    return errors;
  }
  function isActive(when) {
    try {
      return Boolean(ether.calendar.active(when));
    } catch {
      return false;
    }
  }
  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
    return h.toString(36);
  }
  function collectionPlans(list, active) {
    const plans = /* @__PURE__ */ new Map();
    for (const o of list) {
      if (!o.movies?.length && !o.tv?.length) continue;
      const birthday = o.id.startsWith("birthday-") || o.id === "ether-birthday" || o.id === "server-birthday" || o.id === MASCOT_BIRTHDAY.id;
      const key = birthday ? "birthday" : o.id;
      const prev = plans.get(key);
      const on = active(o.when);
      if (prev) {
        prev.active = prev.active || on;
        continue;
      }
      plans.set(key, { key, name: birthday ? "Birthday" : o.name, movies: o.movies ?? [], tv: o.tv ?? [], accent: o.accent, active: on });
    }
    return [...plans.values()];
  }
  var keywordsOf = (plan, media) => media === "movie" ? plan.movies : plan.tv;
  function upsert(plan, media, show) {
    const id = `seasonal-${plan.key}-${media === "movie" ? "movies" : "tv"}`;
    const keywords = keywordsOf(plan, media);
    const spec = {
      id,
      name: `${plan.name} ${media === "movie" ? "movies" : "TV"}`,
      description: `Seasonal Themes: titles tagged ${keywords.map((k) => `"${k.name}"`).join(" or ")} on TMDB. Apps show it only while ${plan.name} lasts.`,
      mediaType: media,
      sources: keywords.map((k) => k.id ? { kind: "tmdbKeyword", id: k.id, label: k.name } : { kind: "tmdbKeyword", label: k.name }),
      match: "any",
      rules: [],
      exclude: [],
      sort: "popularity",
      sortDesc: true,
      limit: 60,
      refresh: plan.active ? "daily" : "weekly",
      artwork: { mode: "auto", ...plan.accent ? { accent: plan.accent } : {} },
      browseInApps: show
    };
    const digest = hash(JSON.stringify(spec));
    const kvKey = `collection:${id}`;
    let last = null;
    try {
      last = ether.kv.get(kvKey);
    } catch {
      last = null;
    }
    if (last === digest) return false;
    ether.collections.upsert(spec);
    try {
      ether.kv.put(kvKey, digest);
    } catch {
    }
    return true;
  }
  function syncCollections(all) {
    const s = readSettings();
    const plans = collectionPlans(buildOccasions(s, kvInstalledAt()), isActive);
    let changed = 0, total = 0;
    for (const plan of plans) {
      for (const media of ["movie", "show"]) {
        if (!keywordsOf(plan, media).length) continue;
        total++;
        const id = `seasonal-${plan.key}-${media === "movie" ? "movies" : "tv"}`;
        let exists = false;
        try {
          exists = ether.kv.get(`collection:${id}`) != null;
        } catch {
          exists = false;
        }
        if (!all && !exists && !(plan.active && s.collections)) continue;
        if (upsert(plan, media, s.collections && plan.active)) changed++;
      }
    }
    return { changed, total };
  }
  function kvInstalledAt() {
    try {
      return ether.kv.get("installedAt") ?? "";
    } catch {
      return "";
    }
  }
  function rememberInstalledAt(v) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
    try {
      if (ether.kv.get("installedAt") !== v) ether.kv.put("installedAt", v);
    } catch {
    }
  }
  function statusPage() {
    const s = readSettings();
    const list = buildOccasions(s, kvInstalledAt());
    const today = list.filter((o) => isActive(o.when)).sort((a, b) => b.priority - a.priority)[0];
    return {
      title: "Seasonal Themes",
      spec: {
        specVersion: 1,
        layout: "detail",
        header: [{ kind: "page-header", title: { $: "title" }, description: { $: "subtitle" } }],
        body: [
          { kind: "stat-tile", iconKey: "calendar", accent: "primary", label: "$t:page_today", value: { $: "today" } },
          { kind: "stat-tile", iconKey: "sparkles", accent: "primary", label: "$t:page_enabled", value: { $: "count" } },
          {
            kind: "panel",
            title: "$t:page_manage",
            blocks: [
              { kind: "text", content: "$t:page_sync_hint" },
              { kind: "widget", widget: "ether.actionButton", props: { label: "$t:page_sync", action: "syncCollections" } }
            ]
          }
        ]
      },
      data: {
        title: "Seasonal Themes",
        subtitle: "Holidays and birthdays decorate Ether, greet your viewers and bring their own collections.",
        today: today ? today.name : "No occasion today",
        count: String(list.length)
      }
    };
  }
  function handle(req) {
    try {
      if (req.path === "/ether/seasons") {
        rememberInstalledAt(query(req, "installedAt"));
        return ok(seasonsReply(req));
      }
      if (req.path === "/ether/configure") {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        return ok({ errors: validate(body) });
      }
      if (req.path === "/ether/health") return ok({ status: "ok" });
      if (req.path === "/ether/test") {
        const n = buildOccasions(readSettings(), kvInstalledAt()).length;
        return ok({ ok: true, message: `${n} occasions switched on.` });
      }
      if (req.path === "/ether/job/collections") return ok(syncCollections(false));
      if (req.path === "/ether/action/syncCollections") {
        const r = syncCollections(true);
        return ok({ toast: `Seasonal collections are up to date (${r.changed} changed).`, refresh: true });
      }
      if (req.path === "/ether/view/status") return ok(statusPage());
      return { status: 404, body: { error: { code: "not_found", message: "Route not found." } } };
    } catch (e) {
      return { status: 500, body: { error: { code: "internal", message: String(e?.message ?? e) } } };
    }
  }
  globalThis.handle = handle;
  return __toCommonJS(plugin_exports);
})();
