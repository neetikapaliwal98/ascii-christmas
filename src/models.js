// Everything in the 3D scene is a cloud of points. Units: the tree is 10 tall,
// y points up, the ground is y = 0. Random numbers are seeded.
export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let v = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;

export function buildModels() {
  const r = rng(2512);

  // ---------- Foliage: tiers of drooping branches ----------
  const leaves = [];
  const tiers = 9;
  for (let k = 0; k < tiers; k++) {
    const v = k / (tiers - 1);             // 0 = lowest tier
    const y = 2.65 + v * 6.6;
    const reach = 3.25 * Math.pow(1 - v, 0.85) + 0.5;
    const branches = Math.round(14 - v * 7);
    for (let b = 0; b < branches; b++) {
      const angle = (b / branches) * TAU + k * 0.83 + (r() - 0.5) * 0.25;
      const length = reach * (0.86 + r() * 0.24);
      const n = Math.round(34 + length * 52);
      for (let i = 0; i < n; i++) {
        const u = Math.pow(r(), 0.62);      // 0 = trunk, 1 = tip
        const width = (1 - u * 0.75) * 0.34 * Math.min(1, length / 1.6);
        const a = angle + ((r() - 0.5) * width) / Math.max(0.25, u);
        const d = u * length;
        leaves.push({
          x: Math.cos(a) * d,
          y: y - u * u * 0.95 + u * 0.15 + (r() - 0.5) * 0.14,
          z: Math.sin(a) * d,
          nx: Math.cos(a), nz: Math.sin(a),
          tip: u, noise: r(),
        });
      }
    }
  }
  for (let i = 0; i < 260; i++) {           // the pointed top
    const v = r(), a = r() * TAU, d = (1 - v) * 0.5;
    leaves.push({ x: Math.cos(a) * d, y: 9 + v * 1.1, z: Math.sin(a) * d, nx: Math.cos(a), nz: Math.sin(a), tip: 0.7, noise: r() });
  }

  const trunk = [];
  for (let i = 0; i < 420; i++) {
    const a = r() * TAU, y = r() * 2.6;
    trunk.push({ x: Math.cos(a) * 0.45, y, z: Math.sin(a) * 0.45, nx: Math.cos(a), nz: Math.sin(a), noise: r() });
  }

  // ---------- Baubles: little spheres on the outside of the branches ----------
  const baubles = [];
  for (let tries = 0; tries < 3000 && baubles.length < 38; tries++) {
    const leaf = leaves[Math.floor(r() * leaves.length)];
    if (leaf.tip < 0.82 || leaf.y > 8.6) continue;
    const c = { x: leaf.x * 1.04, y: leaf.y - 0.12, z: leaf.z * 1.04 };
    if (baubles.some((o) => Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) < 0.95)) continue;
    const points = [];
    for (let i = 0; i < 26; i++) {
      const h = 1 - (2 * (i + 0.5)) / 26, a = i * 2.4, s = Math.sqrt(1 - h * h) * 0.21;
      points.push({ x: Math.cos(a) * s, y: h * 0.21, z: Math.sin(a) * s });
    }
    baubles.push({ ...c, points, color: baubles.length % 4, delay: r(), phase: r() * TAU });
  }

  // ---------- Fairy lights: a spiral just outside the branches ----------
  const lights = [];
  for (let i = 0; i < 150; i++) {
    const v = i / 149;
    const a = v * TAU * 6.5;
    const reach = 3.2 * Math.pow(1 - v, 0.85) + 0.55;
    lights.push({ x: Math.cos(a) * reach, y: 1.9 + v * 7.3, z: Math.sin(a) * reach, i });
  }

  // ---------- Presents ----------
  const gifts = [];
  [[0.2, 2.5, 1.25], [1.25, 2.8, 0.95], [2.4, 2.4, 1.1], [3.5, 2.8, 0.9], [4.5, 2.5, 1.2], [5.45, 2.8, 1]].forEach(([a, d, size], g) => {
    const points = [];
    const h = size * 0.5;
    for (let face = 0; face < 5; face++) {  // four sides and the lid
      for (let i = 0; i <= 8; i++) {
        for (let j = 0; j <= 8; j++) {
          const p = i / 4 - 1, q = j / 4 - 1;
          const [x, y, z] = face === 0 ? [p, q, 1] : face === 1 ? [p, q, -1] : face === 2 ? [1, q, p] : face === 3 ? [-1, q, p] : [p, 1, q];
          const ribbon = face === 4 ? i === 4 || j === 4 : i === 4;
          points.push({ x: x * h, y: (y + 1) * h, z: z * h, ribbon, top: face === 4 });
        }
      }
    }
    for (let i = 0; i < 40; i++) {          // bow
      const t = (i / 40) * TAU;
      points.push({ x: Math.sin(t) * h * 0.8, y: size + Math.abs(Math.sin(t * 2)) * h * 0.5, z: Math.sin(t * 2) * h * 0.3, ribbon: true, top: true });
    }
    gifts.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, points, color: g % 4, delay: g / 6 });
  });

  // ---------- Toy train: engine + 3 wagons, positions relative to its own track ----------
  const cars = [0, 1, 2, 3].map((k) => {
    const points = [];
    const box = (along0, along1, y0, y1, half, part) => {
      for (let u = 0; u <= 6; u++) {
        for (let v = 0; v <= 4; v++) {
          const along = along0 + ((along1 - along0) * u) / 6;
          const y = y0 + ((y1 - y0) * v) / 4;
          points.push({ along, y, side: half, part }, { along, y, side: -half, part });
          points.push({ along, y: y1, side: -half + (v / 4) * half * 2, part });
        }
      }
    };
    if (k === 0) {
      box(-0.55, 0.55, 0.2, 0.62, 0.3, 0);
      box(-0.55, -0.1, 0.62, 1.05, 0.3, 0);
      box(0.22, 0.4, 0.62, 0.95, 0.09, 1);
    } else {
      box(-0.45, 0.45, 0.2, 0.62, 0.28, 0);
    }
    for (const along of [-0.3, 0.3]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        for (const side of [0.34, -0.34]) points.push({ along: along + Math.cos(a) * 0.15, y: 0.17 + Math.sin(a) * 0.15, side, part: 1 });
      }
    }
    return { offset: k * 1.2, color: [0, 1, 2, 3][k], points };
  });

  // ---------- Floor: glowing rings and a scalloped pattern ----------
  const floor = [];
  const ring = (radius, n, wave = 0, petals = 0) => {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      const d = radius + (petals ? Math.abs(Math.sin((a * petals) / 2)) * wave : 0);
      floor.push({ x: Math.cos(a) * d, z: Math.sin(a) * d, d, noise: r() });
    }
  };
  ring(1.4, 70);
  ring(2.1, 110, 0.35, 12);
  ring(3.8, 230);
  ring(4.6, 230);                           // train track
  ring(5.3, 280);
  ring(5.8, 320, 0.6, 22);
  ring(6.8, 260);

  const snow = Array.from({ length: 420 }, () => ({
    x: (r() - 0.5) * 26, y: r() * 16, z: (r() - 0.5) * 16,
    speed: 0.5 + r() * 0.9, phase: r() * TAU, noise: r(),
  }));

  return { leaves, trunk, baubles, lights, gifts, cars, floor, snow };
}
