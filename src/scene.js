// A tiny 3D engine that "prints" the scene in characters: every point is rotated,
// projected, and the nearest one in each character cell wins (a depth buffer).
// The picture depends only on time, the build steps and the cursor.
import { buildModels, rng } from "./models.js";
import { textPixels } from "./font.js";
import { makePush } from "./push.js";
import qrcode from "qrcode-generator";

const RAMP = ".:-=+*#%@";
const GLYPHS = "01<>/{}[]=+*#;";
const SPARKS = ["✦", "*", ".", "✦", "+", "."];
const FONT = '"JetBrains Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
const TAU = Math.PI * 2;

export const STEPS = ["floor", "tree", "baubles", "presents", "star"];
const AUTO_AT = [0.5, 1.5, 4.5, 6.2, 8];

export const PALETTES = {
  classic: {
    leaves: ["#17513c", "#1f7a4d", "#35a85a", "#6fd36a", "#c4f58c"], shimmer: ["#4fe0c0", "#d9f26b", "#7fd8ff"],
    colors: ["#ff4d63", "#ffc94a", "#58b4ff", "#ff86cf"], floor: ["#8a6a2c", "#d9ab45", "#ffe39a"], star: "#ffe27a", text: "#ff7a80",
  },
  frost: {
    leaves: ["#234a74", "#35729f", "#56a3c6", "#93d5e8", "#e4faff"], shimmer: ["#c7b8ff", "#ffffff", "#8ff0ff"],
    colors: ["#ffffff", "#7fd0ff", "#b5a0ff", "#ffc9ee"], floor: ["#43628c", "#7fb0dc", "#dff2ff"], star: "#eaf6ff", text: "#a9dcff",
  },
  candy: {
    leaves: ["#6a2466", "#a53b86", "#da5ea4", "#ff98c6", "#ffd7ea"], shimmer: ["#7ff0d4", "#ffe38a", "#c9a6ff"],
    colors: ["#ffffff", "#ffd15c", "#66e8cc", "#ff4f8b"], floor: ["#8a3f6e", "#e07bb0", "#ffd3e8"], star: "#fff2a0", text: "#ff9fcb",
  },
  gold: {
    leaves: ["#5c3d14", "#8f6120", "#c28c30", "#efbd55", "#ffe9a8"], shimmer: ["#fff6d8", "#ff9e6b", "#ffd24a"],
    colors: ["#fff3d0", "#ff6f4e", "#ffbc3d", "#ff9d85"], floor: ["#7a5620", "#c99636", "#ffe6a0"], star: "#fff1b0", text: "#ffc966",
  },
};

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (v) => 1 - (1 - clamp(v)) ** 3;
const pop = (v) => { const k = clamp(v) - 1; return 1 + 2.7 * k ** 3 + 1.7 * k ** 2; };

const canvasOf = (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h });

function glowSprite(color) {
  const c = canvasOf(64, 64);
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, color + "cc");
  grad.addColorStop(0.35, color + "40");
  grad.addColorStop(1, color + "00");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

// Brighten a #rrggbb colour so every QR square stays easy for a phone camera to read
const lift = (hex) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * 0.6 + 255 * 0.4).toString(16).padStart(2, "0")).join("");
const DEFAULT_LINK = "https://github.com/neetikapaliwal98/ascii-christmas";
const MORPH = 2.2; // seconds for the tree to turn into the QR code and back

export function createScene({ width: W, height: H, name = "", palette = "classic", intro = false, auto = false, link = DEFAULT_LINK }) {
  const pal = PALETTES[palette] || PALETTES.classic;
  const tall = H > W;
  const M = buildModels();
  const START = intro ? 2.2 : 0;

  // Camera
  const unit = tall ? 94 : 66;              // pixels per world unit
  const groundY = tall ? 1350 : 822;
  const PITCH = 0.27, cosP = Math.cos(PITCH), sinP = Math.sin(PITCH), DIST = 34;

  // Character grid
  const cw = tall ? 10 : 8.5, ch = tall ? 14 : 12;
  const cols = Math.ceil(W / cw), rows = Math.ceil(H / ch);
  const size = cols * rows;
  const cellId = new Int32Array(size);
  const depth = new Float32Array(size), cellX = new Float32Array(size), cellY = new Float32Array(size), cellA = new Float32Array(size);
  const cellKey = new Array(size);

  // Each character + colour is drawn once, then stamped like a sticker.
  const atlas = new Map();
  const stamp = (key) => {
    let s = atlas.get(key);
    if (!s) {
      const w = Math.ceil(cw * 2), h = Math.ceil(ch * 2);
      s = canvasOf(w, h);
      const c = s.getContext("2d");
      c.font = `800 ${ch * 1.3}px ${FONT}`;
      c.textAlign = "center";
      c.textBaseline = "middle";
      c.fillStyle = key.slice(1);
      c.fillText(key[0], w / 2, h / 2);
      atlas.set(key, s);
    }
    return s;
  };

  // `g` is the main layer. While the QR code is showing, the loose decorations
  // (star, banner...) are drawn on a second layer so they can fade out.
  const layer = canvasOf(W, H), gMain = layer.getContext("2d");
  let g = gMain;
  const fxLayer = canvasOf(W, H), gFx = fxLayer.getContext("2d");

  // Loose characters (snow, star, text, sparkles) are cached as stickers too:
  // drawing text fresh every frame is what makes canvas slow.
  const stickers = new Map();
  const char = (glyph, color, px, x, y) => {
    const s = Math.max(6, Math.round(px / 3) * 3);
    const key = glyph + color + s;
    let c = stickers.get(key);
    if (!c) {
      c = canvasOf(Math.ceil(s * 1.4), Math.ceil(s * 1.4));
      const k = c.getContext("2d");
      k.font = `800 ${s}px ${FONT}`;
      k.textAlign = "center";
      k.textBaseline = "middle";
      k.fillStyle = color;
      k.fillText(glyph, c.width / 2, c.height / 2);
      stickers.set(key, c);
    }
    g.drawImage(c, x - c.width / 2, y - c.height / 2);
  };
  const bloom = canvasOf(W / 4, H / 4), bg = bloom.getContext("2d");
  const glows = pal.colors.map(glowSprite);
  const starGlow = glowSprite(pal.star), white = glowSprite("#ffffff");

  // ---------- Build steps ----------
  let times = auto ? AUTO_AT.map((v) => v + START) : [];
  let bursts = [];
  const since = (step, t) => (step < times.length && t >= times[step] ? t - times[step] : -1);

  // ---------- Cursor ----------
  let cursorAt = () => null;
  let yawAt = () => 0;                      // extra spin from dragging
  let sparks = [];
  const seeds = rng(77);

  function emit(from, to, t) {
    const dist = from ? Math.hypot(to.x - from.x, to.y - from.y) : 0;
    const n = Math.min(16, Math.max(2, Math.round(dist / 8)));
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      sparks.push({
        t, x: (from ? from.x + (to.x - from.x) * f : to.x) + (seeds() - 0.5) * 30,
        y: (from ? from.y + (to.y - from.y) * f : to.y) + (seeds() - 0.5) * 30,
        vx: (seeds() - 0.5) * 46, vy: (seeds() - 0.35) * 46,
        glyph: SPARKS[Math.floor(seeds() * SPARKS.length)],
        color: ["#fff6d5", "#ffd66b", "#ffffff", "#ffb3d9", "#a8dcff"][Math.floor(seeds() * 5)],
        size: (tall ? 26 : 22) + seeds() * 22, life: 0.8 + seeds() * 0.6,
      });
    }
  }

  // ---------- Banner under the tree ----------
  const banner = [];
  let textY = tall ? 1540 : 944;
  const addLine = (text, px, color, glyph) => {
    const { pixels, width } = textPixels(text);
    if (!width) return;
    const s = Math.min(px, (W * 0.9) / width);
    pixels.sort((a, b) => a.x - b.x || a.y - b.y);
    for (const p of pixels) banner.push({ x: W / 2 - (width * s) / 2 + (p.x + 0.5) * s, y: textY + (p.y + 0.5) * s, s, color, glyph });
    textY += 7 * s + s * 1.6;
  };
  if (tall) {
    addLine("MERRY", 12, pal.text, "#");
    addLine("CHRISTMAS", 12, pal.text, "#");
    addLine(name, 12, "#ffe9b0", "@");
  } else {
    addLine("MERRY CHRISTMAS", 8.5, pal.text, "#");
    addLine(name, 7, "#ffe9b0", "@");
  }

  // ---------- QR code: every tree character flies to a square of the code ----------
  const qr = qrcode(0, "M");
  qr.addData(link || DEFAULT_LINK);
  qr.make();
  const n = qr.getModuleCount();
  const pitch = Math.min(W * 0.68, H * 0.58) / n;
  const qx = W / 2 - (n * pitch) / 2, qy = H * 0.44 - (n * pitch) / 2;
  const targets = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!qr.isDark(r, c)) continue;
      const finder = (r < 7 && (c < 7 || c >= n - 7)) || (r >= n - 7 && c < 7);
      const h = (r * 31 + c * 17) % 100;
      targets.push({
        x: qx + (c + 0.5) * pitch, y: qy + (r + 0.5) * pitch, delay: (r / n) * 0.45,
        glyph: finder ? "@" : "#", color: finder ? pal.star : h < 22 ? "#ffffff" : lift(pal.colors[(r + c * 3) % 4]),
      });
    }
  }
  const T = targets.length;
  const scan = [];
  {
    const { pixels, width } = textPixels("SCAN ME");
    const s = Math.min(tall ? 13 : 8, (W * 0.8) / width);
    const y0 = qy + n * pitch + (tall ? 70 : 46);
    for (const p of pixels) scan.push({ x: W / 2 - (width * s) / 2 + (p.x + 0.5) * s, y: y0 + (p.y + 0.5) * s, s });
  }
  const scanY = qy + n * pitch + (tall ? 70 + 7 * 13 : 46 + 7 * 8) + (tall ? 60 : 44);
  const shortLink = (link || DEFAULT_LINK).replace(/^https?:\/\//, "");

  let qrTimes = [];                         // moments the QR code is switched on / off
  const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
  const ease3 = (v) => (v < 0.5 ? 4 * v * v * v : 1 - Math.pow(-2 * v + 2, 3) / 2);
  function qrProgress(t) {
    let cur = 0, dir = 0, from = 0;
    for (const e of qrTimes) {
      if (e > t) break;
      cur = clamp(cur + (dir * (e - from)) / MORPH);
      dir = dir > 0 ? -1 : 1;
      from = e;
    }
    return clamp(cur + (dir * (t - from)) / MORPH);
  }

  // One visible tree character on its way to its square. Which square it
  // heads for depends only on its id, so the flight is smooth while the tree spins.
  function morphCell(i, m) {
    const id = cellId[i], tg = targets[id % T];
    const local = clamp((m - tg.delay) / 0.55), e = ease3(local);
    const alpha = cellA[i] * (1 - smooth((local - 0.7) / 0.3));
    if (alpha <= 0.01) return;
    const sx = cellX[i], sy = cellY[i], dx = tg.x - sx, dy = tg.y - sy, len = Math.hypot(dx, dy) || 1;
    const bend = Math.sin(Math.PI * e) * (((Math.imul(id, 2654435761) >>> 0) % 1000) / 1000 - 0.5) * 220;
    const s = stamp(cellKey[i]);
    g.globalAlpha = alpha;
    g.drawImage(s, sx + dx * e - (dy / len) * bend - s.width / 2, sy + dy * e + (dx / len) * bend - s.height / 2);
  }

  function drawModules(t, m) {
    for (let j = 0; j < T; j++) {
      const tg = targets[j];
      const a = smooth((clamp((m - tg.delay) / 0.55) - 0.55) / 0.45);
      if (a <= 0) continue;
      g.globalAlpha = a * (0.92 + 0.08 * Math.sin(t * 3 + j));
      g.fillStyle = tg.color;                                  // solid square: this is what a phone camera reads
      g.fillRect(tg.x - pitch / 2, tg.y - pitch / 2, pitch + 0.6, pitch + 0.6);
      g.globalAlpha = a * 0.55;
      char(tg.glyph, "#0b0e22", pitch * 1.25, tg.x, tg.y);     // the code glyph, printed on top
    }
    g.globalAlpha = 1;
  }

  function drawScan(m) {
    const a = smooth((m - 0.75) / 0.25);
    if (a <= 0) return;
    g.globalAlpha = a;
    for (const p of scan) char("#", "#ffe9b0", p.s * 1.6, p.x, p.y);
    g.font = `800 ${tall ? 30 : 24}px ${FONT}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = "#d9cfae";
    g.fillText(shortLink, W / 2, scanY);
    g.globalAlpha = 1;
  }

  function draw(ctx, t, { pointer = false } = {}) {
    const m = qrProgress(t);
    let seq = 0;
    const spin = t * 0.42 + yawAt(t);
    const cos = Math.cos(spin), sin = Math.sin(spin);
    const push = makePush(cursorAt, t, Math.max(W, H) * 0.1);
    const halos = [];

    // World point -> screen position
    const project = (x, y, z) => {
      const rx = x * cos - z * sin, rz = x * sin + z * cos;
      const ry = y * cosP - rz * sinP, d = y * sinP + rz * cosP; // d grows toward the viewer
      const k = DIST / (DIST - d);
      return { x: W / 2 + rx * unit * k, y: groundY - ry * unit * k, d, k };
    };

    depth.fill(-1e9);
    const plot = (x, y, z, glyph, color, alpha = 1) => {
      const id = seq++;
      const p = project(x, y, z);
      const q = push(p.x, p.y);
      const col = (q.x / cw) | 0, row = (q.y / ch) | 0;
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const i = row * cols + col;
      if (p.d <= depth[i]) return;
      depth[i] = p.d;
      cellId[i] = id;
      cellKey[i] = glyph + color;
      cellX[i] = q.x;
      cellY[i] = q.y;
      cellA[i] = alpha * clamp(0.8 + p.d * 0.07, 0.38, 1); // the back is dimmer
    };
    const flick = (i) => GLYPHS[(i * 5 + Math.floor(i / 11) + Math.floor(t * 24)) % GLYPHS.length];

    // Floor
    const fl = since(0, t);
    if (fl >= 0) {
      for (const f of M.floor) {
        if (f.d > fl * 8) continue;
        const wave = 0.5 + 0.5 * Math.sin(f.d * 2.6 - t * 2.6);
        const shade = f.d > fl * 8 - 0.6 && fl < 1 ? 2 : wave > 0.8 ? 2 : wave > 0.35 ? 1 : 0;
        plot(f.x, 0, f.z, f.noise > 0.6 ? "=" : f.noise > 0.3 ? "+" : "-", pal.floor[shade], 0.9);
      }
    }

    // Tree: grows from the ground up, branches swirling into place
    const tr = since(1, t);
    if (tr >= 0) {
      const grown = (tr / 2.4) * 11;
      const lx = -0.55, lz = 0.83;          // light from the front left
      M.trunk.forEach((p) => {
        if (p.y > grown) return;
        plot(p.x, p.y, p.z, p.noise > 0.5 ? "#" : "%", p.noise > 0.5 ? "#a8744a" : "#7d5233");
      });
      for (let i = 0; i < M.leaves.length; i++) {
        const p = M.leaves[i];
        const age = (grown - p.y) / 2.2;
        if (age < 0) continue;
        const away = 1 - ease(age);
        const c = Math.cos(away * 2.4), s = Math.sin(away * 2.4), grow = 1 + away * 0.9;
        const x = (p.x * c - p.z * s) * grow, z = (p.x * s + p.z * c) * grow;
        const facing = (p.nx * cos - p.nz * sin) * lx + (p.nx * sin + p.nz * cos) * lz;
        const level = clamp(0.2 + facing * 0.2 + p.tip ** 3 * 0.66 + (p.noise - 0.5) * 0.28);
        if (age < 0.22) {
          plot(x, p.y, z, flick(i), "#fff2c4");
          continue;
        }
        const shine = p.noise > 0.9 && p.tip > 0.6 && Math.sin(t * 2.4 + i) > 0.1;
        const color = shine ? pal.shimmer[i % 3] : pal.leaves[Math.min(4, Math.floor(level * 5))];
        plot(x, p.y, z, RAMP[3 + Math.floor(clamp(level + (p.noise - 0.5) * 0.3, 0, 0.99) * 5)], color);
      }
    }

    // Baubles pop on one by one
    const bb = since(2, t);
    if (bb >= 0) {
      for (const b of M.baubles) {
        const k = pop((bb - b.delay) / 0.45);
        if (bb < b.delay) continue;
        const twinkle = 0.5 + 0.5 * Math.sin(t * 2.6 + b.phase);
        b.points.forEach((p, i) => {
          const glint = p.y > 0.09 && i % 5 === 0;
          plot(b.x + p.x * k, b.y + p.y * k, b.z + p.z * k, glint ? "+" : "@", glint ? "#ffffff" : pal.colors[b.color]);
        });
        halos.push([b.x, b.y, b.z, glows[b.color], 0.85, 0.25 + twinkle * 0.45]);
      }
    }

    // Presents drop and bounce, then the train arrives
    const pr = since(3, t);
    if (pr >= 0) {
      for (const gift of M.gifts) {
        const a = pr - gift.delay;
        if (a < 0) continue;
        const lift = a < 0.5 ? 6 * (1 - (a / 0.5) ** 2) : a < 0.9 ? Math.sin(((a - 0.5) / 0.4) * Math.PI) * 0.45 : 0;
        for (const p of gift.points) {
          const color = p.ribbon ? "#ffe9a8" : pal.colors[gift.color];
          plot(gift.x + p.x, p.y + lift, gift.z + p.z, p.ribbon ? "#" : p.top ? "=" : "%", color, p.top || p.ribbon ? 1 : 0.8);
        }
      }
      const show = clamp((pr - 0.8) / 0.6);
      if (show > 0) {
        M.cars.forEach((car, n) => {
          const a = t * 0.9 - car.offset / 4.6;
          const ca = Math.cos(a), sa = Math.sin(a);
          for (const p of car.points) {
            const d = 4.6 + p.side;
            const x = ca * d - sa * p.along, z = sa * d + ca * p.along;
            plot(x, p.y, z, p.part ? "o" : "#", p.part ? "#ffe9a8" : pal.colors[car.color], show);
          }
          if (n === 0) {
            for (let s = 0; s < 14; s++) {  // steam puffs
              const age = (t * 1.4 + s / 14) % 1;
              const back = a - age * 0.5;
              plot(Math.cos(back) * 4.6 - Math.sin(a) * 0.3, 1.1 + age * 1.3, Math.sin(back) * 4.6 + Math.cos(a) * 0.3, age > 0.5 ? "." : "o", "#dfe6ff", (1 - age) * show);
            }
          }
        });
      }
    }

    // Finale: lights chase up the spiral
    const fin = since(4, t);
    if (fin >= 0) {
      for (const l of M.lights) {
        if (l.i / 150 > fin / 1.2) continue;
        const pulse = (0.5 + 0.5 * Math.cos(l.i * 0.5 - t * 7)) ** 3;
        const color = Math.floor(l.i / 3) % 4;
        plot(l.x, l.y, l.z, "o", pulse > 0.7 ? "#ffffff" : pal.colors[color], 0.55 + pulse * 0.45);
        halos.push([l.x, l.y, l.z, glows[color], 0.55 + pulse * 0.4, 0.15 + pulse * 0.75]);
      }
    }

    // ---------- Paint ----------
    const sky = ctx.createRadialGradient(W / 2, H * 0.55, 0, W / 2, H * 0.55, Math.max(W, H) * 0.65);
    sky.addColorStop(0, "#171c40");
    sky.addColorStop(0.55, "#0b0e22");
    sky.addColorStop(1, "#04050d");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    g.clearRect(0, 0, W, H);

    // Snow falls through the 3D space
    for (const s of M.snow) {
      const y = ((s.y - t * s.speed) % 16 + 16) % 16 - 1;
      const p = project(s.x + Math.sin(t * 0.6 + s.phase) * 0.5, y, s.z);
      g.globalAlpha = clamp(0.35 + p.d * 0.06, 0.12, 0.8);
      char(s.noise > 0.8 ? "*" : s.noise > 0.6 ? "+" : ".", "#dfe8ff", (10 + s.noise * 14) * p.k, p.x, p.y);
    }

    if (m < 1) {
      for (let i = 0; i < size; i++) {
        if (depth[i] === -1e9) continue;
        if (m > 0) {
          morphCell(i, m);
          continue;
        }
        const s = stamp(cellKey[i]);
        g.globalAlpha = cellA[i];
        g.drawImage(s, cellX[i] - s.width / 2, cellY[i] - s.height / 2);
      }
    }
    if (m > 0) drawModules(t, m);

    // Soft light around baubles and fairy lights (hidden ones stay dark)
    g.globalCompositeOperation = "lighter";
    for (const [x, y, z, sprite, radius, alpha] of m < 1 ? halos : []) {
      const p = project(x, y, z);
      if (p.d < -0.6) continue;
      const q = push(p.x, p.y), r = radius * unit * p.k;
      g.globalAlpha = alpha * 0.7 * (1 - m);
      g.drawImage(sprite, q.x - r / 2, q.y - r / 2, r, r);
    }
    g.globalCompositeOperation = "source-over";

    const fx = m > 0;
    if (fx) {
      gFx.clearRect(0, 0, W, H);
      g = gFx;
    }

    // Ring of light that rides up the tree while it grows
    if (tr >= 0 && tr < 2.4) {
      const y = (tr / 2.4) * 10;
      const reach = Math.max(0.6, 4.4 * (1 - y / 11));
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * TAU + t * 3;
        const p = project(Math.cos(a) * reach, y, Math.sin(a) * reach);
        g.globalAlpha = clamp(0.55 + p.d * 0.15);
        char(i % 3 ? "=" : "*", "#fff2c4", ch * 1.5, p.x, p.y);
      }
    }

    // Star: a flat five-point star that turns with the tree
    if (fin >= 0) {
      const k = pop(fin / 0.7);
      const top = project(0, 10.45, 0);
      const beat = 0.5 + 0.5 * Math.sin(t * 2.4);
      const glow = unit * (3.4 + beat);
      g.globalAlpha = clamp(fin * 2);
      g.drawImage(starGlow, top.x - glow / 2, top.y - glow / 2, glow, glow);
      const turn = Math.max(0.65, Math.abs(Math.cos(t * 1.1)));
      for (let ix = -7; ix <= 7; ix++) {
        for (let iy = -7; iy <= 7; iy++) {
          const x = ix / 7, y = iy / 7;
          const a = Math.atan2(x, y), m = Math.abs((((a / TAU) * 5) % 1 + 1) % 1 - 0.5) * 2;
          const d = Math.hypot(x, y);
          if (d > 0.46 + 0.54 * m ** 1.6) continue;
          char(d < 0.3 ? "@" : d < 0.6 ? "#" : "*", d < 0.3 ? "#ffffff" : pal.star, unit * 0.17, top.x + x * unit * 0.72 * k * turn, top.y - y * unit * 0.72 * k);
        }
      }
    }

    // Shockwaves of sparkles: once when the star lights, then on every extra snap
    const top = project(0, 10.45, 0);
    const waves = fin >= 0 ? [times[4], ...bursts] : [];
    for (const at of waves) {
      const a = t - at;
      if (a < 0 || a > 1.8) continue;
      for (let i = 0; i < 90; i++) {
        const angle = i * 2.4, speed = (3 + (i % 7)) * unit * 0.75;
        const r = speed * (1 - Math.exp(-a * 2.2));
        g.globalAlpha = clamp(1.4 - a / 1.2);
        char(SPARKS[i % SPARKS.length], i % 4 === 0 ? "#ffffff" : pal.colors[i % 4], unit * 0.3, top.x + Math.cos(angle) * r, top.y + Math.sin(angle) * r + a * a * unit);
      }
    }

    // Merry Christmas, typed
    if (fin >= 0) {
      const typed = ((fin - 0.4) / 1.8) * banner.length;
      for (let i = 0; i < Math.min(banner.length, typed); i++) {
        const b = banner[i], fresh = typed - i < 30, q = push(b.x, b.y);
        g.globalAlpha = 1;
        char(fresh ? flick(i) : b.glyph, fresh ? "#fff3cf" : b.color, b.s * 1.6, q.x, q.y);
      }
    }
    g.globalAlpha = 1;
    if (fx) {
      g = gMain;
      g.globalAlpha = 1 - m;
      g.drawImage(fxLayer, 0, 0);
      g.globalAlpha = 1;
      drawScan(m);
    }

    if (intro && t < START) drawIntro(t);
    else if (!auto && !times.length) {
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillStyle = "#ffe9b0";
      g.globalAlpha = 0.55 + 0.35 * Math.sin(t * 3);
      g.font = `800 ${tall ? 54 : 40}px ${FONT}`;
      g.fillText("* snap to begin *", W / 2, H * 0.5);
      g.globalAlpha = 1;
    }

    // Cursor sparkles
    for (const s of sparks) {
      const age = t - s.t;
      if (age < 0 || age > s.life) continue;
      const k = age / s.life;
      const x = s.x + s.vx * age, y = s.y + s.vy * age + 40 * age * age;
      g.globalAlpha = (1 - k) * 0.28;
      g.drawImage(white, x - s.size * 0.55, y - s.size * 0.55, s.size * 1.1, s.size * 1.1);
      g.globalAlpha = clamp((1 - k) * (0.85 + 0.45 * Math.sin(age * 28 + s.x)));
      char(s.glyph, s.color, s.size * (1 - k * 0.45), x, y);
    }
    g.globalAlpha = 1;

    ctx.drawImage(layer, 0, 0);
    // Soft glow: a 1/4-size blurred copy, added back on top
    bg.clearRect(0, 0, bloom.width, bloom.height);
    bg.filter = "blur(3px)";
    bg.drawImage(layer, 0, 0, bloom.width, bloom.height);
    bg.filter = "none";
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.45;
    ctx.drawImage(bloom, 0, 0, W, H);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "source-over";

    const p = pointer && cursorAt(t);
    if (p) drawPointer(ctx, p);
  }

  function drawIntro(t) {
    const command = "npx ascii-christmas";
    const typed = command.slice(0, Math.floor(clamp((t - 0.25) / 1.2) * command.length));
    const s = 52, boxW = s * 0.602 * 24.5, boxH = s * 3.2;
    const x = W / 2 - boxW / 2, y = H / 2 - boxH / 2;
    g.globalAlpha = clamp((START - t) / 0.25);
    g.fillStyle = "rgba(6, 8, 20, 0.88)";
    g.beginPath();
    g.roundRect(x, y, boxW, boxH, 18);
    g.fill();
    g.font = `800 ${s}px ${FONT}`;
    g.textBaseline = "middle";
    g.textAlign = "left";
    g.fillStyle = "#7ee8a2";
    g.fillText("$", x + s * 0.7, H / 2);
    g.fillStyle = "#f3eee2";
    g.fillText(typed + (Math.floor(t * 3) % 2 ? "" : "_"), x + s * 1.9, H / 2);
    g.textAlign = "center";
    g.globalAlpha = 1;
  }

  function drawPointer(ctx, p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1.7, 1.7);
    ctx.beginPath();
    [[0, 0], [0, 19], [4.5, 15], [8, 22], [11, 20.5], [7.8, 14], [13.5, 13.5]].forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
    ctx.fillStyle = "#ffffff";
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 1.4;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  return {
    draw,
    // Build the next part. Returns its name, or "burst" once everything is up.
    next(t) {
      if (t < START) return null;
      if (times.length < STEPS.length) {
        times.push(t);
        return STEPS[times.length - 1];
      }
      return this.toggleQR(t) ? "qr" : null; // once the tree is built, a snap turns it into the QR code
    },
    // Switch the QR code on or off (ignored while it is still moving).
    toggleQR(t) {
      const last = qrTimes[qrTimes.length - 1];
      if (last !== undefined && t - last < MORPH + 0.3) return false;
      qrTimes.push(t);
      return true;
    },
    setQR(list) {
      qrTimes = [...list].sort((a, b) => a - b);
    },
    trail(from, to, t) {
      emit(from, to, t);
      if (sparks.length > 700) sparks = sparks.slice(-700);
    },
    setCursor(cursor, yaw) {
      cursorAt = cursor;
      yawAt = yaw;
    },
    // Scripted cursor: [[time, x, y], ...] in canvas pixels, sorted by time.
    setPath(path) {
      sparks = [];
      const at = (t) => {
        if (!path.length || t < path[0][0] || t > path[path.length - 1][0]) return null;
        const i = Math.max(1, path.findIndex((p) => p[0] >= t));
        const a = path[i - 1], b = path[i] || a;
        const f = b[0] === a[0] ? 1 : (t - a[0]) / (b[0] - a[0]);
        return { x: a[1] + (b[1] - a[1]) * f, y: a[2] + (b[2] - a[2]) * f };
      };
      cursorAt = at;
      let prev = null;
      for (let t = path[0]?.[0]; t <= path[path.length - 1]?.[0]; t += 1 / 60) {
        const p = at(t);
        if (!prev || Math.hypot(p.x - prev.x, p.y - prev.y) > 6) {
          emit(prev, p, t);
          prev = p;
        }
      }
    },
  };
}
