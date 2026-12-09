// Characters near the cursor lean away, then drift back: fast out, slow home.
// It looks at where the cursor was over the last second, so it needs no memory
// and any frame can be re-rendered exactly.
const AMOUNT = 0.22;
const HISTORY = [[0, 0.75], [0.06, 1], [0.18, 0.7], [0.34, 0.45], [0.55, 0.25], [0.85, 0.1]];

export function makePush(cursorAt, t, radius) {
  const past = [];
  for (const [age, weight] of HISTORY) {
    const p = t >= age && cursorAt(t - age);
    if (p) past.push({ x: p.x, y: p.y, weight });
  }
  const out = { x: 0, y: 0 };
  return (x, y) => {
    out.x = x;
    out.y = y;
    let best = 0, bx = 0, by = 0;
    for (const p of past) {
      const dx = x - p.x, dy = y - p.y;
      if (Math.abs(dx) > radius || Math.abs(dy) > radius) continue;
      const d = Math.hypot(dx, dy) || 1;
      if (d >= radius) continue;
      const force = (1 - d / radius) ** 1.5 * Math.min(1, d / (radius * 0.15)) * p.weight;
      if (force > best) {
        best = force;
        bx = dx / d;
        by = dy / d;
      }
    }
    out.x += bx * best * radius * AMOUNT * 1.6;
    out.y += by * best * radius * AMOUNT * 1.6;
    return out;
  };
}
