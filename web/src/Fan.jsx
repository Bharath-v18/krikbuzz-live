import { useEffect, useRef, useState } from 'react';
import { api, BASE, useLoad } from './api.js';

const BUCKETS = ['0-5', '6-10', '11+'];

export function Account({ session, setSession }) {
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [push, setPush] = useState('');

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try { setSession(await api(`/api/auth/${mode}`, { body: Object.fromEntries(new FormData(e.target)) })); }
    catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function enablePush() {
    try {
      if (!('PushManager' in window)) throw new Error('This browser does not support push');
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked');
      const { key } = await api('/api/push/key');
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      await api('/api/push/subscribe', { body: { subscription }, token: session.token });
      setPush('Wicket alerts are on.');
    } catch (err) { setPush(err.message); }
  }

  if (session) {
    return (
      <section className="card">
        <h2>{session.user.name} <span>{session.user.role}</span></h2>
        <button onClick={enablePush}>Notify me on wickets</button>{' '}
        <button className="secondary" onClick={() => setSession(null)}>Log out</button>
        <p role="status">{push}</p>
      </section>
    );
  }
  return (
    <form className="card" onSubmit={submit}>
      <h2>{mode === 'login' ? 'Log in' : 'Create account'}</h2>
      {mode === 'signup' && <label>Name<input name="name" required maxLength={40} autoComplete="name" /></label>}
      <label>Email<input name="email" type="email" required autoComplete="email" /></label>
      <label>Password<input name="password" type="password" required minLength={6} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>
      {error && <p className="notice error" role="alert">{error}</p>}
      <button disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Sign up'}</button>{' '}
      <button type="button" className="link" onClick={() => setMode(mode === 'login' ? 'signup' : 'login')}>{mode === 'login' ? 'New here? Sign up' : 'Have an account? Log in'}</button>
    </form>
  );
}

const LoginPrompt = ({ login, what }) => <p className="notice"><button onClick={login}>Log in to {what}</button></p>;

export function Predict({ session, authed, login, match, last, liveBoard }) {
  const board = useLoad(`${BASE}/leaderboard`);
  const [current, setCurrent] = useState(match);
  const [mine, setMine] = useState([]);
  const [message, setMessage] = useState('');

  // The server decides which over is open; ask again after every ball.
  useEffect(() => { api(BASE).then((d) => setCurrent(d.match)).catch(() => {}); }, [last?.seq]);
  useEffect(() => {
    if (session) authed(`${BASE}/predictions`).then((d) => setMine(d.predictions)).catch((e) => setMessage(e.message));
    else setMine([]);
  }, [session, liveBoard]);

  const open = current?.openOver;
  const same = (p) => open && p.game === open.game && p.innings === open.innings && p.over === open.over;
  const picked = mine.find(same);
  const rows = liveBoard ?? board.data?.leaderboard;

  async function predict(bucket) {
    setMessage('');
    try {
      const { prediction } = await authed(`${BASE}/predictions`, { innings: open.innings, over: open.over, bucket });
      setMine((list) => [prediction, ...list]);
      setMessage(`Locked in ${bucket} for over ${prediction.over}.`);
      board.reload();
    } catch (e) { setMessage(e.message); }
  }

  return (
    <>
      <section className="card">
        <h2>Predict the next over</h2>
        {!open ? <p>Loading…</p> : <p>Innings {open.innings}, over {open.over}: how many runs? 10 points if right, 3 if one bucket off.</p>}
        {session ? (
          <div className="buckets" role="group" aria-label="Runs in the over">
            {BUCKETS.map((b) => <button key={b} disabled={!open || Boolean(picked)} aria-pressed={picked?.bucket === b} onClick={() => predict(b)}>{b}</button>)}
          </div>
        ) : <LoginPrompt login={login} what="predict" />}
        <p role="status">{message}</p>
        {mine.length > 0 && (
          <ul className="plain">{mine.slice(0, 5).map((p) => (
            <li key={`${p.game}-${p.innings}-${p.over}`}>Innings {p.innings}, over {p.over}: {p.bucket} · {p.points == null ? 'waiting' : `${p.points} pts`}</li>
          ))}</ul>
        )}
      </section>
      <section className="card">
        <h2>Leaderboard</h2>
        {!rows ? <p>{board.error || 'Loading…'}</p> : !rows.length ? <p>No predictions yet. Be the first.</p> : (
          <table>
            <thead><tr><th scope="col">Fan</th><th scope="col">Exact</th><th scope="col">Points</th></tr></thead>
            <tbody>{rows.slice(0, 20).map((r) => (
              <tr key={r.userId} className={r.userId === session?.user.id ? 'me' : ''}><th scope="row">{r.rank}. {r.name}</th><td>{r.correct}</td><td>{r.points}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </>
  );
}

export function Chat({ session, authed, login, liveMessages }) {
  const history = useLoad(`${BASE}/chat`);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const end = useRef(null);
  const byId = new Map([...(history.data?.messages ?? []), ...liveMessages].map((m) => [m.id, m]));
  const messages = [...byId.values()].sort((a, b) => a.id - b.id);
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [messages.length]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setError('');
    try { await authed(`${BASE}/chat`, { text }); setText(''); }
    catch (err) { setError(err.message); }
  }

  return (
    <section className="card">
      <h2>Fan chat</h2>
      {history.loading && <p>Loading chat…</p>}
      {!history.loading && !messages.length && <p>{history.error || 'No messages yet. Say something about the game.'}</p>}
      <ul className="chat" role="log" aria-label="Messages">
        {messages.map((m) => <li key={m.id}><strong>{m.name}</strong> {m.text}</li>)}
        <li ref={end} aria-hidden="true" />
      </ul>
      {session ? (
        <form className="row" onSubmit={send}>
          <input aria-label="Message" value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder="Cheer your side" />
          <button>Send</button>
        </form>
      ) : <LoginPrompt login={login} what="chat" />}
      {error && <p className="notice error" role="alert">{error}</p>}
    </section>
  );
}

const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;

export function Ask({ session, authed, login }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState('');

  async function submit(q, speak = false) {
    if (!q.trim() || busy) return;
    setBusy(true); setError('');
    try {
      const { answer } = await authed(`${BASE}/ask`, { question: q });
      setHistory((h) => [{ q, answer, id: Date.now() }, ...h].slice(0, 10));
      setQuestion('');
      if (speak) window.speechSynthesis?.speak(new SpeechSynthesisUtterance(answer));
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  function listen() {
    const recognition = new Recognition();
    recognition.lang = 'en-IN';
    recognition.onresult = (e) => { const said = e.results[0][0].transcript; setQuestion(said); submit(said, true); };
    recognition.onerror = () => setError('Could not hear you. Check microphone permission.');
    recognition.onend = () => setListening(false);
    setListening(true); setError('');
    recognition.start();
  }

  if (!session) return <LoginPrompt login={login} what="ask the match" />;
  return (
    <section className="card">
      <h2>Ask the match</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); submit(question); }}>
        <input aria-label="Your question" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={200} placeholder="Who is the top scorer?" />
        <button disabled={busy}>{busy ? '…' : 'Ask'}</button>
        {Recognition && <button type="button" className="secondary" onClick={listen} disabled={listening || busy} aria-label="Ask by voice">{listening ? 'Listening…' : '🎤'}</button>}
      </form>
      <div className="suggest">{['What is the score?', 'Who is the best bowler?', 'How many sixes?'].map((q) => <button key={q} className="secondary" onClick={() => submit(q)}>{q}</button>)}</div>
      {error && <p className="notice error" role="alert">{error}</p>}
      <div aria-live="polite">
        {!history.length && <p className="meta">Answers come only from this match's stored balls.</p>}
        {history.map((h) => <div key={h.id} className="qa"><p><strong>{h.q}</strong></p><p>{h.answer}</p></div>)}
      </div>
    </section>
  );
}
