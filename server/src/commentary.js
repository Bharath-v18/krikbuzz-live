// One line per ball, in two steps so that it can never delay the feed:
//   1. a template line is saved and sent at once;
//   2. balls are collected and rewritten by the LLM in one call (saves free-tier quota).
import { numbersAreGrounded } from './llm.js';

export function templateLine(b) {
  const who = `${b.bowler} to ${b.batter}`;
  if (b.wicket) return `${who}, OUT! ${b.wicket.player} is ${b.wicket.kind}. ${b.score.runs}/${b.score.wickets}.`;
  if (b.extraType === 'wide') return `${who}, wide. One extra to ${b.battingTeam}.`;
  if (b.extraType === 'noball') return `${who}, no ball! ${b.runs} added to the total.`;
  if (b.extraType) return `${who}, ${b.extraType === 'bye' ? 'byes' : 'leg byes'}, ${b.extras} taken.`;
  if (b.batRuns === 6) return `${who}, SIX! That has gone all the way.`;
  if (b.batRuns === 4) return `${who}, FOUR! Races to the rope.`;
  if (b.batRuns === 0) return `${who}, no run.`;
  return `${who}, ${b.batRuns} run${b.batRuns > 1 ? 's' : ''}.`;
}

// Reject lines that invent numbers, or claim a wicket or boundary that did not happen.
export function isFaithful(line, b) {
  if (typeof line !== 'string' || !line || line.length > 200 || line.includes('\n')) return false;
  const { matchId, type, ts, seq, commentary, ...facts } = b; // ids and clocks are not cricket facts
  if (!numbersAreGrounded(line, facts)) return false;
  if (!b.wicket && /\b(out|wicket|dismissed|caught|lbw|stumped)\b/i.test(line)) return false;
  if (b.batRuns !== 6 && /\b(six|sixer|maximum)\b/i.test(line)) return false;
  if (b.batRuns !== 4 && !(b.extraType === 'bye' && b.extras === 4) && /\b(four|boundary)\b/i.test(line)) return false;
  return true;
}

const SYSTEM = 'You are a cricket commentator. For EACH ball in the JSON array write one lively sentence of at most 20 words. Use only facts from that ball. Do not invent numbers, shot types, field positions, history or statistics. Reply with only a JSON object that maps each seq to its sentence.';
const MAX_BATCH = 8;

export function createCommentator({ llm, perMinute, perDay, hasViewers, onLine }) {
  let batch = [];
  let timer = null;
  let day = '';
  let used = 0;

  async function flush() {
    timer = null;
    const balls = batch.splice(0, MAX_BATCH);
    batch = [];
    const today = new Date().toISOString().slice(0, 10);
    if (day !== today) { day = today; used = 0; }
    if (!balls.length || !llm.available || used >= perDay) return;
    used += 1;
    const reply = await llm.complete(SYSTEM, JSON.stringify(balls.map(({ ts, matchId, type, ...b }) => b)), { timeoutMs: 8000, temperature: 0.7 });
    let lines;
    try { lines = JSON.parse(reply.match(/\{[\s\S]*\}/)[0]); } catch { return; }
    for (const ball of balls) {
      const line = lines[ball.seq];
      if (isFaithful(line, ball)) await onLine(ball, line, 'ai');
    }
  }

  return async function comment(ball) {
    await onLine(ball, templateLine(ball), 'template');
    // Quota is only spent while somebody is watching.
    if (!llm.available || !hasViewers()) return;
    batch.push(ball);
    timer ||= setTimeout(() => flush().catch((e) => console.error('commentary:', e.message)), 60000 / perMinute);
    timer.unref?.();
  };
}
