import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';

let app, base, fan, admin;

before(async () => {
  app = await createApp({
    databaseUrl: process.env.TEST_DATABASE_URL || '', dataDir: 'memory', redisUrl: '', jwtSecret: 'test',
    adminEmail: 'admin@test.dev', adminPassword: 'admin12345', simulator: false, ballIntervalMs: 2500, retainGames: 10,
    llm: { apiKey: '', baseUrl: '', model: '', commentaryPerMinute: 1, commentaryPerDay: 1 },
  });
  await new Promise((r) => app.server.listen(0, r));
  base = `127.0.0.1:${app.server.address().port}`;
  fan = await call('/api/auth/signup', { email: `fan${Date.now()}@test.dev`, password: 'secret123', name: 'Fan' });
  admin = await call('/api/auth/login', { email: 'admin@test.dev', password: 'admin12345' });
});
after(() => app.close());

async function call(path, body, token) {
  const res = await fetch(`http://${base}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, ...(await res.json()) };
}
const bowl = () => call('/api/matches/demo/simulate', {}, admin.body?.token ?? admin.token);

function socket(since) {
  const ws = new WebSocket(`ws://${base}/ws?matchId=demo&since=${since}`);
  const balls = [];
  ws.on('message', (raw) => { const m = JSON.parse(raw); if (m.type === 'ball') balls.push(m); });
  return new Promise((resolve) => ws.on('open', () => resolve({ ws, balls })));
}
const until = async (check) => { for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10)); assert.ok(check()); };

test('health', async () => {
  assert.deepEqual(await (await fetch(`http://${base}/api/health`)).json(), { status: 'ok' });
});

test('auth and roles', async () => {
  assert.equal(fan.user.role, 'fan');
  assert.ok(fan.token);
  assert.equal(admin.user.role, 'admin');
  const sneaky = await call('/api/auth/signup', { email: `x${Date.now()}@test.dev`, password: 'secret123', name: 'X', role: 'admin' });
  assert.equal(sneaky.user.role, 'fan');
  assert.equal((await call('/api/matches/demo/simulate', {})).status, 401);
  assert.equal((await call('/api/matches/demo/simulate', {}, fan.token)).status, 403);
});

test('balls have increasing seq and since returns only later ones', async () => {
  for (let i = 0; i < 3; i += 1) assert.equal((await bowl()).status, 200);
  const { balls } = await call('/api/matches/demo/balls?since=1');
  assert.deepEqual(balls.map((b) => b.seq), [2, 3]);
  assert.equal((await call('/api/matches')).matches[0].id, 'demo');
});

test('reconnect replays missed balls in order, then live, with no duplicates', async () => {
  const first = await socket(0);
  await until(() => first.balls.length >= 3);
  first.ws.close();
  const lastSeen = first.balls.at(-1).seq;
  await bowl(); await bowl();
  const pending = [bowl(), bowl()]; // bowled while the client is reconnecting
  const again = await socket(lastSeen);
  await Promise.all(pending);
  await bowl();
  await until(() => again.balls.length >= 5);
  assert.deepEqual(again.balls.map((b) => b.seq), [1, 2, 3, 4, 5].map((n) => lastSeen + n));
  again.ws.close();
});

test('predictions: one per over, locked after start, scored', async () => {
  const { matches: [m] } = await call('/api/matches');
  const { innings, over } = m.openOver;
  const body = { innings, over, bucket: '6-10' };
  assert.equal((await call('/api/matches/demo/predictions', body)).status, 401);
  assert.equal((await call('/api/matches/demo/predictions', body, fan.token)).status, 201);
  assert.equal((await call('/api/matches/demo/predictions', { ...body, bucket: '11+' }, fan.token)).status, 409);
  let balls = [];
  while (!balls.some((b) => b.over > over)) { await bowl(); ({ balls } = await call('/api/matches/demo/balls?since=0')); }
  assert.equal((await call('/api/matches/demo/predictions', body, fan.token)).status, 409);
  const runs = balls.filter((b) => b.over === over && b.innings === innings).reduce((n, b) => n + b.runs, 0);
  const { leaderboard } = await call('/api/matches/demo/leaderboard');
  const expected = runs >= 6 && runs <= 10 ? 10 : 3;
  assert.equal(leaderboard.find((r) => r.userId === fan.user.id).points, expected);
});

test('chat: moderation 422 and rate limit 429', async () => {
  assert.equal((await call('/api/matches/demo/chat', { text: 'you bastard' }, fan.token)).status, 422);
  for (let i = 0; i < 4; i += 1) assert.equal((await call('/api/matches/demo/chat', { text: `go team ${i}` }, fan.token)).status, 201);
  assert.equal((await call('/api/matches/demo/chat', { text: 'too fast' }, fan.token)).status, 429);
});

test('ask returns an answer', async () => {
  const res = await call('/api/matches/demo/ask', { question: 'What is the score?' }, fan.token);
  assert.equal(res.status, 200);
  assert.match(res.answer, /\d+\/\d+/);
});
