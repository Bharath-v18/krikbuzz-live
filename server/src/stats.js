// Everything the app says about a match is computed here, from stored balls only.
import { oversText, runRate, TEAMS, OVERS } from './engine.js';

export function scorecard(balls) {
  const innings = new Map();
  for (const b of balls) {
    if (!innings.has(b.innings)) {
      innings.set(b.innings, { innings: b.innings, team: b.battingTeam, runs: 0, wickets: 0, balls: 0, extras: 0, batting: new Map(), bowling: new Map(), fallOfWickets: [], overs: new Map(), partnership: { runs: 0, balls: 0 } });
    }
    const i = innings.get(b.innings);
    const batter = (name) => {
      if (!i.batting.has(name)) i.batting.set(name, { name, runs: 0, balls: 0, fours: 0, sixes: 0, out: null });
      return i.batting.get(name);
    };
    const bat = batter(b.batter);
    batter(b.nonStriker);
    if (!i.bowling.has(b.bowler)) i.bowling.set(b.bowler, { name: b.bowler, balls: 0, runs: 0, wickets: 0 });
    const bowl = i.bowling.get(b.bowler);

    i.runs = b.score.runs; i.wickets = b.score.wickets; i.balls = b.score.balls; i.target = b.score.target;
    i.extras += b.extras;
    bat.runs += b.batRuns;
    if (b.extraType !== 'wide') bat.balls += 1;
    if (b.batRuns === 4) bat.fours += 1;
    if (b.batRuns === 6) bat.sixes += 1;
    if (b.legal) bowl.balls += 1;
    if (b.extraType !== 'bye' && b.extraType !== 'legbye') bowl.runs += b.runs;
    i.partnership.runs += b.runs;
    if (b.extraType !== 'wide') i.partnership.balls += 1;
    i.overs.set(b.over, (i.overs.get(b.over) || 0) + b.runs);
    if (b.wicket) {
      batter(b.wicket.player).out = dismissal(b);
      if (b.wicket.kind !== 'run out') bowl.wickets += 1;
      i.fallOfWickets.push({ player: b.wicket.player, score: `${b.score.runs}/${b.score.wickets}`, over: b.score.overs });
      i.partnership = { runs: 0, balls: 0 };
    }
  }
  return [...innings.values()].map((i) => ({
    ...i,
    oversText: oversText(i.balls),
    runRate: runRate(i.runs, i.balls),
    batting: [...i.batting.values()],
    bowling: [...i.bowling.values()].map((b) => ({ ...b, overs: oversText(b.balls) })),
    overs: [...i.overs].map(([over, runs]) => ({ over, runs })),
  }));
}

function dismissal(b) {
  const { kind, fielder } = b.wicket;
  if (kind === 'caught') return `c ${fielder} b ${b.bowler}`;
  if (kind === 'run out') return `run out (${fielder})`;
  return `${kind === 'lbw' ? 'lbw b' : 'b'} ${b.bowler}`;
}

export const ballsRemaining = (inn) => OVERS * 6 - inn.balls;
export const allPlayers = () => TEAMS.flatMap((t) => t.players.map((name) => ({ name, team: t.name })));
