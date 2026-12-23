// Usage: npm run loadtest -- https://your-app.onrender.com 50 30
import WebSocket from 'ws';
const [url = 'http://localhost:3000', clients = '50', seconds = '30'] = process.argv.slice(2);
const wsUrl = `${url.replace(/^http/, 'ws')}/ws?matchId=demo`;
const arrivals = new Map(); // seq -> arrival times
const sockets = Array.from({ length: Number(clients) }, () => {
  const ws = new WebSocket(wsUrl);
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    if (m.type !== 'ball') return;
    if (!arrivals.has(m.seq)) arrivals.set(m.seq, []);
    arrivals.get(m.seq).push({ at: Date.now(), ts: m.ts });
  });
  ws.on('error', (e) => console.error(e.message));
  return ws;
});
setTimeout(() => {
  const seqs = [...arrivals.keys()].sort((a, b) => a - b).slice(1, -1); // edges are partial
  const missed = seqs.reduce((n, s) => n + sockets.length - arrivals.get(s).length, 0);
  const spread = Math.max(0, ...seqs.map((s) => { const t = arrivals.get(s).map((a) => a.at); return Math.max(...t) - Math.min(...t); }));
  const delays = seqs.flatMap((s) => arrivals.get(s).map((a) => a.at - a.ts)).sort((a, b) => a - b);
  console.log({ clients: sockets.length, balls: seqs.length, missed, worstSpreadMs: spread, p95DelayMs: delays[Math.floor(delays.length * 0.95)], note: 'delay compares client and server clocks' });
  sockets.forEach((s) => s.terminate());
  process.exit(seqs.length && !missed && spread < 1000 ? 0 : 1);
}, Number(seconds) * 1000);
