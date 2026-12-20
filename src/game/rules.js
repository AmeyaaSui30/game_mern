import { TABLE, CFG } from './physics.js';

const cx = TABLE.W / 2;
export const KITCHEN_Y = 750;
export const SNK = { baulkY: 794, Dr: 83 };
export const SNOOKER_SPOTS = { 16: [333, 794], 17: [167, 794], 18: [250, 794], 19: [250, 500], 20: [250, 250], 21: [250, 91] };
export const SNOOKER_NAMES = { 16: 'Yellow', 17: 'Green', 18: 'Brown', 19: 'Blue', 20: 'Pink', 21: 'Black' };
export const snookerValue = (id) => (id == null || id === 0 ? 0 : id <= 15 ? 1 : id - 14);
export const isRed = (id) => id >= 1 && id <= 15;
export const isColour = (id) => id >= 16 && id <= 21;
const POOL_IDS = { solids: [1, 2, 3, 4, 5, 6, 7], stripes: [9, 10, 11, 12, 13, 14, 15] };
export const poolGroupIds = (g) => POOL_IDS[g] || [];

// Which ball ids the player to shoot may legally hit first (null = anything goes)
export function isLegalFirst(state, id) {
  if (state.type === 'pool') {
    const g = state.pool.groups[state.turn];
    if (!g) return id !== 8; // table open: anything but the 8
    const mine = poolGroupIds(g), left = state.balls.some((b) => !b.potted && mine.includes(b.id));
    return left ? mine.includes(id) : id === 8;
  }
  const t = state.snooker.target;
  return t === 'red' ? isRed(id) : t === 'colour' ? isColour(id) : id === t;
}

const clone = (o) => JSON.parse(JSON.stringify(o));
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function rack(apexY, R) {
  const pos = [], dy = R * Math.sqrt(3) + 0.6;
  for (let r = 0; r < 5; r++) for (let k = 0; k <= r; k++) pos.push([cx + (k - r / 2) * (2 * R + 0.6), apexY - r * dy]);
  return pos;
}

export function setupGame(type) {
  const { R } = CFG[type];
  const balls = [];
  if (type === 'pool') {
    balls.push({ id: 0, x: cx, y: 800, potted: false });
    const ids = shuffle([1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]);
    ids.splice(4, 0, 8); // 8-ball in the middle of row 3
    rack(250, R).forEach(([x, y], i) => balls.push({ id: ids[i], x, y, potted: false }));
  } else {
    balls.push({ id: 0, x: 225, y: 830, potted: false });
    rack(250 - 2 * R - 1, R).forEach(([x, y], i) => balls.push({ id: i + 1, x, y, potted: false }));
    for (const id of [16, 17, 18, 19, 20, 21]) balls.push({ id, x: SNOOKER_SPOTS[id][0], y: SNOOKER_SPOTS[id][1], potted: false });
  }
  return {
    type, balls,
    turn: Math.random() < 0.5 ? 0 : 1, // random breaker
    ballInHand: true,
    placeZone: type === 'pool' ? 'kitchen' : 'D',
    message: 'Break!',
    winner: null,
    pool: { groups: [null, null] },
    snooker: { scores: [0, 0], target: 'red' },
    shots: 0,
  };
}

function overlaps(balls, x, y, R, exceptId) {
  return balls.some((b) => !b.potted && b.id !== exceptId && (b.x - x) ** 2 + (b.y - y) ** 2 < 4 * R * R);
}

export function canPlaceCue(state, x, y) {
  const { R } = CFG[state.type];
  const { W, H } = TABLE;
  if (x < R || x > W - R || y < R || y > H - R) return false;
  if (state.placeZone === 'kitchen' && y < KITCHEN_Y) return false;
  if (state.placeZone === 'D') {
    const dx = x - cx, dy = y - SNK.baulkY;
    if (dy < 0 || dx * dx + dy * dy > SNK.Dr * SNK.Dr) return false;
  }
  return !overlaps(state.balls, x, y, R, 0);
}

function spiralFree(state, x, y, id, zoneCheck) {
  const { R } = CFG[state.type];
  for (let d = 0; d < 400; d += 2) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
      if (zoneCheck ? zoneCheck(px, py) : (px > R && px < TABLE.W - R && py > R && py < TABLE.H - R && !overlaps(state.balls, px, py, R, id)))
        return [px, py];
      if (d === 0) break;
    }
  }
  return [x, y];
}

function resetCue(s) {
  const cue = s.balls.find((b) => b.id === 0);
  const [dx, dy] = s.type === 'pool' ? [cx, 800] : [225, 830];
  const [x, y] = spiralFree(s, dx, dy, 0, (px, py) => canPlaceCue(s, px, py));
  Object.assign(cue, { x, y, potted: false });
}

function respotColours(s, ids) {
  const { R } = CFG.snooker;
  for (const id of ids) {
    const b = s.balls.find((x) => x.id === id);
    b.potted = true; // exclude itself while searching
    const order = [id, 21, 20, 19, 18, 17, 16];
    let pos = null;
    for (const sid of order) {
      const [x, y] = SNOOKER_SPOTS[sid];
      if (!overlaps(s.balls, x, y, R, id)) { pos = [x, y]; break; }
    }
    if (!pos) pos = spiralFree(s, ...SNOOKER_SPOTS[id], id);
    Object.assign(b, { x: pos[0], y: pos[1], potted: false });
  }
}

export function applyRules(start, sim) {
  const s = clone(start);
  s.balls = sim.balls.map((b) => ({ id: b.id, x: b.x, y: b.y, potted: b.potted }));
  s.shots = (s.shots || 0) + 1;
  s.ballInHand = false;
  s.placeZone = 'any';
  return start.type === 'pool' ? poolRules(start, s, sim.events) : snookerRules(start, s, sim.events);
}

function poolRules(start, s, ev) {
  const me = start.turn, opp = 1 - me;
  const groups = [...start.pool.groups];
  const left = (g, balls) => balls.filter((b) => !b.potted && poolGroupIds(g).includes(b.id)).length;
  const myG = groups[me];
  const onEight = !!myG && left(myG, start.balls) === 0;

  let foul = null;
  if (ev.cuePotted) foul = 'Scratch';
  else if (ev.firstHit == null) foul = 'No ball hit';
  else if (myG && !(onEight ? ev.firstHit === 8 : poolGroupIds(myG).includes(ev.firstHit))) foul = 'Wrong ball hit first';
  else if (!myG && ev.firstHit === 8) foul = 'Hit the 8-ball first';

  if (ev.potted.includes(8)) {
    s.winner = onEight && !foul ? me : opp;
    s.message = s.winner === me ? '8-ball sunk — victory!' : foul ? `8-ball sunk on a foul (${foul})` : '8-ball sunk too early!';
    if (ev.cuePotted) resetCue(s);
    s.turn = me;
    return s;
  }

  let assigned = false;
  if (!myG && !foul) {
    const f = ev.potted.find((id) => id !== 8);
    if (f != null) { groups[me] = f < 8 ? 'solids' : 'stripes'; groups[opp] = f < 8 ? 'stripes' : 'solids'; assigned = true; }
  }
  s.pool = { groups };
  const mine = groups[me] ? ev.potted.filter((id) => poolGroupIds(groups[me]).includes(id)).length : 0;

  if (foul) {
    s.turn = opp; s.ballInHand = true; s.placeZone = 'any';
    if (ev.cuePotted) resetCue(s);
    s.message = `Foul: ${foul} — ball in hand`;
  } else if (mine > 0) {
    s.turn = me;
    s.message = assigned ? `Groups set: ${groups[me]} — shoot again` : 'Nice pot — shoot again';
  } else {
    s.turn = opp;
    s.message = ev.potted.length ? "Potted opponent's ball" : 'No pot';
  }
  return s;
}

const redsLeft = (s) => s.balls.some((b) => isRed(b.id) && !b.potted);
const lowestColour = (s) => { const c = s.balls.filter((b) => isColour(b.id) && !b.potted).map((b) => b.id); return c.length ? Math.min(...c) : null; };

function snookerRules(start, s, ev) {
  const me = start.turn, opp = 1 - me;
  const sn = clone(start.snooker);
  const tgt = sn.target;
  const V = snookerValue;

  const legalFirst = tgt === 'red' ? isRed(ev.firstHit) : tgt === 'colour' ? isColour(ev.firstHit) : ev.firstHit === tgt;
  const legalPot = (id) => (tgt === 'red' ? isRed(id) : tgt === 'colour' ? id === ev.firstHit : id === tgt);
  let foul = null;
  if (ev.cuePotted) foul = 'In-off';
  else if (ev.firstHit == null) foul = 'Missed all balls';
  else if (!legalFirst) foul = 'Wrong ball hit first';
  else if (ev.potted.some((id) => !legalPot(id))) foul = 'Wrong ball potted';
  const pottedColours = ev.potted.filter(isColour);

  if (foul) {
    const onVal = tgt === 'red' ? 1 : tgt === 'colour' ? (isColour(ev.firstHit) ? V(ev.firstHit) : 0) : V(tgt);
    const pen = Math.max(4, onVal, V(ev.firstHit), ...ev.potted.map(V));
    sn.scores[opp] += pen;
    respotColours(s, pottedColours);
    s.turn = opp;
    if (ev.cuePotted) { s.ballInHand = true; s.placeZone = 'D'; resetCue(s); }
    s.message = `Foul: ${foul} (+${pen} to opponent)`;
    sn.target = redsLeft(s) ? 'red' : lowestColour(s);
  } else if (ev.potted.length) {
    const pts = ev.potted.reduce((a, id) => a + V(id), 0);
    sn.scores[me] += pts;
    s.turn = me;
    if (tgt === 'red') sn.target = 'colour';
    else if (tgt === 'colour') { respotColours(s, pottedColours); sn.target = redsLeft(s) ? 'red' : lowestColour(s); }
    else sn.target = lowestColour(s);
    s.message = `+${pts} — keep going`;
  } else {
    s.turn = opp;
    sn.target = redsLeft(s) ? 'red' : lowestColour(s);
    s.message = 'No pot';
  }
  s.snooker = sn;

  if (sn.target == null) {
    const [a, b] = sn.scores;
    s.winner = a === b ? 'tie' : a > b ? 0 : 1;
    s.message = 'Frame over';
  }
  return s;
}
