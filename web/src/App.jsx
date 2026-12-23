import { useEffect, useState } from 'react';
import { useLive } from './useLive.js';
import { api } from './api.js';
import { Scoreboard, Feed, Scorecard } from './Match.jsx';
import { Predict, Chat, Ask, Account } from './Fan.jsx';

const TABS = ['Live', 'Scorecard', 'Predict', 'Chat', 'Ask'];

function readSession() {
  try { return JSON.parse(localStorage.getItem('krikbuzz-session')); } catch { return null; }
}

export default function App() {
  const [session, setSession] = useState(readSession);
  const [tab, setTab] = useState('Live');
  const [account, setAccount] = useState(false);
  const [leaderboard, setLeaderboard] = useState(null);
  const [chat, setChat] = useState([]);
  const { balls, match, status, error } = useLive((event) => {
    if (event.type === 'leaderboard') setLeaderboard(event.leaderboard);
    if (event.type === 'chat') setChat((list) => [...list, event.message].slice(-100));
  });

  useEffect(() => {
    try {
      if (session) localStorage.setItem('krikbuzz-session', JSON.stringify(session));
      else localStorage.removeItem('krikbuzz-session');
    } catch { /* private mode: stay logged in for this tab only */ }
  }, [session]);

  // Calls that need a login: on 401 drop the session and show the form.
  async function authed(path, body) {
    try {
      return await api(path, { body, token: session?.token });
    } catch (e) {
      if (e.status === 401) { setSession(null); setAccount(true); }
      throw e;
    }
  }

  const last = balls[balls.length - 1];
  const fan = { session, authed, login: () => setAccount(true) };

  function onKeyDown(e) {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = TABS[(TABS.indexOf(tab) + step + TABS.length) % TABS.length];
    setTab(next);
    document.getElementById(`tab-${next}`).focus();
  }

  return (
    <>
      <a className="skip" href="#panel">Skip to content</a>
      <header>
        <div className="bar">
          <h1>Krikbuzz Live</h1>
          <span className={`status ${status}`} role="status">{status === 'live' ? '● Live' : status === 'offline' ? 'Reconnecting…' : 'Connecting…'}</span>
          <button className="link" onClick={() => setAccount((v) => !v)} aria-expanded={account}>{session ? session.user.name : 'Log in'}</button>
        </div>
        <Scoreboard match={match} last={last} />
        <div role="tablist" aria-label="Match sections" className="tabs" onKeyDown={onKeyDown}>
          {TABS.map((t) => (
            <button key={t} id={`tab-${t}`} role="tab" aria-selected={tab === t} aria-controls="panel" tabIndex={tab === t ? 0 : -1} onClick={() => setTab(t)}>{t}</button>
          ))}
        </div>
      </header>
      <main id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={-1}>
        {error && <p className="notice error" role="alert">{error}. Retrying…</p>}
        {account && <Account session={session} setSession={(s) => { setSession(s); setAccount(false); }} />}
        {tab === 'Live' && <Feed balls={balls} status={status} />}
        {tab === 'Scorecard' && <Scorecard seq={last?.seq} />}
        {tab === 'Predict' && <Predict {...fan} match={match} last={last} liveBoard={leaderboard} />}
        {tab === 'Chat' && <Chat {...fan} liveMessages={chat} />}
        {tab === 'Ask' && <Ask {...fan} />}
      </main>
    </>
  );
}
