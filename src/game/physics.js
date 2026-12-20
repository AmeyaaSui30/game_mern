// Deterministic 2D billiards physics. Table is portrait: W x H logical units.
export const TABLE = { W: 500, H: 1000 };
export const CFG = {
  pool: { R: 11, PR: 23, rail: 36 },
  snooker: { R: 8, PR: 16, rail: 30 },
};
export const MAX_SPEED = 32;
const SUB = 8;          // sub-steps per frame
const E = 0.95;         // ball-ball restitution
const CUSHION = 0.8;    // cushion restitution

export function pocketsFor() {
  const { W, H } = TABLE;
  return [
    { x: 2, y: 2 }, { x: W - 2, y: 2 },
    { x: -8, y: H / 2 }, { x: W + 8, y: H / 2 },
    { x: 2, y: H - 2 }, { x: W - 2, y: H - 2 },
  ];
}

// shot = { dx, dy, power (0..1), spin (-1 draw .. +1 follow) }
export function createSim(state, shot) {
  const { R, PR } = CFG[state.type];
  const balls = state.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, vx: 0, vy: 0, potted: b.potted }));
  const cue = balls.find((b) => b.id === 0);
  const speed = shot.power * MAX_SPEED;
  cue.vx = shot.dx * speed;
  cue.vy = shot.dy * speed;
  return {
    balls, R, PR, pockets: pocketsFor(), spin: shot.spin || 0, dir: { x: shot.dx, y: shot.dy },
    events: { firstHit: null, potted: [], cuePotted: false },
    frame: 0, done: false, fx: [],
  };
}

export function stepSim(sim) {
  const { balls, R, PR, pockets } = sim;
  const { W, H } = TABLE;
  const nearT = (PR + R * 1.3) ** 2;
  for (let s = 0; s < SUB; s++) {
    for (const b of balls) if (!b.potted) { b.x += b.vx / SUB; b.y += b.vy / SUB; }

    for (let i = 0; i < balls.length; i++) {
      const a = balls[i]; if (a.potted) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j]; if (b.potted) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
        if (d2 >= 4 * R * R || d2 === 0) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, ov = (2 * R - d) / 2;
        a.x -= nx * ov; a.y -= ny * ov; b.x += nx * ov; b.y += ny * ov;
        const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rv > 0) {
          const imp = (rv * (1 + E)) / 2;
          a.vx -= imp * nx; a.vy -= imp * ny; b.vx += imp * nx; b.vy += imp * ny;
          if (rv > 0.4 && sim.fx.length < 40) sim.fx.push(['hit', rv]);
          if (a.id === 0 || b.id === 0) {
            const cue = a.id === 0 ? a : b, other = a.id === 0 ? b : a;
            if (sim.events.firstHit === null) {
              sim.events.firstHit = other.id;
              if (sim.spin) { const k = sim.spin * rv * 0.5; cue.vx += sim.dir.x * k; cue.vy += sim.dir.y * k; }
            }
          }
        }
      }
    }

    for (const b of balls) {
      if (b.potted) continue;
      let pot = false, near = false;
      for (const p of pockets) {
        const dx = b.x - p.x, dy = b.y - p.y, d2 = dx * dx + dy * dy;
        if (d2 < PR * PR) { pot = true; break; }
        if (d2 < nearT) near = true;
      }
      if (!pot && (b.x < -PR || b.x > W + PR || b.y < -PR || b.y > H + PR)) pot = true;
      if (pot) {
        b.potted = true; b.vx = 0; b.vy = 0;
        if (b.id === 0) sim.events.cuePotted = true; else sim.events.potted.push(b.id);
        sim.fx.push(['pot', 1]);
        continue;
      }
      if (near) continue; // pocket mouth: no cushion
      let rail = 0;
      if (b.x < R) { b.x = R; rail = Math.abs(b.vx); b.vx = -b.vx * CUSHION; } else if (b.x > W - R) { b.x = W - R; rail = Math.abs(b.vx); b.vx = -b.vx * CUSHION; }
      if (b.y < R) { b.y = R; rail = Math.abs(b.vy); b.vy = -b.vy * CUSHION; } else if (b.y > H - R) { b.y = H - R; rail = Math.abs(b.vy); b.vy = -b.vy * CUSHION; }
      if (rail > 1 && sim.fx.length < 40) sim.fx.push(['rail', rail]);
    }
  }

  let moving = false;
  for (const b of balls) {
    if (b.potted) continue;
    const sp = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
    if (sp === 0) continue;
    // rolling friction (tuned so shots settle ~2x faster than before)
    const ns = sp * 0.986 - 0.04;
    if (ns <= 0.06) { b.vx = 0; b.vy = 0; } else { b.vx *= ns / sp; b.vy *= ns / sp; moving = true; }
  }
  sim.frame++;
  if (!moving || sim.frame > 2400) sim.done = true;
}

export function runToEnd(state, shot) {
  const sim = createSim(state, shot);
  while (!sim.done) stepSim(sim);
  return sim;
}

// Aim helper: first object ball the cue would hit (ghost-ball position)
export function traceAim(state, angle) {
  const { R } = CFG[state.type];
  const { W, H } = TABLE;
  const cue = state.balls.find((b) => b.id === 0);
  const dx = Math.cos(angle), dy = Math.sin(angle);
  let best = Infinity, hit = null;
  for (const b of state.balls) {
    if (b.id === 0 || b.potted) continue;
    const ox = b.x - cue.x, oy = b.y - cue.y;
    const proj = ox * dx + oy * dy; if (proj <= 0) continue;
    const perp2 = ox * ox + oy * oy - proj * proj, r2 = 4 * R * R;
    if (perp2 > r2) continue;
    const t = proj - Math.sqrt(r2 - perp2);
    if (t < best) { best = t; hit = b; }
  }
  // wall distance
  const tx = dx > 0 ? (W - R - cue.x) / dx : dx < 0 ? (R - cue.x) / dx : Infinity;
  const ty = dy > 0 ? (H - R - cue.y) / dy : dy < 0 ? (R - cue.y) / dy : Infinity;
  const tw = Math.min(tx, ty);
  if (tw < best) return { t: tw, x: cue.x + dx * tw, y: cue.y + dy * tw, ball: null };
  const gx = cue.x + dx * best, gy = cue.y + dy * best;
  const nx = (hit.x - gx) / (2 * R), ny = (hit.y - gy) / (2 * R);
  return { t: best, x: gx, y: gy, ball: hit, nx, ny };
}
