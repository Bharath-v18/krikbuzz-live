// WebSocket fan-out with gap-free replay.
import { WebSocketServer } from 'ws';

const MAX_BUFFERED = 1_000_000; // bytes queued for one socket before we drop a slow client

export function createHub(server, { store, bus, matchId }) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  const clients = new Set();

  function send(client, message, raw) {
    if (client.ws.readyState !== 1) return;
    // A slow client is cut off rather than allowed to eat memory; it reconnects and replays.
    if (client.ws.bufferedAmount > MAX_BUFFERED) return client.ws.terminate();
    if (message.type === 'ball') {
      if (message.seq <= client.last) return; // already sent during replay
      client.last = message.seq;
    }
    client.ws.send(raw ?? JSON.stringify(message));
  }

  wss.on('connection', async (ws, req) => {
    const params = new URL(req.url, 'http://x').searchParams;
    if (params.get('matchId') !== matchId) return ws.close(4004, 'unknown match');
    const sinceParam = params.get('since');
    const since = Number(sinceParam);
    const replay = sinceParam !== null && Number.isInteger(since) && since >= 0;
    const client = { ws, last: 0, pending: [], alive: true };
    clients.add(client); // join first: balls bowled during the database read are buffered
    ws.on('close', () => clients.delete(client));
    ws.on('error', () => ws.terminate());
    ws.on('pong', () => { client.alive = true; });
    try {
      if (replay) {
        const latest = (await store.lastBall(matchId))?.seq || 0;
        client.last = Math.min(since, latest); // a "since" from the future must not mute the feed
        for (const ball of await store.ballsSince(matchId, client.last)) send(client, ball);
      }
      const pending = client.pending;
      client.pending = null; // no await between here and the flush, so order is preserved
      for (const message of pending) send(client, message);
    } catch (e) {
      console.error('replay:', e.message);
      ws.close(1011, 'replay failed');
    }
  });

  bus.subscribe((event) => {
    if (event.matchId !== matchId || event.type === 'control') return;
    const raw = JSON.stringify(event); // serialise once for every client
    for (const client of clients) {
      if (client.pending) client.pending.push(event);
      else send(client, event, raw);
    }
  });

  const heartbeat = setInterval(() => {
    for (const client of clients) {
      if (!client.alive) client.ws.terminate();
      else { client.alive = false; client.ws.ping(); }
    }
  }, 30000);

  return {
    count: () => clients.size,
    close() { clearInterval(heartbeat); for (const c of clients) c.ws.terminate(); wss.close(); },
  };
}
