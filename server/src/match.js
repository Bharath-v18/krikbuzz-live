// The live demo match: holds its state, runs the simulator (on one instance only)
// and does everything that follows a ball.
import { TEAMS, applyDelivery, nextDelivery, newInnings, openOvers, upcoming, battingTeam, oversText, runRate } from './engine.js';
import { BUCKETS, pointsFor } from './scoring.js';
import { scorecard } from './stats.js';
import { createCommentator } from './commentary.js';
import { inningsSummary } from './summary.js';

export const MATCH_ID = 'demo';

export async function createMatch({ store, bus, llm, push, config, hasViewers = () => true }) {
  let state = null;
  let seq = 0;
  let timer = null;
  let leading = false;
  let stopped = false;
  let queue = Promise.resolve(); // bowls one ball at a time, even if the admin asks mid-tick

  async function restore() {
    const last = await store.lastBall(MATCH_ID);
    state = null;
    seq = last?.seq || 0;
    if (!last) return;
    for (const b of await store.gameBalls(MATCH_ID, last.game)) state = applyDelivery(state, b).state;
  }

  const emit = (event) => bus.publish({ matchId: MATCH_ID, ...event });

  const comment = createCommentator({
    llm,
    perMinute: config.llm.commentaryPerMinute,
    perDay: config.llm.commentaryPerDay,
    hasViewers: () => bus.distributed || hasViewers(),
    async onLine(ball, text, source) {
      await store.setCommentary(MATCH_ID, ball.seq, text);
      await emit({ type: 'commentary', seq: ball.seq, text, source });
    },
  });

  async function scoreOver(target, runs) {
    await store.scoreOver(MATCH_ID, target, Object.fromEntries(BUCKETS.map((b) => [b, pointsFor(b, runs)])));
    await emit({ type: 'leaderboard', leaderboard: await store.leaderboard(MATCH_ID), over: { ...target, runs } });
  }

  async function summarise(game, innings) {
    const inn = scorecard(await store.gameBalls(MATCH_ID, game)).find((i) => i.innings === innings);
    const summary = await inningsSummary(inn, llm);
    await store.saveSummary(MATCH_ID, game, innings, summary);
    await emit({ type: 'summary', game, innings, ...summary });
  }

  const background = (promise) => promise.catch((e) => console.error('after ball:', e.message));

  async function bowlNow(force) {
    const delivery = nextDelivery(state, seq + 1, Math.random, force);
    const result = applyDelivery(state, delivery);
    const ball = { ...result.ball, matchId: MATCH_ID, ts: Date.now() };
    state = result.state; // updated before any await, so the over is locked from this moment
    seq = ball.seq;
    try {
      await store.insertBall(MATCH_ID, ball);
    } catch (e) {
      await restore(); // stay consistent with what is actually stored
      throw e;
    }
    await emit(ball); // fan-out first; everything below happens after fans have the ball

    background(comment(ball));
    if (ball.wicket && push) background(push.wicket(ball));
    const target = { game: ball.game, innings: ball.innings, over: ball.over };
    if (result.overEnded) await scoreOver(target, result.completedOver.runs);
    if (result.inningsEnded) {
      await store.voidInnings(MATCH_ID, ball.game, ball.innings);
      background(summarise(ball.game, ball.innings));
      if (ball.innings === 2) background(store.prune(MATCH_ID, ball.game - config.retainGames + 1));
    }
    return ball;
  }

  const bowl = (force) => {
    const next = queue.then(() => bowlNow(force));
    queue = next.catch(() => {});
    return next;
  };

  async function restart() {
    const next = queue.then(async () => {
      const s = upcoming(state);
      await store.voidInnings(MATCH_ID, s.game, 1);
      await store.voidInnings(MATCH_ID, s.game, 2);
      state = newInnings(s.game + 1, 1);
    });
    queue = next.catch(() => {});
    await next;
    return bowl();
  }

  const simulate = (action) => (action === 'restart' ? restart() : bowl(action === 'wicket' ? 'wicket' : undefined));

  async function tick() {
    const started = Date.now();
    try {
      const leader = await bus.isLeader(config.ballIntervalMs * 3);
      if (leader && !leading) await restore(); // took over: continue from the database
      leading = leader;
      if (leader) await bowl();
    } catch (e) {
      console.error('simulator:', e.message);
    }
    if (!stopped) timer = setTimeout(tick, Math.max(0, config.ballIntervalMs - (Date.now() - started)));
  }

  await restore();
  // Followers keep their state current from the leader's events (used to lock predictions).
  bus.subscribe((event) => {
    if (event.matchId !== MATCH_ID) return;
    if (event.type === 'ball' && event.seq > seq) {
      state = applyDelivery(state, event).state;
      seq = event.seq;
    }
    if (event.type === 'control' && leading) background(simulate(event.action));
  });

  function view() {
    const s = state || upcoming(null);
    return {
      id: MATCH_ID,
      title: `${TEAMS[0].name} vs ${TEAMS[1].name}`,
      teams: TEAMS.map((t) => t.name),
      status: 'live',
      seq,
      game: s.game,
      innings: s.innings,
      battingTeam: battingTeam(s.innings).name,
      score: { runs: s.runs, wickets: s.wickets, overs: oversText(s.balls), runRate: runRate(s.runs, s.balls), target: s.target },
      openOver: openOvers(state).at(-1),
    };
  }

  return {
    view,
    openOvers: () => openOvers(state),
    currentGame: () => upcoming(state).game,
    scoredGame: () => state?.game ?? 1,
    async adminSimulate(action) {
      if (!bus.distributed || leading || !config.simulator) return simulate(action);
      await emit({ type: 'control', action });
      return null;
    },
    bowl,
    start() { if (config.simulator) tick(); },
    async stop() { stopped = true; clearTimeout(timer); await queue; },
  };
}
