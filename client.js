// Contours — a full-bleed, slowly drifting topographic sheet for Tesserae.
//
// Nested contour lines of an imaginary terrain, drawn like a fine survey map:
// a heavier index contour every fifth line, elevation figures set along the
// lines, spot heights on the summits, graticule ticks and a thin river in the
// main valley. The land is deterministic: the seed option fixes its identity
// (where the massifs stand, how the river runs, the sheet's datum) and
// everything else is a smooth function of wall-clock time, so every refresh
// finds the same country, slightly changed.
//
// Live movement: when Tesserae shows the dashboard in a browser that stays open
// (live mode, ?live=1) the same sheet breathes. Summits wander, flanks swell and
// settle, and the lines slide with them. The clock simply runs continuously and
// faster; each frame is the same state function the still is drawn from.
// Anywhere else the widget is a still.
//
// How it is drawn: the height field is evaluated on a coarse grid of whole
// device pixels (a handful of moving peaks over prepared noise, so a frame is a
// few hundred thousand multiply-adds, never per-pixel work). Contours are
// traced through the grid cell by cell, joined into continuous polylines and
// stroked as smooth curves, one path per line weight.

// Map-minutes that pass per real second while live. A still sheet moves in
// real time (a summit takes hours to wander round its beat), which suits a
// panel that repaints every few minutes and is far too slow to watch.
const LIVE_RATE = 0.5;
// Live frames are drawn at most this often (ms). Nothing moves faster than a
// pixel or two a second, so a low frame rate is smooth and keeps a small
// computer cool.
const FRAME_MS = 62;
// One running clock for every sheet on the page, kept across re-renders so a
// data refresh (the host re-renders the widget) never makes the scene jump.
// The prepared sheets (static fields, river, furniture), kept across
// re-renders so a data refresh does not rebuild them.
const sheets = new Map();
let liveClock = null;
function liveMinutes(startMin) {
  if (!liveClock) liveClock = { m0: startMin, t0: performance.now() };
  return liveClock.m0 + ((performance.now() - liveClock.t0) / 1000) * LIVE_RATE;
}

export default function (shadow, ctx) {
  const o = (ctx.cell && ctx.cell.options) || {};
  const data = ctx.data || {};

  // ---------- time (server clock if present, else browser) ----------
  const nowMin = typeof data.now_min === "number" ? data.now_min : Date.now() / 60000;

  const SPEEDS = { calm: 0.4, gentle: 1, lively: 2.2 };
  const speed = SPEEDS[o.motion] || SPEEDS.gentle;
  // ctx.live is the host's flag; the window flag covers hosts that have live
  // mode but do not pass it to widgets yet.
  const reducedMotion =
    typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const live =
    !reducedMotion &&
    typeof requestAnimationFrame === "function" &&
    (ctx.live === true || (typeof window !== "undefined" && !!window.__TESSERAE_LIVE));
  // Map time. Minutes are folded into ten days so the arithmetic stays exact;
  // every period below divides 2880, so the fold is seamless at any pace.
  const mapTime = () => ((live ? liveMinutes(nowMin) : nowMin) % 14400) * speed;

  // ---------- palettes ----------
  // paper: the sheet. line / index: contours. text: figures. river, grid.
  // bands: hypsometric tints, low to high. shade / light: relief shading.
  // `cut` palettes are flat by nature: no greys, tints become dot screens.
  const PALETTES = {
    survey: {
      paper: "#efe7d3", line: "#a9794c", index: "#855329", text: "#6b4120",
      river: "#3f7fa3", grid: "#5d6468",
      bands: ["#cfdcb6", "#dde3bf", "#ebe6c6", "#ecdcb4", "#e3c99d", "#d8b68b", "#d0a985", "#e6d5c3", "#f3ece2"],
      shade: "#4a2f14", light: "#fffaf0", shadeO: 0.2, grain: 0.05,
    },
    ocean: {
      paper: "#dcebf0", line: "#3f7ea6", index: "#1f5682", text: "#1b4a72",
      river: "#0f3a5e", grid: "#5f7f93",
      bands: ["#6f9fc0", "#86b0cc", "#9dc1d7", "#b4d1e1", "#cae0ea", "#deedf1", "#eef6f5"],
      shade: "#0c2f52", light: "#ffffff", shadeO: 0.2, grain: 0.04,
    },
    forest: {
      paper: "#e4e9d5", line: "#5f7d4a", index: "#3c5a2e", text: "#2f4a24",
      river: "#3b7d9a", grid: "#5c6a56",
      bands: ["#a9c48f", "#bcd1a0", "#cfddb3", "#dfe6c5", "#ebe7c9", "#e4d6b0", "#d9c5a0", "#ece2cf"],
      shade: "#1f2f12", light: "#fbfff0", shadeO: 0.2, grain: 0.05,
    },
    dusk: {
      paper: "#2b2541", line: "#d98f7d", index: "#f6c493", text: "#fbd9ae",
      river: "#86b7e0", grid: "#8d7fa8",
      bands: ["#1e1a31", "#28223d", "#352a4a", "#463155", "#5b3a5e", "#734564", "#8c5368"],
      shade: "#0c0916", light: "#ffb38a", shadeO: 0.26, grain: 0.04,
    },
    blueprint: {
      paper: "#1c4583", line: "#c9dbf4", index: "#ffffff", text: "#ffffff",
      river: "#8fd0f2", grid: "#9db9e2",
      bands: ["#143565", "#183d73", "#1c4583", "#224f93", "#2859a3", "#2f64b3"],
      shade: "#081d3f", light: "#7fa9e6", shadeO: 0.22, grain: 0.035,
    },
    night: {
      paper: "#11151d", line: "#72809b", index: "#b6c2d8", text: "#d2dbea",
      river: "#58a3cf", grid: "#56617a",
      bands: ["#0a0d13", "#0f131b", "#151b27", "#1c2434", "#242e42", "#2d3a52"],
      shade: "#000000", light: "#8aa0c8", shadeO: 0.26, grain: 0.03,
    },
    ink: {
      paper: "#ffffff", line: "#000000", index: "#000000", text: "#000000",
      river: "#000000", grid: "#000000",
      bands: [], shade: "#000000", light: "#ffffff", shadeO: 0, grain: 0, cut: true,
    },
    gray: {
      paper: "#ececec", line: "#666666", index: "#333333", text: "#222222",
      river: "#1a1a1a", grid: "#555555",
      bands: ["#bcbcbc", "#cacaca", "#d7d7d7", "#e3e3e3", "#eeeeee", "#f8f8f8"],
      shade: "#000000", light: "#ffffff", shadeO: 0.2, grain: 0.04,
    },
    bwry: {
      paper: "#ffffff", line: "#000000", index: "#000000", text: "#d40000",
      river: "#d40000", grid: "#000000",
      bands: [], shade: "#000000", light: "#ffffff", shadeO: 0, grain: 0, cut: true, tint: "#ffd400",
    },
  };
  const pal = Object.assign({}, PALETTES[o.palette] || PALETTES.survey);
  // solid-colour mode for panels that dither gradients badly: flat paper, no
  // relief shading, no grain
  const soft = o.gradients !== false && !pal.cut;
  const STYLES = { lines: 1, bands: 1, hachures: 1 };
  const style = STYLES[o.style] ? o.style : "lines";
  // typical gap between neighbouring contours, in CSS pixels
  const DENSITIES = { sparse: 38, medium: 25, dense: 17 };
  const gap = DENSITIES[o.density] || DENSITIES.medium;
  // metres between contours: the index lines land on round figures
  const INTERVALS = { sparse: 40, medium: 20, dense: 10 };
  const interval = INTERVALS[o.density] || INTERVALS.medium;
  const wantLabels = o.labels !== false;
  const wantRiver = o.river !== false;
  const wantGrid = o.grid !== false;

  // ---------- helpers ----------
  function fnv(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }
  function mulberry(a) {
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const sheetSeed = fnv(String(o.seed || "terra-incognita"));
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  function mix(a, b, t) {
    const A = rgb(a), B = rgb(b);
    return "rgb(" + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(",") + ")";
  }
  const rgba = (hex, a) => "rgba(" + rgb(hex).join(",") + "," + a.toFixed(3) + ")";
  const mod = (a, n) => ((a % n) + n) % n;

  // Gradient noise, smooth to the second derivative so its level lines carry
  // no trace of the lattice.
  function makeNoise(seed) {
    const r = mulberry(seed);
    const perm = new Uint8Array(512);
    for (let i = 0; i < 256; i++) perm[i] = i;
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      const t = perm[i];
      perm[i] = perm[j];
      perm[j] = t;
    }
    for (let i = 0; i < 256; i++) perm[i + 256] = perm[i];
    const gx = new Float32Array(16), gy = new Float32Array(16);
    for (let i = 0; i < 16; i++) {
      gx[i] = Math.cos((i / 16) * TAU + 0.2);
      gy[i] = Math.sin((i / 16) * TAU + 0.2);
    }
    return function (x, y) {
      const xi = Math.floor(x), yi = Math.floor(y);
      const xf = x - xi, yf = y - yi;
      const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
      const w = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
      const X = xi & 255, Y = yi & 255;
      const a = perm[perm[X] + Y] & 15, b = perm[perm[X + 1] + Y] & 15;
      const c = perm[perm[X] + Y + 1] & 15, d = perm[perm[X + 1] + Y + 1] & 15;
      const n00 = gx[a] * xf + gy[a] * yf, n10 = gx[b] * (xf - 1) + gy[b] * yf;
      const n01 = gx[c] * xf + gy[c] * (yf - 1), n11 = gx[d] * (xf - 1) + gy[d] * (yf - 1);
      const top = n00 + (n10 - n00) * u, bot = n01 + (n11 - n01) * u;
      return (top + (bot - top) * w) * 1.5;
    };
  }

  // ---------- mount ----------
  shadow.innerHTML =
    `<style>.w{position:relative;box-sizing:border-box;width:100%;height:100%;` +
    `overflow:hidden;background:${pal.paper};line-height:0;}` +
    `.w canvas{display:block;width:100%;height:100%;}</style>` +
    `<div class="w"><canvas></canvas></div>`;
  const host = shadow.querySelector(".w");
  const canvas = host.querySelector("canvas");

  const FALLBACK = { xs: [180, 180], sm: [400, 300], md: [800, 480], lg: [1200, 800] };
  function measure() {
    const r = host.getBoundingClientRect();
    if (r.width >= 8 && r.height >= 8) return [r.width, r.height];
    const cell = ctx.cell || {};
    if (cell.w > 8 && cell.h > 8) return [cell.w, cell.h];
    return FALLBACK[cell.size] || FALLBACK.lg;
  }

  // Periods (map-minutes) the land moves to. All divide 2880.
  const PERIODS = [96, 120, 144, 160, 180, 192, 240, 288, 320, 360];
  const FONT = "system-ui, -apple-system, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

  // ---------- the sheet for one cell size ----------
  // Everything is laid out in units of the cell's short side, so the country
  // keeps its proportions at any size and an ultra-wide cell simply shows
  // more of it.
  function build(W, H) {
    const key = [W, H, live, o.palette, o.style, o.density, o.seed, o.labels, o.river, o.grid, o.gradients].join("|");
    const kept = sheets.get(key);
    if (kept) {
      canvas.width = kept.pw;
      canvas.height = kept.ph;
      const again = Object.create(kept);
      again.c = canvas.getContext("2d");
      return again;
    }
    const S = Math.min(W, H);
    const AX = W / S, AY = H / S, area = AX * AY;

    // --- canvas ---
    const dpr = (typeof window !== "undefined" && window.devicePixelRatio) || 1;
    // a live canvas is repainted many times a second: keep it to a few
    // megapixels however dense the screen is
    const budget = live ? 3.2e6 : 1.2e7;
    const k = Math.max(1, Math.min(dpr, 3, Math.sqrt(budget / (W * H))));
    const pw = Math.max(1, Math.round(W * k)), ph = Math.max(1, Math.round(H * k));
    canvas.width = pw;
    canvas.height = ph;
    const U = (S * pw) / W; // device pixels per unit

    // --- grid: whole device pixels per cell, so filled cells meet without seams ---
    const cs = live
      ? clamp(Math.round(Math.sqrt((pw * ph) / 42000)), 4, 14)
      : clamp(Math.round(Math.sqrt((pw * ph) / 110000)), 3, 10);
    const gw = Math.ceil(pw / cs) + 1, gh = Math.ceil(ph / cs) + 1;
    const nodes = gw * gh;

    // how many contour levels the land spans
    const N = clamp(Math.round((S + 80) / gap), 9, 96);

    // --- the main valley: a broad trough along a winding line from somewhere
    // inside the sheet to its far edge, deepening as it goes. The peaks keep
    // clear of it and the river finds its own way down it. ---
    const vr = mulberry(sheetSeed ^ 0x7a11);
    const wide = AX >= AY;
    const LA = wide ? AX : AY, SA = wide ? AY : AX; // long and short extents
    const GN = 44;
    const vx = new Float32Array(GN), vy = new Float32Array(GN);
    let valleyLine = null;
    {
      const flip = vr() < 0.5, flop = vr() < 0.5;
      let a0 = (0.06 + vr() * 0.16) * LA, b0 = (0.2 + vr() * 0.22) * SA, a1, b1;
      if (vr() < 0.5 || LA / SA < 1.25) {
        a1 = (0.7 + vr() * 0.22) * LA;
        b1 = SA + 0.2;
      } else {
        a1 = LA + 0.2;
        b1 = (0.58 + vr() * 0.28) * SA;
      }
      if (flip) { a0 = LA - a0; a1 = LA - a1; }
      if (flop) { b0 = SA - b0; b1 = SA - b1; }
      const len = Math.hypot(a1 - a0, b1 - b0);
      const nx = -(b1 - b0) / len, ny = (a1 - a0) / len;
      const waves = len * (0.95 + vr() * 0.5), ph = vr() * TAU, ph2 = vr() * TAU, ph3 = vr() * TAU;
      const swing = 0.1 + vr() * 0.06;
      // `fine` adds the river's own small bends to the valley's big ones
      valleyLine = (t, fine) => {
        let off = swing * Math.sin(Math.PI * waves * t + ph) + 0.03 * Math.sin(TAU * waves * 1.37 * t + ph2);
        if (fine) off += 0.011 * Math.sin(TAU * waves * 3.3 * t + ph3) + 0.006 * Math.sin(TAU * waves * 6.1 * t + ph);
        const a = a0 + (a1 - a0) * t + nx * off, b = b0 + (b1 - b0) * t + ny * off;
        return wide ? [a, b] : [b, a];
      };
      for (let i = 0; i < GN; i++) {
        const q = valleyLine(i / (GN - 1), false);
        vx[i] = q[0];
        vy[i] = q[1];
      }
    }
    const troughUnit = Math.hypot(vx[1] - vx[0], vy[1] - vy[0]) / Math.sqrt(Math.PI * 0.05);
    const trough = (x, y) => {
      let sum = 0;
      for (let i = 0; i < GN; i++) {
        const dx = x - vx[i], dy = y - vy[i], d2 = dx * dx + dy * dy;
        if (d2 < 0.5) sum += (0.08 + (0.24 * i) / GN) * Math.exp(-d2 / 0.05);
      }
      return -sum * troughUnit;
    };
    const valleyGap = (x, y) => {
      let best = 1e9;
      for (let i = 0; i < GN; i++) best = Math.min(best, (x - vx[i]) * (x - vx[i]) + (y - vy[i]) * (y - vy[i]));
      return Math.sqrt(best);
    };

    // --- peaks: one massif, a few lesser tops ---
    const pr = mulberry(sheetSeed ^ 0x9ea5);
    const count = clamp(Math.round(area * 2.3 + 0.6), 3, 9);
    const peaks = [];
    const tmp = [0, 0];
    for (let i = 0; i < count; i++) {
      const rank = i === 0 ? 0 : i < 1 + Math.ceil(count * 0.4) ? 1 : 2;
      const sig = rank === 0 ? 0.3 + pr() * 0.07 : rank === 1 ? 0.2 + pr() * 0.09 : 0.13 + pr() * 0.07;
      const amp = rank === 0 ? 1 : rank === 1 ? 0.56 + pr() * 0.26 : 0.3 + pr() * 0.2;
      let best = null, bestScore = -1e9;
      for (let c = 0; c < 70; c++) {
        const x = (-0.04 + pr() * 1.08) * AX, y = (-0.04 + pr() * 1.08) * AY;
        let score = Math.min(1.3, valleyGap(x, y) / (sig * 1.25 + 0.12));
        let near = 1e9;
        for (const q of peaks) near = Math.min(near, Math.hypot(x - q.bx, y - q.by) / (sig + q.sig));
        // every other top leans on an earlier one, so the land gathers into
        // ranges with saddles instead of a scatter of separate domes
        if (i > 0 && i % 2 === 1) score = Math.min(score, 1.2 - 2.2 * Math.abs(near - 0.72));
        else score = Math.min(score, near / 1.02);
        // the massif sits off-centre, well inside the sheet
        if (i === 0) score -= 0.9 * Math.hypot((x / AX - 0.5) * 0.9, (y / AY - 0.5) * 1.1) + (Math.abs(x / AX - 0.5) < 0.1 ? 0.25 : 0);
        score += pr() * 0.12;
        if (score > bestScore) { bestScore = score; best = [x, y]; }
      }
      const el = 1 + pr() * 0.75;
      const s3 = 0.1 + pr() * 0.1, s5 = 0.04 + pr() * 0.06, p3 = pr() * TAU, p5 = pr() * TAU;
      const pick = () => PERIODS[Math.floor(pr() * PERIODS.length)];
      peaks.push({
        bx: best[0], by: best[1], sig, amp0: amp, rot0: pr() * TAU, ea: Math.sqrt(el), eb: 1 / Math.sqrt(el),
        a3c: s3 * Math.cos(p3), a3s: s3 * Math.sin(p3), a5c: s5 * Math.cos(p5), a5s: s5 * Math.sin(p5),
        rho: (0.045 + pr() * 0.045) * (rank === 0 ? 0.7 : 1),
        P1: pick(), P2: pick(), P3: pick(), P4: pick(),
        f1: pr() * TAU, f2: pr() * TAU, f3: pr() * TAU, f4: pr() * TAU,
        // state for one moment
        cx: 0, cy: 0, amp: 0, c: 1, s: 0,
      });
    }
    // where every peak stands at map-time T (null = at rest, the mean position)
    function pose(T) {
      for (const p of peaks) {
        const moving = T !== null;
        p.cx = p.bx + (moving ? p.rho * Math.sin((TAU * T) / p.P1 + p.f1) : 0);
        p.cy = p.by + (moving ? p.rho * Math.sin((TAU * T) / p.P2 + p.f2) : 0);
        p.amp = p.amp0 * (1 + (moving ? 0.14 * Math.sin((TAU * T) / p.P3 + p.f3) : 0));
        const rot = p.rot0 + (moving ? 0.3 * Math.sin((TAU * T) / p.P4 + p.f4) : 0);
        p.c = Math.cos(rot);
        p.s = Math.sin(rot);
      }
    }
    // Height of the peaks alone. Each is a steep-shouldered dome, stretched,
    // and scalloped by angle so spurs and re-entrants run off the summit.
    function relief(x, y) {
      let h = 0;
      for (let i = 0; i < peaks.length; i++) {
        const p = peaks[i];
        const dx = x - p.cx, dy = y - p.cy;
        const lx = ((dx * p.c + dy * p.s) / p.sig) * p.eb, ly = ((dy * p.c - dx * p.s) / p.sig) * p.ea;
        const q = lx * lx + ly * ly;
        if (q >= 16) continue;
        const r = Math.sqrt(q) + 1e-9;
        const c1 = lx / r, s1 = ly / r, c2 = c1 * c1, s2 = s1 * s1;
        const c3 = c1 * (4 * c2 - 3), s3 = s1 * (3 - 4 * s2);
        const c5 = c1 * (16 * c2 * c2 - 20 * c2 + 5), s5 = s1 * (16 * s2 * s2 - 20 * s2 + 5);
        const m = 1 + (r / (r + 0.4)) * (p.a3c * c3 + p.a3s * s3 + p.a5c * c5 + p.a5s * s5);
        const e = r * m, win = 1 - q / 16;
        h += p.amp * Math.exp(-e * Math.sqrt(e)) * win * win;
      }
      return h;
    }

    // --- static fields ---
    const nr = mulberry(sheetSeed ^ 0x7e44);
    const nzW1 = makeNoise((sheetSeed ^ 0x1111) >>> 0), nzW2 = makeNoise((sheetSeed ^ 0x2222) >>> 0);
    const nzA = makeNoise((sheetSeed ^ 0x3333) >>> 0), nzB = makeNoise((sheetSeed ^ 0x4444) >>> 0);
    const ox = nr() * 50, oy = nr() * 50;
    // the whole country leans the way the valley drains (uphill is against the flow)
    const tiltA = Math.atan2(vy[0] - vy[GN - 1], vx[0] - vx[GN - 1]) + (nr() - 0.5) * 0.9;
    const tiltX = Math.cos(tiltA), tiltY = Math.sin(tiltA);
    const WARP = 0.11;
    const warpX = (x, y) => x + WARP * nzW1(x * 1.15 + ox, y * 1.15 + oy) + 0.02 * nzW2(x * 3.1 + oy, y * 3.1 + ox);
    const warpY = (x, y) => y + WARP * nzW2(x * 1.15 + ox, y * 1.15 + oy) + 0.02 * nzW1(x * 3.1 + oy, y * 3.1 + ox);
    const roughA = (x, y) => 0.085 * nzA(x * 1.5 + ox, y * 1.5 + oy) + 0.026 * nzA(x * 3.3 + 9 + ox, y * 3.3 + oy);
    const roughB = (x, y) => 0.085 * nzB(x * 1.5 + ox, y * 1.5 + oy) + 0.026 * nzB(x * 3.3 + 9 + ox, y * 3.3 + oy);
    const tilt = (x, y) => 0.2 * ((x - AX / 2) * tiltX + (y - AY / 2) * tiltY) / Math.max(AX, AY) + 0.06;
    // gullies: creases where a noise field changes sign, cut into the flanks
    const nzG = makeNoise((sheetSeed ^ 0x5555) >>> 0);
    const gully = (x, y) => {
      const a = nzG(x * 2.3 + oy, y * 2.3 + ox), b = nzG(x * 5.1 + ox + 7, y * 5.1 + oy);
      return Math.sqrt(a * a + 0.012) + 0.36 * Math.sqrt(b * b + 0.012);
    };
    // lowlands get their share of lines: the peaks' height is bent so the
    // foot of a mountain is not a blank plain under a black summit
    const BEND0 = Math.pow(0.05, 0.78);
    const bend = (t) => Math.pow(Math.max(0, t) + 0.05, 0.78) - BEND0;

    // the peaks' own range at rest, measured on a fixed lattice so the still
    // and the live sheet (which use different grids) agree on the datum
    pose(null);
    let lo = 1e9, hi = -1e9;
    for (let j = 0; j <= 40; j++) {
      for (let i = 0; i <= 40; i++) {
        const x = (i / 40) * AX, y = (j / 40) * AY;
        const h = relief(warpX(x, y), warpY(x, y));
        if (h < lo) lo = h;
        if (h > hi) hi = h;
      }
    }
    const span = Math.max(0.2, hi - lo);
    const VALLEY = 0.085;
    const ground = (x, y) => bend((relief(warpX(x, y), warpY(x, y)) - lo) / span) + roughA(x, y) + tilt(x, y) + trough(x, y);

    // --- the river: it rises a little way down the main valley and follows
    // it off the sheet. It stays where it is while the land moves; the land
    // is notched down to its bed so it always has a floor to run on. ---
    const RN = 160;
    const rx = new Float32Array(RN), ry = new Float32Array(RN), bed = new Float32Array(RN);
    for (let i = 0; i < RN; i++) {
      const q = valleyLine(0.1 + (0.9 * i) / (RN - 1), true);
      rx[i] = q[0];
      ry[i] = q[1];
      // the bed only ever falls
      const h = ground(q[0], q[1]);
      bed[i] = i === 0 ? h : Math.min(bed[i - 1] - 0.0011, h);
    }
    // distance to the river and how far along it, anywhere on the sheet
    const RT2 = 2 * 0.06 * 0.06;
    function riverAt(x, y, out) {
      let best = 1e9, ws = 0, wsum = 0;
      for (let i = 0; i < RN - 1; i++) {
        const ex = rx[i + 1] - rx[i], ey = ry[i + 1] - ry[i];
        const px = x - rx[i], py = y - ry[i];
        const t = clamp((px * ex + py * ey) / (ex * ex + ey * ey + 1e-12), 0, 1);
        const ddx = px - ex * t, ddy = py - ey * t;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 < best) best = d2;
        if (d2 < 0.07) {
          const w = Math.exp(-d2 / RT2) + 1e-12;
          wsum += w;
          ws += w * (i + t);
        }
      }
      out[0] = Math.sqrt(best);
      out[1] = wsum > 0 ? ws / wsum / (RN - 1) : 0.5;
    }
    // the land at rest, anywhere (for siting the label ladders)
    const atRest = ground;

    const wx = new Float32Array(nodes), wy = new Float32Array(nodes);
    const nA = new Float32Array(nodes), nB = new Float32Array(nodes), base = new Float32Array(nodes);
    const rm = new Float32Array(nodes), rp = new Float32Array(nodes), nG = new Float32Array(nodes);
    for (let j = 0, n = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++, n++) {
        const x = (i * cs) / U, y = (j * cs) / U;
        wx[n] = warpX(x, y);
        wy[n] = warpY(x, y);
        nA[n] = roughA(x, y);
        nB[n] = roughB(x, y);
        riverAt(x, y, tmp);
        base[n] = tilt(x, y) + trough(x, y);
        nG[n] = gully(wx[n], wy[n]);
        const s = tmp[1];
        rm[n] = Math.exp(-Math.pow(tmp[0] / VALLEY, 2)) * smooth(0.0, 0.2, s);
        const bi = Math.min(RN - 2, Math.floor(s * (RN - 1))), bt = s * (RN - 1) - bi;
        rp[n] = bed[bi] + (bed[bi + 1] - bed[bi]) * bt - 0.012 + 0.65 * Math.pow(tmp[0], 1.15);
      }
    }

    // --- sheet furniture ---
    const fr = mulberry(sheetSeed ^ 0xda7a);
    const k0 = 5 * (Math.ceil((0.35 * N) / 5) + 1 + Math.floor(fr() * 9)); // the datum, in contour intervals
    const lw = clamp(S / 760, 0.95, 1.55) * (pal.cut ? 1.12 : 1) * k; // a contour
    const fs = clamp(S * 0.0105 + 4.6, 7.5, 15.5) * k; // figures

    // Label ladders: fixed lines up the slopes; an index contour is labelled
    // where it crosses one. A figure slides along its ladder as the land
    // moves, and fades at the ends instead of popping.
    const ladders = [];
    if (wantLabels) {
      const want = clamp(Math.round(area * 2.6), 2, 9);
      const half = 0.19;
      for (let l = 0; l < want; l++) {
        let best = null, bestScore = -1e9;
        for (let c = 0; c < 60; c++) {
          const x = (0.1 + fr() * 0.8) * AX, y = (0.16 + fr() * 0.68) * AY;
          const e = 0.02;
          const gx = (atRest(x + e, y) - atRest(x - e, y)) / (2 * e), gy = (atRest(x, y + e) - atRest(x, y - e)) / (2 * e);
          const gm = Math.hypot(gx, gy);
          if (gm < 1e-6) continue;
          riverAt(x, y, tmp);
          // contours should run across the page here, on a slope that is
          // neither a plain nor a wall
          let score = Math.abs(gy) / gm + 0.5 * smooth(0.3, 1.0, gm) - 0.6 * smooth(2.2, 3.4, gm) + 0.6 * Math.min(0.3, tmp[0]);
          let near = 1e9;
          for (const q of ladders) near = Math.min(near, Math.hypot(x - q.x, y - q.y));
          score += 1.2 * Math.min(near, 0.6) + fr() * 0.1 - (near < 0.34 ? 5 : 0);
          if (score > bestScore) { bestScore = score; best = [x, y, gx / gm, gy / gm]; }
        }
        if (!best) continue;
        const M = Math.max(8, Math.ceil((2 * half * U) / cs));
        const px = new Float32Array(M), py = new Float32Array(M);
        for (let m = 0; m < M; m++) {
          const t = (m / (M - 1)) * 2 - 1;
          px[m] = (best[0] + best[2] * half * t) * U;
          py[m] = (best[1] + best[3] * half * t) * U;
        }
        ladders.push({ x: best[0], y: best[1], px, py, M, val: new Float32Array(M) });
      }
    }

    // Graticule: crosses where the grid lines meet, ticks along the edges.
    const grid = new Path2D();
    const gridNums = [];
    if (wantGrid) {
      const G = clamp(S / 3.4, 84, 300) * k;
      const gx0 = (0.3 + fr() * 0.5) * G - G, gy0 = (0.3 + fr() * 0.5) * G - G;
      const east = 10 + Math.floor(fr() * 70), north = 10 + Math.floor(fr() * 70);
      const arm = clamp(S * 0.008, 3.5, 7.5) * k, tick = arm * 1.5;
      const px = (v) => Math.round(v) + 0.5;
      for (let x = gx0, i = 0; x < pw + G; x += G, i++) {
        const X = px(x);
        if (X > 2 && X < pw - 2) {
          grid.moveTo(X, 0); grid.lineTo(X, tick);
          grid.moveTo(X, ph); grid.lineTo(X, ph - tick);
          gridNums.push([X + 3 * k, tick * 0.5 + fs * 0.42, String(mod(east + i, 100)).padStart(2, "0")]);
        }
        for (let q = 1; q < 5; q++) {
          const xm = px(x + (G * q) / 5);
          if (xm > 2 && xm < pw - 2) {
            grid.moveTo(xm, 0); grid.lineTo(xm, tick * 0.45);
            grid.moveTo(xm, ph); grid.lineTo(xm, ph - tick * 0.45);
          }
        }
        for (let y = gy0; y < ph + G; y += G) {
          const Y = px(y);
          if (X < arm * 2 || X > pw - arm * 2 || Y < arm * 2 || Y > ph - arm * 2) continue;
          grid.moveTo(X - arm, Y); grid.lineTo(X + arm, Y);
          grid.moveTo(X, Y - arm); grid.lineTo(X, Y + arm);
        }
      }
      for (let y = gy0, j = 0; y < ph + G; y += G, j++) {
        const Y = px(y);
        if (Y > 2 && Y < ph - 2) {
          grid.moveTo(0, Y); grid.lineTo(tick, Y);
          grid.moveTo(pw, Y); grid.lineTo(pw - tick, Y);
          if (Y > fs * 2.2) gridNums.push([tick * 0.5 + 1.5 * k, Y - 3 * k, String(mod(north - j, 100)).padStart(2, "0")]);
        }
        for (let q = 1; q < 5; q++) {
          const ym = px(y + (G * q) / 5);
          if (ym > 2 && ym < ph - 2) {
            grid.moveTo(0, ym); grid.lineTo(tick * 0.45, ym);
            grid.moveTo(pw, ym); grid.lineTo(pw - tick * 0.45, ym);
          }
        }
      }
    }

    // the river as a tapering ribbon
    const river = new Path2D(), riverBed = new Path2D();
    const ribbon = (path, grow) => {
      const L = [], R = [];
      for (let i = 0; i < RN; i++) {
        const a = Math.max(0, i - 1), b = Math.min(RN - 1, i + 1);
        let tx = rx[b] - rx[a], ty = ry[b] - ry[a];
        const tl = Math.hypot(tx, ty) || 1;
        tx /= tl;
        ty /= tl;
        const s = i / (RN - 1);
        const w = Math.max(0, lw * (0.3 + 1.25 * Math.pow(s, 0.7)) * (pal.cut ? 1.9 : 1) + grow);
        L.push([rx[i] * U - ty * w, ry[i] * U + tx * w]);
        R.push([rx[i] * U + ty * w, ry[i] * U - tx * w]);
      }
      path.moveTo(L[0][0], L[0][1]);
      for (let i = 1; i < RN; i++) path.lineTo(L[i][0], L[i][1]);
      for (let i = RN - 1; i >= 0; i--) path.lineTo(R[i][0], R[i][1]);
      path.closePath();
    };
    if (wantRiver) {
      ribbon(river, 0);
      // without a second colour the river is a double line: two banks and
      // open water, which no contour can be mistaken for
      if (pal.cut && !pal.tint) ribbon(riverBed, -lw * 0.95);
    }

    // hachure anchors: a loosely jittered lattice, fixed in the sheet
    let hax = null, hay = null;
    const hb = N >= 30 ? 2 : 1; // contour intervals per row of hachures
    if (style === "hachures") {
      const rowLen = hb * gap * 0.55 * k, pitch = (pal.cut ? 4.6 : 4.2) * k * clamp(S / 800, 0.8, 1.25);
      const a = Math.sqrt(rowLen * pitch);
      const hr = mulberry(sheetSeed ^ 0x4ac4);
      const cols = Math.ceil(pw / a) + 1, rows = Math.ceil(ph / a) + 1;
      hax = new Float32Array(cols * rows);
      hay = new Float32Array(cols * rows);
      for (let j = 0, n = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++, n++) {
          hax[n] = (i + (j % 2) * 0.5 + (hr() - 0.5) * 0.45) * a;
          hay[n] = (j + (hr() - 0.5) * 0.45) * a;
        }
      }
    }

    const c = canvas.getContext("2d");
    const sc = {
      W, H, S, U, k, pw, ph, cs, gw, gh, nodes, N, k0, lw, fs, c,
      peaks, pose, relief, bend, lo, span, wx, wy, nA, nB, base, rm, rp, nG,
      ladders, grid, gridNums, river, riverBed, hax, hay, hb,
      v: new Float32Array(nodes), vmin: 0, vmax: 0,
      // tracing scratch
      cellLo: new Int16Array((gw - 1) * (gh - 1)), cellHi: new Int16Array((gw - 1) * (gh - 1)),
      cellList: new Int32Array(1 << 16), lstart: new Int32Array(514), lfill: new Int32Array(514),
      linkA: new Int32Array(nodes * 2), linkB: new Int32Array(nodes * 2),
      stamp: new Int32Array(nodes * 2), seen: new Int32Array(nodes * 2), tick: 0,
      edges: new Int32Array(1 << 14),
      pts: new Float32Array(1 << 18), np: 0,
      polyStart: new Int32Array(1 << 13), polyLen: new Int32Array(1 << 13),
      polyLev: new Int16Array(1 << 13), polyClosed: new Uint8Array(1 << 13), polys: 0,
      speck: Math.max(lw * 9, wantLabels ? fs * 2.5 : 0),
      widths: new Map(), tones: new Map(), overlay: null, shadeCv: null, shadeCx: null, shadeImg: null,
    };
    if (soft) {
      sc.overlay = paintOverlay(sc);
      sc.shadeCv = document.createElement("canvas");
      sc.shadeCv.width = gw;
      sc.shadeCv.height = gh;
      sc.shadeCx = sc.shadeCv.getContext("2d");
      sc.shadeImg = sc.shadeCx.createImageData(gw, gh);
    }
    if (sheets.size >= 6) sheets.delete(sheets.keys().next().value);
    sheets.set(key, sc);
    return sc;
  }

  // ---------- the still parts: paper tooth and a darkening toward the edges ----------
  function paintOverlay(sc) {
    const { pw, ph, k, S } = sc;
    const layer = document.createElement("canvas");
    layer.width = pw;
    layer.height = ph;
    const c = layer.getContext("2d");
    const g = c.createRadialGradient(pw / 2, ph / 2, Math.min(pw, ph) * 0.35, pw / 2, ph / 2, Math.hypot(pw, ph) * 0.56);
    g.addColorStop(0, rgba(pal.shade, 0));
    g.addColorStop(1, rgba(pal.shade, 0.1));
    c.fillStyle = g;
    c.fillRect(0, 0, pw, ph);
    if (pal.grain > 0) {
      const gr = mulberry(sheetSeed ^ 0x9a17);
      const n = Math.min(30000, Math.round((pw * ph) / (k * k) / 55));
      const d = Math.max(1, S / 700) * k;
      const dark = rgba(pal.shade, pal.grain), lite = rgba(pal.light, pal.grain * 1.5);
      for (let i = 0; i < n; i++) {
        c.fillStyle = i % 3 ? dark : lite;
        c.fillRect(gr() * pw, gr() * ph, d * (0.6 + gr() * 1.6), d * (0.6 + gr() * 0.8));
      }
    }
    return layer;
  }

  // ---------- the land at one moment ----------
  function field(sc, T) {
    const { nodes, v, wx, wy, nA, nB, base, rm, rp, nG, N, lo, span, bend } = sc;
    sc.pose(T);
    const th = (TAU * T) / 240;
    const ca = Math.cos(th), sa = Math.sin(th);
    const swell = 0.012 * Math.sin((TAU * T) / 96);
    const relief = sc.relief;
    let mn = 1e9, mx = -1e9;
    for (let n = 0; n < nodes; n++) {
      const t = bend((relief(wx[n], wy[n]) - lo) / span);
      const flank = smooth(0.05, 0.4, t) * (1 - 0.6 * smooth(0.6, 1.05, t));
      let h = t - 0.085 * flank * nG[n] + ca * nA[n] + sa * nB[n] + base[n] + swell;
      // the river's corridor: the land is cut down to a bed that only ever
      // falls, with banks rising evenly either side, so a contour that meets
      // the river crosses it in a V pointing upstream. It only ever cuts:
      // ground already below the banks is left alone.
      const m = rm[n];
      if (m > 0.002) {
        const d = rp[n] - h;
        h += m * 0.5 * (d - Math.sqrt(d * d + 0.0004));
      }
      h *= N;
      v[n] = h;
      if (h < mn) mn = h;
      if (h > mx) mx = h;
    }
    sc.vmin = mn;
    sc.vmax = mx;
  }

  // height and slope at a pixel, read off the grid
  let sv = 0, sgx = 0, sgy = 0;
  function sample(sc, x, y) {
    const { gw, gh, cs, v } = sc;
    const fx = clamp(x / cs, 0, gw - 1.001), fy = clamp(y / cs, 0, gh - 1.001);
    const i = Math.floor(fx), j = Math.floor(fy), u = fx - i, w = fy - j;
    const n = j * gw + i;
    const a = v[n], b = v[n + 1], c = v[n + gw], d = v[n + gw + 1];
    sv = a + (b - a) * u + (c - a) * w + (a - b - c + d) * u * w;
    sgx = (b - a + (a - b - c + d) * w) / cs;
    sgy = (c - a + (a - b - c + d) * u) / cs;
  }

  // ---------- contours ----------
  // Every level is traced through the grid: each cell a line passes through
  // links two of its edges, and following the links gives whole polylines
  // (open ones run edge to edge, closed ones ring a top).
  function trace(sc) {
    const { gw, gh, cs, v, cellLo, cellHi, lstart, lfill, linkA, linkB, stamp, seen } = sc;
    const cw = gw - 1, ch = gh - 1;
    sc.np = 0;
    sc.polys = 0;
    const kLo = Math.ceil(sc.vmin), kHi = Math.min(Math.ceil(sc.vmax) - 1, kLo + 500);
    const nL = kHi - kLo + 1;
    if (nL <= 0) return;
    lstart.fill(0);
    let total = 0;
    for (let j = 0, cI = 0; j < ch; j++) {
      for (let i = 0, n = j * gw; i < cw; i++, n++, cI++) {
        const a = v[n], b = v[n + 1], c = v[n + gw], d = v[n + gw + 1];
        const mn = Math.min(a, b, c, d), mx = Math.max(a, b, c, d);
        const lo = Math.ceil(mn), hi = Math.min(Math.ceil(mx) - 1, kHi);
        cellLo[cI] = lo;
        cellHi[cI] = hi;
        for (let q = lo; q <= hi; q++) { lstart[q - kLo + 1]++; total++; }
      }
    }
    if (total > sc.cellList.length) sc.cellList = new Int32Array(total * 2);
    const cellList = sc.cellList;
    for (let q = 0; q < nL; q++) lstart[q + 1] += lstart[q];
    for (let q = 0; q <= nL; q++) lfill[q] = lstart[q];
    for (let cI = 0, cells = cw * ch; cI < cells; cI++) {
      for (let q = cellLo[cI]; q <= cellHi[cI]; q++) cellList[lfill[q - kLo]++] = cI;
    }
    if (sc.pts.length < total * 3 + 64) sc.pts = new Float32Array(total * 4 + 64);
    const pts = sc.pts;
    const minStep = cs * cs * 0.04;

    for (let q = 0; q < nL; q++) {
      const lev = kLo + q;
      const from = lstart[q], to = lstart[q + 1];
      if (to - from > sc.edges.length / 2) sc.edges = new Int32Array((to - from) * 4);
      const edges = sc.edges;
      const cur = ++sc.tick;
      let ne = 0;
      const link = (e, f) => {
        if (stamp[e] !== cur) {
          stamp[e] = cur;
          linkA[e] = f;
          linkB[e] = -1;
          edges[ne++] = e;
        } else linkB[e] = f;
      };
      const join = (e, f) => { link(e, f); link(f, e); };
      for (let z = from; z < to; z++) {
        const cI = cellList[z];
        const j = (cI / cw) | 0, i = cI - j * cw, n = j * gw + i;
        const a = v[n], b = v[n + 1], c = v[n + gw], d = v[n + gw + 1];
        const code = (a > lev ? 1 : 0) | (b > lev ? 2 : 0) | (d > lev ? 4 : 0) | (c > lev ? 8 : 0);
        const eT = 2 * n, eL = 2 * n + 1, eR = 2 * (n + 1) + 1, eB = 2 * (n + gw);
        switch (code) {
          case 1: case 14: join(eL, eT); break;
          case 2: case 13: join(eT, eR); break;
          case 3: case 12: join(eL, eR); break;
          case 4: case 11: join(eR, eB); break;
          case 6: case 9: join(eT, eB); break;
          case 7: case 8: join(eL, eB); break;
          case 5:
            if ((a + b + c + d) / 4 > lev) { join(eT, eR); join(eL, eB); }
            else { join(eL, eT); join(eR, eB); }
            break;
          case 10:
            if ((a + b + c + d) / 4 > lev) { join(eL, eT); join(eR, eB); }
            else { join(eT, eR); join(eL, eB); }
            break;
          default:
        }
      }
      // follow the links: open lines first (from their ends), then rings
      for (let pass = 0; pass < 2; pass++) {
        for (let z = 0; z < ne; z++) {
          const e0 = edges[z];
          if (seen[e0] === cur) continue;
          if (pass === 0 && linkB[e0] !== -1) continue;
          if (sc.polys >= sc.polyStart.length) break;
          const start = sc.np;
          let np = start, prev = -1, e = e0, closed = 0, lx = 1e9, ly = 1e9;
          let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
          while (true) {
            seen[e] = cur;
            const n = e >> 1;
            const i = n % gw, j = (n / gw) | 0;
            let x, y;
            if (e & 1) {
              const a = v[n], b = v[n + gw];
              x = i * cs;
              y = (j + (lev - a) / (b - a)) * cs;
            } else {
              const a = v[n], b = v[n + 1];
              x = (i + (lev - a) / (b - a)) * cs;
              y = j * cs;
            }
            const ddx = x - lx, ddy = y - ly;
            if (ddx * ddx + ddy * ddy > minStep) {
              pts[np * 2] = x;
              pts[np * 2 + 1] = y;
              np++;
              lx = x;
              ly = y;
              if (x < x0) x0 = x;
              if (x > x1) x1 = x;
              if (y < y0) y0 = y;
              if (y > y1) y1 = y;
            }
            let nx = linkA[e];
            if (nx === prev) nx = linkB[e];
            if (nx === -1) break;
            if (seen[nx] === cur) { closed = nx === e0 ? 1 : 0; break; }
            prev = e;
            e = nx;
          }
          const len = np - start;
          // a ring too small to read as a ring is a speck: leave it out
          if (len < 2 || (closed && (len < 4 || x1 - x0 + y1 - y0 < sc.speck))) continue;
          const id = sc.polys++;
          sc.polyStart[id] = start;
          sc.polyLen[id] = len;
          sc.polyLev[id] = lev;
          sc.polyClosed[id] = closed;
          sc.np = np;
        }
      }
    }
  }

  // a polyline as one smooth curve: through the midpoints, bending at the vertices
  function curve(path, pts, start, n, closed) {
    const o2 = start * 2;
    if (closed) {
      const lx = pts[o2 + (n - 1) * 2], ly = pts[o2 + (n - 1) * 2 + 1];
      path.moveTo((lx + pts[o2]) / 2, (ly + pts[o2 + 1]) / 2);
      for (let i = 0; i < n; i++) {
        const x = pts[o2 + i * 2], y = pts[o2 + i * 2 + 1];
        const j = i + 1 === n ? 0 : i + 1;
        const nx = pts[o2 + j * 2], ny = pts[o2 + j * 2 + 1];
        path.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
      }
      path.closePath();
      return;
    }
    path.moveTo(pts[o2], pts[o2 + 1]);
    for (let i = 1; i < n - 1; i++) {
      const x = pts[o2 + i * 2], y = pts[o2 + i * 2 + 1];
      path.quadraticCurveTo(x, y, (x + pts[o2 + i * 2 + 2]) / 2, (y + pts[o2 + i * 2 + 3]) / 2);
    }
    path.lineTo(pts[o2 + (n - 1) * 2], pts[o2 + (n - 1) * 2 + 1]);
  }

  // ---------- hypsometric tints ----------
  // what a band looks like at level `lev`: a flat colour, or for the cut
  // palettes a dot screen that thickens with height
  function tone(sc, lev) {
    let t = sc.tones.get(lev);
    if (t !== undefined) return t;
    const f = clamp(lev / sc.N, 0, 1);
    if (!pal.cut) {
      const stops = pal.bands, x = f * (stops.length - 1);
      const i = Math.min(stops.length - 2, Math.floor(x));
      t = mix(stops[i], stops[i + 1], x - i);
    } else {
      const cell = Math.max(4, Math.round(clamp(sc.S / 150, 4, 8) * sc.k));
      const tile = document.createElement("canvas");
      tile.width = tile.height = cell * 2;
      const c = tile.getContext("2d");
      let bg = pal.paper, dot = pal.line, cover = f * 0.24;
      if (pal.tint) {
        if (f < 0.22) cover = 0;
        else if (f < 0.5) { dot = pal.tint; cover = 0.2 + f * 0.6; }
        else { bg = pal.tint; dot = pal.river; cover = (f - 0.5) * 0.5; }
      }
      c.fillStyle = bg;
      c.fillRect(0, 0, cell * 2, cell * 2);
      if (cover > 0.012) {
        const r = Math.sqrt((cover * cell * cell * 2) / Math.PI);
        c.fillStyle = dot;
        for (const [x, y] of [[0, 0], [cell * 2, 0], [0, cell * 2], [cell * 2, cell * 2], [cell, cell]]) {
          c.beginPath();
          c.arc(x, y, r, 0, TAU);
          c.fill();
        }
      }
      t = sc.c.createPattern(tile, "repeat");
    }
    sc.tones.set(lev, t);
    return t;
  }
  // everything standing above `thr`, cell by cell; whole cells go in as runs
  function above(sc, thr) {
    const { gw, gh, cs, v } = sc;
    const p = new Path2D();
    const cw = gw - 1, ch = gh - 1;
    for (let j = 0; j < ch; j++) {
      const y0 = j * cs, y1 = y0 + cs;
      let run = -1;
      for (let i = 0, n = j * gw; i < cw; i++, n++) {
        const a = v[n] - thr, b = v[n + 1] - thr, c = v[n + gw] - thr, d = v[n + gw + 1] - thr;
        if (a > 0 && b > 0 && c > 0 && d > 0) {
          if (run < 0) run = i;
          continue;
        }
        if (run >= 0) {
          p.rect(run * cs, y0, (i - run) * cs, cs);
          run = -1;
        }
        if (a <= 0 && b <= 0 && c <= 0 && d <= 0) continue;
        const x0 = i * cs, x1 = x0 + cs;
        let first = true;
        const put = (x, y) => {
          if (first) { p.moveTo(x, y); first = false; } else p.lineTo(x, y);
        };
        if (a > 0) put(x0, y0);
        if (a > 0 !== b > 0) put(x0 + (a / (a - b)) * cs, y0);
        if (b > 0) put(x1, y0);
        if (b > 0 !== d > 0) put(x1, y0 + (b / (b - d)) * cs);
        if (d > 0) put(x1, y1);
        if (d > 0 !== c > 0) put(x1 - (d / (d - c)) * cs, y1);
        if (c > 0) put(x0, y1);
        if (c > 0 !== a > 0) put(x0, y1 - (c / (c - a)) * cs);
        p.closePath();
      }
      if (run >= 0) p.rect(run * cs, y0, (cw - run) * cs, cs);
    }
    return p;
  }
  function tints(sc) {
    const { c, pw, ph, N, k0 } = sc;
    const step = N >= 30 ? 5 : N >= 16 ? 3 : 2;
    const first = Math.ceil((sc.vmin + k0) / step) * step - k0;
    c.fillStyle = tone(sc, first - step);
    c.fillRect(0, 0, pw, ph);
    for (let lev = first; lev < sc.vmax; lev += step) {
      c.fillStyle = tone(sc, lev);
      c.fill(above(sc, lev));
    }
  }

  // relief shading, lit from the north-west as on any printed sheet: one
  // pixel per grid node, stretched smooth over the canvas
  function shading(sc) {
    const { c, gw, gh, cs, v, k } = sc;
    const img = sc.shadeImg, px = img.data;
    const L = rgb(pal.light), D = rgb(pal.shade);
    const gain = (5.2 * gap) / (cs / k) / 25;
    for (let j = 0, n = 0, z = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++, n++, z += 4) {
        const gx = v[i < gw - 1 ? n + 1 : n] - v[i > 0 ? n - 1 : n];
        const gy = v[j < gh - 1 ? n + gw : n] - v[j > 0 ? n - gw : n];
        let s = (gx + gy) * 0.35 * gain;
        s = s / (1 + Math.abs(s));
        if (s > 0) {
          px[z] = L[0]; px[z + 1] = L[1]; px[z + 2] = L[2];
          px[z + 3] = s * pal.shadeO * 255 * 0.9;
        } else {
          px[z] = D[0]; px[z + 1] = D[1]; px[z + 2] = D[2];
          px[z + 3] = -s * pal.shadeO * 255;
        }
      }
    }
    sc.shadeCx.putImageData(img, 0, 0);
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = "high";
    c.drawImage(sc.shadeCv, -cs / 2, -cs / 2, gw * cs, gh * cs);
  }

  // ---------- hachures ----------
  // Short strokes down the slope, in rows between the form lines, heavier
  // where the ground is steeper and absent on the flat. Each stroke belongs
  // to a fixed anchor and spans the row its anchor stands in; it thins to
  // nothing as the anchor nears a row's edge, so rows slide without popping.
  function hachures(sc) {
    const { c, hax, hay, hb, lw, k } = sc;
    const NB = 5;
    const paths = [];
    for (let i = 0; i < NB; i++) paths.push(new Path2D());
    const typical = hb * gap * 0.55 * k, longest = typical * 2.1;
    for (let n = 0; n < hax.length; n++) {
      const x = hax[n], y = hay[n];
      sample(sc, x, y);
      const gm = Math.hypot(sgx, sgy);
      if (gm < 1e-6) continue;
      const row = hb / gm;
      if (row > longest) continue;
      const vb = sv / hb, f = vb - Math.floor(vb);
      const edge = smooth(0.04, 0.3, Math.min(f, 1 - f));
      const flat = 1 - smooth(longest * 0.55, longest, row);
      const steep = smooth(typical * 2.2, typical * 0.45, row);
      const w = (0.5 + 0.85 * steep) * edge * (0.55 + 0.45 * flat);
      if (w < (pal.cut ? 0.4 : 0.24)) continue;
      const ux = sgx / gm, uy = sgy / gm;
      // up to the row's top, down to its foot, each corrected once against
      // the real ground
      let up = ((1 - f) * hb) / gm, dn = (f * hb) / gm;
      const top = (Math.floor(vb) + 1) * hb, foot = Math.floor(vb) * hb;
      sample(sc, x + ux * up, y + uy * up);
      up = clamp(up + (top - sv) / gm, up * 0.5, up * 1.6);
      sample(sc, x - ux * dn, y - uy * dn);
      dn = clamp(dn + (sv - foot) / gm, dn * 0.5, dn * 1.6);
      if (up + dn > longest) continue;
      // toward the flat a stroke shortens to a tick before it goes
      const trim = 0.86 * (0.22 + 0.78 * flat);
      up = Math.min(up, typical * 1.15);
      dn = Math.min(dn, typical * 1.15);
      const p = paths[Math.min(NB - 1, Math.floor((w / 1.35) * NB))];
      p.moveTo(x + ux * up * trim, y + uy * up * trim);
      p.lineTo(x - ux * dn * trim, y - uy * dn * trim);
    }
    c.strokeStyle = pal.line;
    c.lineCap = "butt";
    for (let i = 0; i < NB; i++) {
      // without greys a hair thinner than a pixel would break up: keep a floor
      c.lineWidth = Math.max(pal.cut ? Math.max(1, lw * 0.72) : 0, lw * 1.25 * ((i + 0.6) / NB) * 1.35);
      c.stroke(paths[i]);
    }
  }

  // ---------- figures ----------
  function textWidth(sc, str, font) {
    const key = font + str;
    let w = sc.widths.get(key);
    if (w === undefined) {
      sc.c.font = font;
      w = sc.c.measureText(str).width;
      sc.widths.set(key, w);
    }
    return w;
  }
  // Summits: the grid's local tops, placed between nodes by a quadratic fit
  // and faded by how sharp and how prominent each one is, so a top that
  // merges into its neighbour goes out gradually.
  function summits(sc) {
    const { gw, gh, cs, v, k, S, N, pw, ph, fs } = sc;
    const out = [];
    const ring = Math.max(2, Math.round((2.6 * gap * k) / cs));
    const unit = (S * k) / cs; // nodes per unit
    for (let j = 1; j < gh - 1; j++) {
      for (let i = 1, n = j * gw + 1; i < gw - 1; i++, n++) {
        const h = v[n];
        if (v[n - 1] >= h || v[n + 1] > h || v[n - gw] >= h || v[n + gw] > h) continue;
        if (v[n - gw - 1] >= h || v[n - gw + 1] >= h || v[n + gw - 1] > h || v[n + gw + 1] > h) continue;
        const fx = (v[n + 1] - v[n - 1]) / 2, fy = (v[n + gw] - v[n - gw]) / 2;
        const fxx = v[n + 1] - 2 * h + v[n - 1], fyy = v[n + gw] - 2 * h + v[n - gw];
        const fxy = (v[n + gw + 1] - v[n + gw - 1] - v[n - gw + 1] + v[n - gw - 1]) / 4;
        const det = fxx * fyy - fxy * fxy;
        let dx = 0, dy = 0;
        if (det > 1e-12) {
          dx = clamp(-(fyy * fx - fxy * fy) / det, -0.6, 0.6);
          dy = clamp(-(fxx * fy - fxy * fx) / det, -0.6, 0.6);
        }
        const lam = (fxx + fyy) / 2 + Math.sqrt(((fxx - fyy) * (fxx - fyy)) / 4 + fxy * fxy);
        const sharp = smooth(0.15, 1.6, (-lam * unit * unit) / N);
        let mean = 0;
        for (let q = 0; q < 8; q++) {
          const ii = clamp(Math.round(i + Math.cos((q * TAU) / 8) * ring), 0, gw - 1);
          const jj = clamp(Math.round(j + Math.sin((q * TAU) / 8) * ring), 0, gh - 1);
          mean += v[jj * gw + ii];
        }
        const proud = smooth(1.3, 2.6, h - mean / 8);
        const x = (i + dx) * cs, y = (j + dy) * cs;
        const inside = smooth(fs * 1.2, fs * 3, Math.min(x, y, pw - x - fs * 3, ph - y));
        const alpha = sharp * proud * inside;
        if (alpha > 0.02) out.push({ x, y, h: h + 0.5 * (fx * dx + fy * dy), alpha });
      }
    }
    return out;
  }

  // One frame at map-time T: the still and every live frame come from here.
  function draw(sc, T) {
    const { c, pw, ph, lw, fs, k, k0, pts } = sc;
    field(sc, T);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    if (style === "bands") tints(sc);
    else {
      c.fillStyle = pal.paper;
      c.fillRect(0, 0, pw, ph);
    }
    if (soft) {
      shading(sc);
      c.drawImage(sc.overlay, 0, 0);
    }

    // a figure that is arriving or leaving fades; a still has no
    // half-set type, so there it is either set or left out
    const vis = (a) => (live ? a : a >= 0.5 ? 1 : 0);
    const font = `500 ${fs.toFixed(2)}px ${FONT}`;
    const spotFont = `italic 500 ${(fs * 1.06).toFixed(2)}px ${FONT}`;
    const marks = []; // [x, y, angle, text, alpha, width, isSpot]
    let spots = [];
    if (wantLabels) {
      spots = summits(sc);
      for (const s of spots) {
        const a = vis(s.alpha);
        if (a <= 0.02) continue;
        const text = String(Math.round((s.h + k0) * interval));
        marks.push([s.x, s.y, 0, text, a, textWidth(sc, text, spotFont), 1]);
      }
      for (const L of sc.ladders) {
        const { px, py, M, val } = L;
        for (let m = 0; m < M; m++) {
          sample(sc, px[m], py[m]);
          val[m] = sv;
        }
        for (let m = 0; m < M - 1; m++) {
          const a = val[m], b = val[m + 1];
          if (a === b) continue;
          const loK = Math.ceil(Math.min(a, b)), hiK = Math.ceil(Math.max(a, b)) - 1;
          for (let lev = loK; lev <= hiK; lev++) {
            if (mod(lev + k0, 5) !== 0) continue;
            const t = (lev - a) / (b - a);
            const x = px[m] + (px[m + 1] - px[m]) * t, y = py[m] + (py[m + 1] - py[m]) * t;
            sample(sc, x, y);
            const gm = Math.hypot(sgx, sgy);
            if (gm < 1e-7) continue;
            let tx = -sgy / gm, ty = sgx / gm;
            if (tx < 0) { tx = -tx; ty = -ty; }
            const f = (m + t) / (M - 1);
            let alpha = smooth(0, 0.22, f) * smooth(1, 0.78, f);
            alpha *= smooth(0.45, 0.68, tx); // upright enough to read
            alpha *= smooth(fs * 0.5, fs * 0.9, 1 / gm); // room between the lines
            alpha *= smooth(fs * 1.5, fs * 3.5, Math.min(x, y, pw - x, ph - y));
            for (const s of spots) alpha *= 1 - s.alpha * (1 - smooth(fs * 3.6, fs * 6, Math.hypot(x - s.x - fs * 1.6, y - s.y)));
            // one figure per line in any neighbourhood, and no two in a heap
            const text = String((lev + k0) * interval);
            for (const q of marks) {
              if (q[6]) continue;
              const d = Math.hypot(x - q[0], y - q[1]);
              alpha *= 1 - q[4] * (1 - smooth(fs * 3, fs * 5, d));
              if (q[3] === text) alpha *= 1 - q[4] * (1 - smooth(sc.S * k * 0.22, sc.S * k * 0.3, d));
            }
            alpha = vis(alpha);
            if (alpha <= 0.02) continue;
            marks.push([x, y, Math.atan2(ty, tx), text, alpha, textWidth(sc, text, font), 0]);
          }
        }
      }
    }

    // line work, with a gap in every line where a figure sits
    c.save();
    if (marks.length) {
      const hole = new Path2D();
      hole.rect(0, 0, pw, ph);
      for (const m of marks) {
        const hw = ((m[5] + fs * 0.55) / 2) * Math.min(1, m[4] * 1.4), hh = fs * 0.56;
        const ca = Math.cos(m[2]), sa = Math.sin(m[2]);
        const cx = m[6] ? m[0] + fs * 0.75 + m[5] / 2 : m[0], cy = m[1];
        hole.moveTo(cx - ca * hw + sa * hh, cy - sa * hw - ca * hh);
        hole.lineTo(cx + ca * hw + sa * hh, cy + sa * hw - ca * hh);
        hole.lineTo(cx + ca * hw - sa * hh, cy + sa * hw + ca * hh);
        hole.lineTo(cx - ca * hw - sa * hh, cy - sa * hw + ca * hh);
        hole.closePath();
      }
      c.clip(hole, "evenodd");
    }
    if (wantGrid) {
      c.strokeStyle = pal.grid;
      c.globalAlpha = pal.cut ? 1 : 0.75;
      c.lineWidth = Math.max(1, Math.round(lw * 0.7));
      c.lineCap = "butt";
      c.stroke(sc.grid);
      c.globalAlpha = 1;
    }
    trace(sc);
    const thin = new Path2D(), heavy = new Path2D();
    for (let i = 0; i < sc.polys; i++) {
      const index = mod(sc.polyLev[i] + k0, 5) === 0;
      if (style === "hachures" && !index) continue;
      curve(index ? heavy : thin, pts, sc.polyStart[i], sc.polyLen[i], sc.polyClosed[i]);
    }
    c.lineJoin = "round";
    c.lineCap = "round";
    if (style === "hachures") {
      hachures(sc);
      c.lineCap = "round";
      c.strokeStyle = pal.index;
      c.lineWidth = lw * 1.1;
      c.stroke(heavy);
    } else {
      c.strokeStyle = pal.line;
      c.lineWidth = lw;
      c.stroke(thin);
      c.strokeStyle = pal.index;
      c.lineWidth = lw * 2.05;
      c.stroke(heavy);
    }
    c.restore();

    if (wantRiver) {
      c.fillStyle = pal.river;
      c.fill(sc.river);
      if (pal.cut && !pal.tint) {
        c.fillStyle = pal.paper;
        c.fill(sc.riverBed);
      }
    }

    // figures
    if (marks.length || sc.gridNums.length) {
      c.textAlign = "center";
      c.textBaseline = "alphabetic";
      c.fillStyle = pal.text;
      for (const m of marks) {
        c.globalAlpha = m[4];
        if (pal.cut && style === "bands") {
          // on a dot screen a figure needs clear paper under it
          const tx = m[6] ? m[0] + fs * 0.75 + m[5] / 2 : m[0];
          c.save();
          c.translate(tx, m[1]);
          c.rotate(m[2]);
          c.fillStyle = pal.paper;
          c.fillRect(-m[5] / 2 - fs * 0.22, -fs * 0.56, m[5] + fs * 0.44, fs * 1.12);
          c.restore();
          c.fillStyle = pal.text;
        }
        if (m[6]) {
          const r = fs * 0.36;
          c.beginPath();
          c.moveTo(m[0], m[1] - r * 1.05);
          c.lineTo(m[0] + r, m[1] + r * 0.7);
          c.lineTo(m[0] - r, m[1] + r * 0.7);
          c.closePath();
          c.fill();
          c.font = spotFont;
          c.fillText(m[3], m[0] + fs * 0.75 + m[5] / 2, m[1] + fs * 0.36);
        } else {
          c.font = font;
          c.save();
          c.translate(m[0], m[1]);
          c.rotate(m[2]);
          c.fillText(m[3], 0, fs * 0.355);
          c.restore();
        }
      }
      if (wantLabels && sc.gridNums.length) {
        c.globalAlpha = pal.cut ? 1 : 0.8;
        c.fillStyle = pal.grid;
        c.font = `500 ${(fs * 0.8).toFixed(2)}px ${FONT}`;
        c.textAlign = "left";
        for (const g of sc.gridNums) c.fillText(g[2], g[0], g[1]);
      }
      c.globalAlpha = 1;
    }
  }

  // ---------- render ----------
  let scene = null;
  function render() {
    const [W, H] = measure();
    if (!scene || Math.abs(scene.W - W) > 0.5 || Math.abs(scene.H - H) > 0.5) scene = build(W, H);
    draw(scene, mapTime());
  }
  render();
  // the cell may not have its final size on the first call: redraw when it does
  if (typeof ResizeObserver === "function") {
    new ResizeObserver(() => {
      if (!host.isConnected) return;
      const [W, H] = measure();
      if (scene && Math.abs(scene.W - W) <= 0.5 && Math.abs(scene.H - H) <= 0.5) return;
      render();
    }).observe(host);
  }

  if (!live) return;

  // ---------- live movement ----------
  // The loop redraws the sheet from the moving height field a few times a
  // second. It ends by itself when the host re-renders the widget (this
  // markup is replaced and a new render starts its own loop on the shared
  // clock).
  let last = 0;
  function frame(now) {
    if (!host.isConnected) return;
    if (now - last >= FRAME_MS) {
      last = now;
      render();
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
