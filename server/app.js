import express from 'express';
import crypto from 'crypto';
import { connectDB } from './db.js';
import Game from './Game.js';
import { User, Invite } from './User.js';

const app = express();
app.use(express.json({ limit: '1mb' }));

app.use(async (req, res, next) => {
  try { await connectDB(); next(); }
  catch (e) { res.status(500).json({ error: 'Database connection failed: ' + e.message }); }
});

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const randCode = (n) => Array.from({ length: n }, () => ALPHA[crypto.randomInt(ALPHA.length)]).join('');
const newToken = () => crypto.randomBytes(16).toString('hex');
const cleanName = (n) => String(n || 'Player').trim().slice(0, 16) || 'Player';
const ONLINE_MS = 30 * 1000;
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const pub = (g) => ({
  code: g.code, type: g.type, status: g.status, version: g.version,
  players: g.players.map((p) => p.name), uids: g.players.map((p) => p.uid || null),
  state: g.state, lastShot: g.lastShot || null,
});

// ---- identity: headers x-uid / x-key (optional on game routes, required on social routes)
async function getUser(req) {
  const uid = req.get('x-uid'), key = req.get('x-key');
  if (!uid || !key) return null;
  const u = await User.findOne({ uid });
  if (!u || u.key !== key) return null;
  if (Date.now() - u.lastSeen > 10 * 1000) { u.lastSeen = new Date(); await u.save(); }
  return u;
}
const auth = wrap(async (req, res, next) => {
  req.user = await getUser(req);
  if (!req.user) return res.status(401).json({ error: 'Sign in again' });
  next();
});

async function createGame(type, state, player) {
  for (let i = 0; i < 5; i++) {
    try { return await Game.create({ code: randCode(5), type, state, players: [player] }); }
    catch (e) { if (e.code !== 11000) throw e; }
  }
  throw new Error('Could not create game');
}
async function joinGame(code, player) {
  return Game.findOneAndUpdate(
    { code, 'players.1': { $exists: false } },
    { $push: { players: player }, $set: { status: 'playing' }, $inc: { version: 1 } },
    { new: true }
  );
}

app.get('/api/health', (req, res) => res.json({ ok: true }));

// ================= accounts =================
const hashPass = (pw, salt = crypto.randomBytes(16).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
const checkPass = (pw, stored) => {
  const [salt, h] = String(stored || '').split(':');
  if (!salt || !h) return false;
  const a = Buffer.from(hashPass(pw, salt).split(':')[1], 'hex'), b = Buffer.from(h, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};
const session = (u) => ({ uid: u.uid, key: u.key, name: u.name, username: u.username });

app.post('/api/auth/signup', wrap(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  if (!/^[a-z0-9_]{3,16}$/.test(username)) return res.status(400).json({ error: 'Username: 3–16 letters, numbers or _' });
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (await User.exists({ username })) return res.status(409).json({ error: 'Username already taken' });
  for (let i = 0; i < 5; i++) {
    try {
      const u = await User.create({
        uid: randCode(6), key: newToken(), username, passHash: hashPass(password),
        name: cleanName(req.body?.name || username),
      });
      return res.json(session(u));
    } catch (e) {
      if (e.code !== 11000) throw e;
      if (e.keyPattern?.username) return res.status(409).json({ error: 'Username already taken' });
    }
  }
  res.status(500).json({ error: 'Could not create account' });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const username = String(req.body?.username || '').trim().toLowerCase();
  const u = await User.findOne({ username });
  if (!u || !checkPass(String(req.body?.password || ''), u.passHash)) return res.status(401).json({ error: 'Wrong username or password' });
  res.json(session(u));
}));

// ================= users & friends =================

app.patch('/api/me', auth, wrap(async (req, res) => {
  req.user.name = cleanName(req.body?.name);
  await req.user.save();
  res.json({ ok: true, name: req.user.name });
}));

// Everything the home screen needs in one round trip
app.get('/api/me', auth, wrap(async (req, res) => {
  const u = req.user;
  const [friends, invites, games] = await Promise.all([
    User.find({ uid: { $in: u.friends } }, 'uid name username lastSeen').lean(),
    Invite.find({ to: u.uid, status: 'pending' }).sort({ createdAt: -1 }).limit(20).lean(),
    Game.find({ 'players.uid': u.uid, updatedAt: { $gt: new Date(Date.now() - 3 * 24 * 3600 * 1000) } })
      .sort({ updatedAt: -1 }).limit(30).lean(),
  ]);
  const now = Date.now();
  res.json({
    me: { uid: u.uid, name: u.name, username: u.username },
    friends: friends
      .map((f) => ({ uid: f.uid, name: f.name, username: f.username, online: now - new Date(f.lastSeen) < ONLINE_MS }))
      .sort((a, b) => b.online - a.online || a.name.localeCompare(b.name)),
    invites: invites.map((i) => ({ id: String(i._id), from: i.from, fromName: i.fromName, type: i.type, code: i.code, at: i.createdAt })),
    games: games.map((g) => {
      const me = g.players.findIndex((p) => p.uid === u.uid), opp = g.players[1 - me];
      const st = g.state || {};
      return {
        code: g.code, type: g.type, status: g.status, me, token: g.players[me].token,
        opponent: opp?.name || null,
        myTurn: g.status === 'playing' && st.winner == null && st.turn === me,
        result: st.winner == null ? null : st.winner === 'tie' ? 'tie' : st.winner === me ? 'won' : 'lost',
        at: g.updatedAt,
      };
    }),
  });
}));

app.post('/api/friends', auth, wrap(async (req, res) => {
  const q = String(req.body?.username || '').trim().replace(/^@/, '').toLowerCase();
  const f = await User.findOne({ username: q });
  if (!f) return res.status(404).json({ error: `No player called @${q}` });
  const fid = f.uid;
  if (fid === req.user.uid) return res.status(400).json({ error: "That's you!" });
  await Promise.all([
    User.updateOne({ uid: req.user.uid }, { $addToSet: { friends: fid } }),
    User.updateOne({ uid: fid }, { $addToSet: { friends: req.user.uid } }), // friendship is mutual
  ]);
  res.json({ uid: f.uid, name: f.name });
}));

app.delete('/api/friends/:uid', auth, wrap(async (req, res) => {
  const fid = req.params.uid.toUpperCase();
  await Promise.all([
    User.updateOne({ uid: req.user.uid }, { $pull: { friends: fid } }),
    User.updateOne({ uid: fid }, { $pull: { friends: req.user.uid } }),
  ]);
  res.json({ ok: true });
}));

// ================= invites =================
app.post('/api/invites', auth, wrap(async (req, res) => {
  const { to, type, state } = req.body || {};
  if (!['pool', 'snooker'].includes(type) || !state) return res.status(400).json({ error: 'Bad request' });
  if (!req.user.friends.includes(to)) return res.status(403).json({ error: 'You can only invite friends' });
  const token = newToken();
  const g = await createGame(type, state, { name: req.user.name, token, uid: req.user.uid });
  await Invite.create({ from: req.user.uid, fromName: req.user.name, to, type, code: g.code });
  res.json({ game: pub(g), token, me: 0 });
}));

app.post('/api/invites/:id/:action(accept|decline)', auth, wrap(async (req, res) => {
  const inv = await Invite.findOne({ _id: req.params.id, to: req.user.uid, status: 'pending' }).catch(() => null);
  if (!inv) return res.status(404).json({ error: 'Invite expired' });
  inv.status = req.params.action === 'accept' ? 'accepted' : 'declined';
  await inv.save();
  if (inv.status === 'declined') {
    await Game.updateOne({ code: inv.code, status: 'waiting' }, { $set: { status: 'over', 'state.message': 'Invite declined' } });
    return res.json({ ok: true });
  }
  const token = newToken();
  const g = await joinGame(inv.code, { name: req.user.name, token, uid: req.user.uid });
  if (!g) return res.status(409).json({ error: 'Game no longer available' });
  res.json({ game: pub(g), token, me: 1 });
}));

// ================= games =================
// Create a game (client sends the randomly racked initial state)
app.post('/api/games', wrap(async (req, res) => {
  const { type, name, state } = req.body || {};
  if (!['pool', 'snooker'].includes(type) || !state) return res.status(400).json({ error: 'Bad request' });
  const u = await getUser(req), token = newToken();
  const g = await createGame(type, state, { name: u?.name || cleanName(name), token, uid: u?.uid });
  res.json({ game: pub(g), token, me: 0 });
}));

app.post('/api/games/:code/join', wrap(async (req, res) => {
  const code = req.params.code.toUpperCase();
  const u = await getUser(req);
  if (u) { // already in this game (e.g. another device) → hand back the seat
    const mine = await Game.findOne({ code, 'players.uid': u.uid });
    if (mine) { const me = mine.players.findIndex((p) => p.uid === u.uid); return res.json({ game: pub(mine), token: mine.players[me].token, me }); }
  }
  const token = newToken();
  const g = await joinGame(code, { name: u?.name || cleanName(req.body?.name), token, uid: u?.uid });
  if (!g) {
    const exists = await Game.exists({ code });
    return res.status(exists ? 409 : 404).json({ error: exists ? 'Game is full' : 'Game not found' });
  }
  // playing someone via a link makes you friends automatically
  const host = g.players[0].uid;
  if (u && host && host !== u.uid) {
    await Promise.all([
      User.updateOne({ uid: u.uid }, { $addToSet: { friends: host } }),
      User.updateOne({ uid: host }, { $addToSet: { friends: u.uid } }),
    ]);
  }
  res.json({ game: pub(g), token, me: 1 });
}));

// ?v=N → cheap "nothing new" reply when the client is already up to date
app.get('/api/games/:code', wrap(async (req, res) => {
  const code = req.params.code.toUpperCase();
  const v = Number(req.query.v);
  if (Number.isFinite(v)) {
    const head = await Game.findOne({ code }, 'version').lean();
    if (!head) return res.status(404).json({ error: 'Game not found' });
    if (head.version === v) return res.json({ unchanged: true, version: v });
  }
  const g = await Game.findOne({ code });
  if (!g) return res.status(404).json({ error: 'Game not found' });
  res.json(pub(g));
}));

// Submit a shot: shooter simulates locally, sends shot + resulting state
app.post('/api/games/:code/shot', wrap(async (req, res) => {
  const { token, version, shot, startState, state } = req.body || {};
  const g = await Game.findOne({ code: req.params.code.toUpperCase() });
  if (!g) return res.status(404).json({ error: 'Game not found' });
  const me = g.players.findIndex((p) => p.token === token);
  if (me < 0) return res.status(403).json({ error: 'Not a player' });
  if (g.status !== 'playing') return res.status(409).json({ error: 'Game not in progress' });
  if (g.state.turn !== me) return res.status(409).json({ error: 'Not your turn' });
  if (version !== g.version) return res.status(409).json({ error: 'Out of sync' });

  const next = g.version + 1;
  const updated = await Game.findOneAndUpdate(
    { _id: g._id, version: g.version },
    { $set: {
        state, version: next,
        lastShot: { by: me, version: next, shot, startState },
        status: state.winner !== null && state.winner !== undefined ? 'over' : 'playing',
    } },
    { new: true }
  );
  if (!updated) return res.status(409).json({ error: 'Out of sync' });
  res.json(pub(updated));
}));

app.post('/api/games/:code/rematch', wrap(async (req, res) => {
  const { token, state } = req.body || {};
  const g = await Game.findOne({ code: req.params.code.toUpperCase() });
  if (!g) return res.status(404).json({ error: 'Game not found' });
  if (!g.players.some((p) => p.token === token)) return res.status(403).json({ error: 'Not a player' });
  if (g.status !== 'over' || g.players.length < 2) return res.json(pub(g));
  g.state = state; g.status = 'playing'; g.lastShot = null; g.version += 1;
  g.markModified('state');
  await g.save();
  res.json(pub(g));
}));

app.use((err, req, res, next) => res.status(500).json({ error: err.message || 'Server error' }));

export default app;
