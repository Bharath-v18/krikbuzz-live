// Pure cricket rules: no I/O. The simulator creates deliveries with nextDelivery();
// every instance folds them into its state with applyDelivery() (also used on restart).
export const OVERS = 20;

export const TEAMS = [
  { name: 'Mumbai Mariners', players: ['Arjun Rane', 'Kabir Sethi', 'Vivaan Kulkarni', 'Rohan Dsouza', 'Ishaan Mehta', 'Dev Pillai', 'Nikhil Sawant', 'Farhan Qureshi', 'Manav Joshi', 'Yash Gokhale', 'Tarun Bhat'] },
  { name: 'Chennai Chargers', players: ['Aditya Raman', 'Karthik Iyer', 'Pranav Menon', 'Sanjay Murali', 'Harish Natarajan', 'Vignesh Kumar', 'Ashwin Varma', 'Imran Basha', 'Deepak Selvam', 'Ravi Shankaran', 'Naveen Prasad'] },
];
const BOWLERS = [6, 7, 8, 9, 10]; // batting-order positions that bowl, four overs each

export function newInnings(game, innings, target = null) {
  return {
    game, innings, target, over: 1, legalInOver: 0, deliveriesInOver: 0, runsInOver: 0,
    runs: 0, wickets: 0, balls: 0, striker: 0, nonStriker: 1, nextBatter: 2, complete: false,
  };
}

export const battingTeam = (innings) => TEAMS[innings - 1];
export const bowlingTeam = (innings) => TEAMS[2 - innings];
export const oversText = (balls) => `${Math.floor(balls / 6)}.${balls % 6}`;
export const runRate = (runs, balls) => (balls ? Math.round((runs * 600) / balls) / 100 : 0);

// The state the next delivery belongs to: rolls over to the next innings or game.
export function upcoming(state) {
  if (!state) return newInnings(1, 1);
  if (!state.complete) return state;
  return state.innings === 1
    ? newInnings(state.game, 2, state.runs + 1)
    : newInnings(state.game + 1, 1);
}

function outcome(rng, force) {
  if (force === 'wicket') return { wicket: true };
  const r = rng();
  if (r < 0.030) return { extraType: 'wide', extras: 1 };
  if (r < 0.040) return { extraType: 'noball', extras: 1, batRuns: rng() < 0.3 ? 4 : 1 };
  if (r < 0.055) return { extraType: 'legbye', extras: 1 };
  if (r < 0.060) return { extraType: 'bye', extras: rng() < 0.8 ? 1 : 4 };
  if (r < 0.110) return { wicket: true };
  const s = rng();
  return { batRuns: s < 0.34 ? 0 : s < 0.70 ? 1 : s < 0.79 ? 2 : s < 0.80 ? 3 : s < 0.93 ? 4 : 6 };
}

export function nextDelivery(state, seq, rng = Math.random, force) {
  const s = upcoming(state);
  const bat = battingTeam(s.innings).players;
  const field = bowlingTeam(s.innings).players;
  const o = outcome(rng, force);
  const bowler = field[BOWLERS[(s.over - 1) % BOWLERS.length]];
  let wicket = null;
  if (o.wicket) {
    const k = rng();
    const kind = k < 0.55 ? 'caught' : k < 0.80 ? 'bowled' : k < 0.92 ? 'lbw' : 'run out';
    const fielder = kind === 'caught' || kind === 'run out' ? field[Math.floor(rng() * 6)] : null;
    wicket = { player: bat[s.striker], kind, fielder };
  }
  const batRuns = o.batRuns || 0;
  const extras = o.extras || 0;
  return {
    type: 'ball', seq, game: s.game, innings: s.innings, over: s.over,
    ball: s.legalInOver + 1, battingTeam: battingTeam(s.innings).name,
    batter: bat[s.striker], nonStriker: bat[s.nonStriker], bowler,
    batRuns, extras, extraType: o.extraType || null, runs: batRuns + extras,
    legal: o.extraType !== 'wide' && o.extraType !== 'noball', wicket,
  };
}

// Returns { state, ball, overEnded, inningsEnded }. `ball` gains the score after it.
export function applyDelivery(state, delivery) {
  let s = upcoming(state);
  if (s.game !== delivery.game || s.innings !== delivery.innings) {
    // Only when older history was pruned or a match was restarted by the admin.
    s = newInnings(delivery.game, delivery.innings, delivery.score?.target ?? null);
  }
  s = { ...s };
  if (s.deliveriesInOver === 0) s.runsInOver = 0;
  s.deliveriesInOver += 1;
  s.runs += delivery.runs;
  s.runsInOver += delivery.runs;
  if (delivery.legal) { s.balls += 1; s.legalInOver += 1; }

  // Batters cross on an odd number of runs actually run (a wide/no-ball penalty is not run).
  const run = delivery.extraType === 'bye' || delivery.extraType === 'legbye' ? delivery.extras : delivery.batRuns;
  if (run % 2 === 1) [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  if (delivery.wicket) {
    s.wickets += 1;
    s.striker = s.nextBatter;
    s.nextBatter += 1;
  }

  const chased = s.target !== null && s.runs >= s.target;
  const allOut = s.wickets >= 10;
  let overEnded = s.legalInOver === 6;
  const inningsEnded = chased || allOut || (overEnded && s.over === OVERS);
  overEnded = overEnded || inningsEnded;
  const completedOver = { over: s.over, runs: s.runsInOver };
  if (overEnded && !inningsEnded) {
    s.over += 1; s.legalInOver = 0; s.deliveriesInOver = 0;
    [s.striker, s.nonStriker] = [s.nonStriker, s.striker];
  }
  s.complete = inningsEnded;

  const ball = {
    ...delivery,
    score: { runs: s.runs, wickets: s.wickets, overs: oversText(s.balls), balls: s.balls, runRate: runRate(s.runs, s.balls), target: s.target },
  };
  return { state: s, ball, overEnded, inningsEnded, completedOver };
}

// Overs a fan may still predict: ones that have not had a delivery yet, at most one ahead.
export function openOvers(state) {
  const s = upcoming(state);
  const list = [];
  if (s.deliveriesInOver === 0) list.push({ game: s.game, innings: s.innings, over: s.over });
  if (s.over < OVERS) list.push({ game: s.game, innings: s.innings, over: s.over + 1 });
  else if (s.innings === 1) list.push({ game: s.game, innings: 2, over: 1 });
  else list.push({ game: s.game + 1, innings: 1, over: 1 });
  return list;
}
