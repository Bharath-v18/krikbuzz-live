import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { openDb } from './db.js';
import { createBus } from './bus.js';
import { createStore } from './store.js';
import { createAuth, httpError } from './auth.js';
import { createLlm } from './llm.js';
import { createPush } from './push.js';
import { createMatch, MATCH_ID } from './match.js';
import { createHub } from './hub.js';
import { BUCKETS } from './scoring.js';
import { scorecard } from './stats.js';
import { ask } from './ask.js';
import { isAbusive } from './moderation.js';

export async function createApp(config) {
  const db = await openDb(config);
  const bus = await createBus(config.redisUrl);
  const store = createStore(db);
  const auth = createAuth(db, config.jwtSecret);
  const llm = createLlm(config.llm);
  const push = await createPush(db);
  await auth.seedAdmin(config.adminEmail, config.adminPassword);
  let hub = null;
  const match = await createMatch({ store, bus, llm, push, config, hasViewers: () => hub?.count() > 0 });

  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));
  app.use((_req, res, next) => {
    res.set({ 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY' });
    next();
  });

  const limit = (name, max, windowMs, keyOf) => async (req, _res, next) => {
    try {
      if (!(await bus.allow(`${name}:${keyOf(req)}`, max, windowMs))) throw httpError(429, 'Too many requests, slow down a little');
      next();
    } catch (e) { next(e); }
  };
  const fan = auth.require();
  const knownMatch = (req, _res, next) => next(req.params.id === MATCH_ID ? undefined : httpError(404, 'No such match'));

  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  const authLimit = limit('auth', 60, 60000, (r) => r.ip);
  app.post('/api/auth/signup', authLimit, async (req, res) => res.status(201).json(await auth.signup(req.body || {})));
  app.post('/api/auth/login', authLimit, async (req, res) => res.json(await auth.login(req.body || {})));
  app.get('/api/matches', (_req, res) => res.json({ matches: [match.view()] }));

  const m = express.Router({ mergeParams: true });
  app.use('/api/matches/:id', knownMatch, m);
  m.get('/', (_req, res) => res.json({ match: match.view() }));
  m.get('/balls', async (req, res) => {
    const since = Number(req.query.since ?? 0);
    if (!Number.isInteger(since) || since < 0) throw httpError(400, 'since must be a whole number');
    res.json({ balls: await store.ballsSince(MATCH_ID, since) });
  });
  m.get('/recent', async (_req, res) => res.json({ balls: await store.recentBalls(MATCH_ID, 30) }));
  // One database read and one calculation per ball, however many fans ask.
  let cached = { seq: -1 };
  const currentCard = () => {
    const { seq } = match.view();
    if (cached.seq !== seq) {
      cached = { seq, card: store.gameBalls(MATCH_ID, match.scoredGame()).then(scorecard) };
      cached.card.catch(() => { cached = { seq: -1 }; });
    }
    return cached.card;
  };
  m.get('/scorecard', async (_req, res) => res.json({ innings: await currentCard() }));
  m.get('/summaries', async (_req, res) => res.json({ summaries: await store.summaries(MATCH_ID) }));
  m.get('/leaderboard', async (_req, res) => res.json({ leaderboard: await store.leaderboard(MATCH_ID) }));

  m.get('/predictions', fan, async (req, res) => res.json({ predictions: await store.myPredictions(MATCH_ID, req.user.id) }));
  m.post('/predictions', fan, async (req, res) => {
    const { innings, over, bucket } = req.body || {};
    if (!BUCKETS.includes(bucket) || !Number.isInteger(innings) || !Number.isInteger(over)) {
      throw httpError(400, 'Send innings, over and a bucket of 0-5, 6-10 or 11+');
    }
    const target = match.openOvers().find((t) => t.innings === innings && t.over === over);
    if (!target) throw httpError(409, 'Predictions for that over are locked or not open yet');
    if (!(await store.addPrediction(MATCH_ID, target, req.user.id, bucket))) throw httpError(409, 'You already predicted that over');
    res.status(201).json({ prediction: { ...target, bucket } });
  });

  m.get('/chat', async (_req, res) => res.json({ messages: await store.recentChat(MATCH_ID) }));
  // Every attempt counts towards the limit, including ones moderation rejects.
  m.post('/chat', fan, limit('chat', 5, 10000, (r) => r.user.id), async (req, res) => {
    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text || text.length > 280) throw httpError(400, 'Message must be 1 to 280 characters');
    if (await isAbusive(text, llm)) throw httpError(422, 'Message blocked: keep it respectful');
    const message = await store.addChat(MATCH_ID, req.user, text);
    await bus.publish({ type: 'chat', matchId: MATCH_ID, message });
    res.status(201).json({ message });
  });

  m.post('/ask', fan, limit('ask', 10, 60000, (r) => r.user.id), async (req, res) => {
    const question = typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question || question.length > 200) throw httpError(400, 'Ask a question of up to 200 characters');
    res.json(await ask(question, await currentCard(), llm));
  });

  m.post('/simulate', auth.require('admin'), async (req, res) => {
    const action = req.body?.action || 'ball';
    if (!['ball', 'wicket', 'restart'].includes(action)) throw httpError(400, 'action must be ball, wicket or restart');
    const ball = await match.adminSimulate(action);
    res.status(ball ? 200 : 202).json(ball ? { ball } : { queued: true });
  });

  app.get('/api/push/key', (_req, res) => res.json({ key: push.publicKey }));
  app.post('/api/push/subscribe', fan, async (req, res) => {
    await push.subscribe(req.user.id, req.body?.subscription);
    res.status(201).json({ ok: true });
  });

  app.use('/api', (_req, _res, next) => next(httpError(404, 'Not found')));
  const dist = path.resolve(import.meta.dirname, '../../web/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.use((req, res, next) => (req.method === 'GET' ? res.sendFile(path.join(dist, 'index.html')) : next()));
  }
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status === 500) console.error(err);
    res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
  });

  const server = http.createServer(app);
  hub = createHub(server, { store, bus, matchId: MATCH_ID });

  return {
    server,
    match,
    hub,
    async close() {
      await match.stop();
      hub.close();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await bus.close();
      await db.close();
    },
  };
}
