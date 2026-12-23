import { useEffect, useRef, useState } from 'react';
import { api, BASE } from './api.js';

const KEEP = 60;
const SAVED = 'krikbuzz-balls';

// The newest balls this phone has seen, for opening the app without a network.
function savedBalls() {
  try { return JSON.parse(localStorage.getItem(SAVED)) || []; } catch { return []; }
}

// Live match state over one WebSocket. Remembers the last seq and asks for it on reconnect.
export function useLive(onEvent) {
  const [balls, setBalls] = useState([]);
  const [match, setMatch] = useState(null);
  const [status, setStatus] = useState('connecting'); // connecting | live | offline
  const [error, setError] = useState(null);
  const handler = useRef(onEvent);
  handler.current = onEvent;

  useEffect(() => {
    let ws, retry, last = 0, attempts = 0, closed = false, loaded = false;

    let seen = [];
    const add = (ball) => {
      if (ball.seq <= last) return;
      last = ball.seq;
      seen = [...seen, ball].slice(-KEEP);
      try { localStorage.setItem(SAVED, JSON.stringify(seen.slice(-12))); } catch { /* storage unavailable */ }
      setBalls((list) => [...list, ball].slice(-KEEP));
    };

    // Going to the background: refresh the offline copy of the scorecard.
    const keepOffline = () => { if (document.hidden && navigator.onLine) fetch(`${BASE}/scorecard`).catch(() => {}); };
    document.addEventListener('visibilitychange', keepOffline);

    async function connect() {
      clearTimeout(retry);
      try {
        if (!loaded) {
          const [recent, current] = await Promise.all([api(`${BASE}/recent`), api(BASE)]);
          // If the saved balls are newer than the reply, the reply is an old offline copy.
          const saved = savedBalls();
          const stale = !navigator.onLine && saved.at(-1)?.seq > (recent.balls.at(-1)?.seq ?? 0);
          (stale ? saved : recent.balls).forEach(add);
          setMatch(current.match);
          loaded = true;
        }
        setError(null);
      } catch (e) {
        setError(e.message);
        return schedule();
      }
      if (closed) return;
      const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
      ws = new WebSocket(`${protocol}://${location.host}/ws?matchId=demo${last ? `&since=${last}` : ''}`);
      ws.onopen = () => {
        attempts = 0;
        setStatus('live');
        api(BASE).then((d) => setMatch(d.match)).catch(() => {});
      };
      ws.onmessage = ({ data }) => {
        const event = JSON.parse(data);
        if (event.type === 'ball') add(event);
        if (event.type === 'commentary') setBalls((list) => list.map((b) => (b.seq === event.seq ? { ...b, commentary: event.text, ai: event.source === 'ai' } : b)));
        handler.current?.(event);
      };
      ws.onclose = () => { if (!closed) schedule(); };
    }

    // Exponential backoff with jitter, so 100k phones do not all return in the same instant.
    function schedule() {
      setStatus('offline');
      const delay = Math.min(15000, 500 * 2 ** attempts++) * (0.5 + Math.random());
      retry = setTimeout(connect, delay);
    }

    const offline = () => ws?.close();
    const online = () => { if (!ws || ws.readyState === WebSocket.CLOSED) { attempts = 0; connect(); } };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    connect();
    return () => {
      closed = true;
      clearTimeout(retry);
      ws?.close();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      document.removeEventListener('visibilitychange', keepOffline);
    };
  }, []);

  return { balls, match, status, error };
}
