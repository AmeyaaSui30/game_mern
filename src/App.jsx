import { useState } from 'react';
import Lobby from './components/Lobby.jsx';
import Login from './components/Login.jsx';
import GameScreen from './components/GameScreen.jsx';
import { identity } from './api.js';

export default function App() {
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(() => identity.get()?.username ? identity.get() : null);
  const exit = () => { setSession(null); history.replaceState(null, '', location.pathname); };
  const logout = () => { identity.clear(); setUser(null); };

  if (session) return <GameScreen session={session} onExit={exit} />;
  if (!user) return <Login onDone={setUser} onLocal={() => setSession({ mode: 'local', type: localStorage.getItem('mg_type') || 'pool' })} />;
  return <Lobby onStart={setSession} onLogout={logout} />;
}
