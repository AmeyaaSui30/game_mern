// Device identity (friend code + secret key), created on first launch
export const identity = {
  get() { try { return JSON.parse(localStorage.getItem('mg_user')); } catch { return null; } },
  set(u) { localStorage.setItem('mg_user', JSON.stringify(u)); },
  clear() { localStorage.removeItem('mg_user'); },
};

async function req(path, opts = {}) {
  const u = identity.get();
  const r = await fetch('/api' + path, {
    method: opts.method || 'GET',
    headers: { 'Content-Type': 'application/json', ...(u ? { 'x-uid': u.uid, 'x-key': u.key } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'Request failed'), { status: r.status });
  return d;
}

export const api = {
  // games
  create: (type, name, state) => req('/games', { method: 'POST', body: { type, name, state } }),
  join: (code, name) => req(`/games/${code}/join`, { method: 'POST', body: { name } }),
  get: (code, version) => req(`/games/${code}${version != null ? `?v=${version}` : ''}`),
  shot: (code, body) => req(`/games/${code}/shot`, { method: 'POST', body }),
  rematch: (code, body) => req(`/games/${code}/rematch`, { method: 'POST', body }),
  // social
  signup: (username, password, name) => req('/auth/signup', { method: 'POST', body: { username, password, name } }),
  login: (username, password) => req('/auth/login', { method: 'POST', body: { username, password } }),
  me: () => req('/me'),
  rename: (name) => req('/me', { method: 'PATCH', body: { name } }),
  addFriend: (username) => req('/friends', { method: 'POST', body: { username } }),
  removeFriend: (uid) => req(`/friends/${uid}`, { method: 'DELETE' }),
  invite: (to, type, state) => req('/invites', { method: 'POST', body: { to, type, state } }),
  respond: (id, action) => req(`/invites/${id}/${action}`, { method: 'POST' }),
};

