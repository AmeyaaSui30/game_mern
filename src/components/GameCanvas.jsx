import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { TABLE, CFG, pocketsFor, createSim, stepSim, traceAim } from '../game/physics.js';
import { canPlaceCue, isLegalFirst, KITCHEN_Y, SNK, SNOOKER_SPOTS } from '../game/rules.js';
import { sfx } from '../game/sound.js';

const POOL_COL = { 1: '#f5c518', 2: '#1e4bd2', 3: '#d32f2f', 4: '#6a1b9a', 5: '#ef6c00', 6: '#2e7d32', 7: '#7b1f1f', 8: '#111' };
const SNK_COL = { 16: '#f6d32d', 17: '#1b8a3a', 18: '#6d3b1f', 19: '#1565ff', 20: '#ff7eb6', 21: '#111' };

const STEP_MS = 1000 / 90;   // sim steps run at 90/s (1.5x the old 60fps speed), independent of monitor Hz
const FF_STEPS = 30;         // steps per frame when fast-forwarding a replay
const PULL_PX = 220;         // mouse pull-back distance (CSS px) for 100% power

function drawBall(ctx, x, y, id, type, R) {
  ctx.save();
  ctx.beginPath(); ctx.arc(x + R * 0.18, y + R * 0.22, R, 0, 7); ctx.fillStyle = 'rgba(0,0,20,.35)'; ctx.fill();
  ctx.beginPath(); ctx.arc(x, y, R, 0, 7); ctx.clip();
  let base = '#f4f7ff';
  if (id !== 0) base = type === 'pool' ? POOL_COL[id > 8 ? id - 8 : id] : id <= 15 ? '#c62828' : SNK_COL[id];
  const stripe = type === 'pool' && id > 8;
  ctx.fillStyle = stripe ? '#f4f7ff' : base; ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  if (stripe) { ctx.fillStyle = base; ctx.fillRect(x - R, y - R * 0.55, 2 * R, R * 1.1); }
  if (type === 'pool' && id !== 0) {
    ctx.beginPath(); ctx.arc(x, y, R * 0.48, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.fillStyle = '#111'; ctx.font = `bold ${R * 0.62}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(id, x, y + 0.5);
  }
  const g = ctx.createRadialGradient(x - R * 0.4, y - R * 0.45, R * 0.1, x, y, R * 1.1);
  g.addColorStop(0, 'rgba(255,255,255,.65)'); g.addColorStop(0.35, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,30,.35)');
  ctx.fillStyle = g; ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  ctx.restore();
}

function drawTable(ctx, type) {
  const { W, H } = TABLE; const { rail, PR } = CFG[type];
  const rg = ctx.createLinearGradient(-rail, 0, W + rail, 0);
  rg.addColorStop(0, '#0a2a5c'); rg.addColorStop(0.5, '#123d7a'); rg.addColorStop(1, '#0a2a5c');
  ctx.fillStyle = rg; ctx.beginPath(); ctx.roundRect(-rail, -rail, W + 2 * rail, H + 2 * rail, 22); ctx.fill();
  ctx.strokeStyle = '#4fc3f7'; ctx.lineWidth = 2; ctx.globalAlpha = 0.5; ctx.stroke(); ctx.globalAlpha = 1;
  const fg = ctx.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, H * 0.7);
  fg.addColorStop(0, '#1e88e5'); fg.addColorStop(1, '#0d47a1');
  ctx.fillStyle = fg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(0,0,40,.45)'; ctx.lineWidth = 4; ctx.strokeRect(-2, -2, W + 4, H + 4);
  ctx.fillStyle = '#b3e5fc';
  for (let i = 1; i < 4; i++) for (const yy of [-rail / 2, H + rail / 2]) { ctx.beginPath(); ctx.arc((W * i) / 4, yy, 2.5, 0, 7); ctx.fill(); }
  for (let i = 1; i < 8; i++) { if (i === 4) continue; for (const xx of [-rail / 2, W + rail / 2]) { ctx.beginPath(); ctx.arc(xx, (H * i) / 8, 2.5, 0, 7); ctx.fill(); } }
  for (const p of pocketsFor()) { ctx.beginPath(); ctx.arc(p.x, p.y, PR, 0, 7); ctx.fillStyle = '#020814'; ctx.fill(); ctx.strokeStyle = '#4fc3f7'; ctx.lineWidth = 1.5; ctx.globalAlpha = .4; ctx.stroke(); ctx.globalAlpha = 1; }
  ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1.5;
  if (type === 'pool') {
    ctx.beginPath(); ctx.moveTo(0, KITCHEN_Y); ctx.lineTo(W, KITCHEN_Y); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.3)'; ctx.beginPath(); ctx.arc(W / 2, 250, 3, 0, 7); ctx.fill();
  } else {
    ctx.beginPath(); ctx.moveTo(0, SNK.baulkY); ctx.lineTo(W, SNK.baulkY); ctx.stroke();
    ctx.beginPath(); ctx.arc(W / 2, SNK.baulkY, SNK.Dr, 0, Math.PI); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.3)';
    for (const [x, y] of Object.values(SNOOKER_SPOTS)) { ctx.beginPath(); ctx.arc(x, y, 2, 0, 7); ctx.fill(); }
  }
}

// Pre-render the table and every ball once per resize, so each frame is just a few drawImage calls.
function buildCache(type, view) {
  const { s, ox, oy, dpr, w, h } = view, k = s * dpr, { R } = CFG[type];
  const table = document.createElement('canvas'); table.width = w; table.height = h;
  const tc = table.getContext('2d'); tc.setTransform(k, 0, 0, k, dpr * ox, dpr * oy); drawTable(tc, type);
  const pad = R * 1.5, size = Math.ceil(2 * pad * k), balls = {};
  const ids = type === 'pool' ? [...Array(16).keys()] : [0, 1, 16, 17, 18, 19, 20, 21];
  for (const id of ids) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    const bc = c.getContext('2d'); bc.setTransform(k, 0, 0, k, 0, 0); drawBall(bc, pad, pad, id, type, R);
    balls[id] = c;
  }
  return { type, table, balls, pad, size: size / k };
}

const GameCanvas = forwardRef(function GameCanvas({ state, interactive, aimRef, powerRef, lockRef, onPlaceCue, onShoot }, ref) {
  const cvs = useRef(), wrap = useRef();
  const L = useRef({ sim: null, lastSim: null, onDone: null, drag: null, view: null, cache: null, acc: 0, ff: false });
  if (L.current.state !== state) { L.current.lastSim = null; }
  Object.assign(L.current, { state, interactive, onPlaceCue, onShoot });

  useImperativeHandle(ref, () => ({
    play(startState, shot, { fast = false } = {}) {
      return new Promise((resolve) => Object.assign(L.current, { sim: createSim(startState, shot), onDone: resolve, acc: 0, ff: fast, last: performance.now() }));
    },
    fastForward() { if (L.current.sim) L.current.ff = true; },
  }));

  useEffect(() => {
    const c = cvs.current, ctx = c.getContext('2d');
    const resize = () => {
      const r = wrap.current.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      c.width = w; c.height = h; c.style.width = r.width + 'px'; c.style.height = r.height + 'px';
      const rail = CFG[L.current.state.type].rail;
      const s = Math.min(r.width / (TABLE.W + 2 * rail), r.height / (TABLE.H + 2 * rail));
      L.current.view = { s, ox: (r.width - TABLE.W * s) / 2, oy: (r.height - TABLE.H * s) / 2, dpr, w, h };
      L.current.cache = null;
    };
    const ro = new ResizeObserver(resize); ro.observe(wrap.current); resize();

    let raf;
    const loop = (now) => {
      const S = L.current;
      if (S.sim) {
        if (S.ff) for (let i = 0; i < FF_STEPS && !S.sim.done; i++) stepSim(S.sim);
        else {
          S.acc += Math.min(100, now - (S.last ?? now));
          while (S.acc >= STEP_MS && !S.sim.done) { stepSim(S.sim); S.acc -= STEP_MS; }
        }
        S.last = now;
        if (!S.ff) for (const [k, v] of S.sim.fx) sfx(k, v);
        S.sim.fx.length = 0;
        if (S.sim.done) { const done = S.sim; S.sim = null; S.lastSim = done; S.onDone(done); }
      }
      const st = S.state, type = st.type, { R } = CFG[type], V = S.view;
      if (!S.cache || S.cache.type !== type) S.cache = buildCache(type, V);
      const C = S.cache;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, c.width, c.height); // clear outside the table too (no ghost trails)
      ctx.drawImage(C.table, 0, 0);
      const k = V.s * V.dpr;
      ctx.setTransform(k, 0, 0, k, V.dpr * V.ox, V.dpr * V.oy);
      const balls = (S.sim || S.lastSim)?.balls || st.balls;
      const spr = (b) => ctx.drawImage(C.balls[type === 'snooker' && b.id <= 15 && b.id > 0 ? 1 : b.id], b.x - C.pad, b.y - C.pad, C.size, C.size);
      for (const b of balls) if (!b.potted && b.id !== 0) spr(b);
      const cue = balls.find((b) => b.id === 0);
      const idle = !S.sim && !S.lastSim && S.interactive;
      if (idle && st.ballInHand && cue && !cue.potted) {
        ctx.setLineDash([5, 5]); ctx.strokeStyle = '#80d8ff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(cue.x, cue.y, R * 2, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
      if (idle && cue && !cue.potted && !S.drag?.cue) {
        const a = aimRef.current, tr = traceAim(st, a), dx = Math.cos(a), dy = Math.sin(a);
        const bad = tr.ball && !isLegalFirst(st, tr.ball.id);
        ctx.strokeStyle = bad ? 'rgba(255,82,82,.95)' : 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(cue.x, cue.y); ctx.lineTo(tr.x, tr.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(tr.x, tr.y, R, 0, 7); ctx.stroke();
        if (bad) { // red X on a ball you're not allowed to hit
          const b = tr.ball, q = R * 0.9; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(b.x - q, b.y - q); ctx.lineTo(b.x + q, b.y + q); ctx.moveTo(b.x + q, b.y - q); ctx.lineTo(b.x - q, b.y + q); ctx.stroke();
        } else if (tr.ball) {
          ctx.strokeStyle = 'rgba(128,216,255,.9)';
          ctx.beginPath(); ctx.moveTo(tr.ball.x, tr.ball.y); ctx.lineTo(tr.ball.x + tr.nx * 80, tr.ball.y + tr.ny * 80); ctx.stroke();
          // cue ball deflection (tangent line)
          const dot = dx * tr.nx + dy * tr.ny, tx = dx - tr.nx * dot, ty = dy - tr.ny * dot;
          ctx.strokeStyle = 'rgba(255,255,255,.35)';
          ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(tr.x + tx * 45, tr.y + ty * 45); ctx.stroke();
        }
        // cue stick
        const pull = R + 6 + (powerRef.current || 0) * 90;
        const sx = cue.x - dx * pull, sy = cue.y - dy * pull, ex = cue.x - dx * (pull + 420), ey = cue.y - dy * (pull + 420);
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#0b1d3a'; ctx.lineWidth = 9; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = lockRef.current ? '#ffca28' : '#29b6f6'; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
        ctx.strokeStyle = '#e3f2fd'; ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - dx * 12, sy - dy * 12); ctx.stroke();
      }
      if (cue && !cue.potted) spr(cue);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  const toTable = (e) => {
    const r = cvs.current.getBoundingClientRect(), { s, ox, oy } = L.current.view;
    return { x: (e.clientX - r.left - ox) / s, y: (e.clientY - r.top - oy) / s };
  };
  const cueBall = () => L.current.state.balls.find((b) => b.id === 0);
  const angTo = (p) => { const c = cueBall(); return Math.atan2(p.y - c.y, p.x - c.x); };

  // Controls
  //  Mouse: hover to aim → press & drag BACK to pull the cue → release to shoot. Click (no drag) locks/unlocks aim.
  //  Touch: drag anywhere to rotate the aim around the cue ball (fine, no jumping), tap to point at a spot. Shoot with the power bar.
  const down = (e) => {
    const S = L.current; if (S.sim) { S.ff = true; return; } // tap during animation = fast-forward
    if (!S.interactive) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = toTable(e), cue = cueBall(), R = CFG[S.state.type].R;
    if (S.state.ballInHand && cue && (p.x - cue.x) ** 2 + (p.y - cue.y) ** 2 < (R * 3) ** 2) { S.drag = { cue: true }; return; }
    if (e.pointerType === 'mouse') S.drag = { pull: true, x: e.clientX, y: e.clientY, moved: false };
    else S.drag = { rotate: true, last: angTo(p), start: p, moved: false };
  };
  const move = (e) => {
    const S = L.current; if (!S.interactive || S.sim) return;
    const p = toTable(e), d = S.drag;
    if (d?.cue) { if (canPlaceCue(S.state, p.x, p.y)) S.onPlaceCue(p.x, p.y); return; }
    if (d?.pull) {
      const a = aimRef.current, mx = e.clientX - d.x, my = e.clientY - d.y;
      if (Math.hypot(mx, my) > 6) d.moved = true;
      powerRef.current = Math.max(0, Math.min(1, -(mx * Math.cos(a) + my * Math.sin(a)) / PULL_PX));
      return;
    }
    if (d?.rotate) {
      const na = angTo(p); let da = na - d.last;
      if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
      if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > 8) d.moved = true;
      if (d.moved) aimRef.current += da * (e.shiftKey ? 0.25 : 1);
      d.last = na;
      return;
    }
    if (e.pointerType === 'mouse' && !lockRef.current) aimRef.current = angTo(p);
  };
  const up = (e) => {
    const S = L.current, d = S.drag; S.drag = null;
    if (!d || !S.interactive || S.sim) return;
    if (d.pull) {
      const v = powerRef.current; powerRef.current = 0;
      if (v > 0.02) S.onShoot(v);
      else if (!d.moved) { lockRef.current = !lockRef.current; if (!lockRef.current) aimRef.current = angTo(toTable(e)); }
    } else if (d.rotate && !d.moved) aimRef.current = angTo(toTable(e));
  };
  const cancel = () => { L.current.drag = null; powerRef.current = 0; };

  return (
    <div className="canvas-wrap" ref={wrap}>
      <canvas ref={cvs} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel} onContextMenu={(e) => e.preventDefault()} />
    </div>
  );
});

export default GameCanvas;
