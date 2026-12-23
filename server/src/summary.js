import { numbersAreGrounded } from './llm.js';

export async function inningsSummary(inn, llm) {
  const best = [...inn.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const bowler = [...inn.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const over = [...inn.overs].sort((a, b) => b.runs - a.runs)[0];
  const highlights = [
    `${best.name} top-scored with ${best.runs} from ${best.balls} balls.`,
    `${bowler.name} returned ${bowler.wickets}/${bowler.runs} from ${bowler.overs} overs.`,
    `The biggest over was over ${over.over}, worth ${over.runs} runs.`,
  ];
  const facts = { team: inn.team, runs: inn.runs, wickets: inn.wickets, overs: inn.oversText, highlights };
  const fallback = `${inn.team} finished on ${inn.runs}/${inn.wickets} from ${inn.oversText} overs.`;
  const text = await llm.complete(
    'Summarise this cricket innings in at most two sentences. Use only the facts and numbers in the JSON; do not calculate new ones.',
    JSON.stringify(facts), { timeoutMs: 8000 });
  const ok = text && text.length <= 400 && numbersAreGrounded(text, facts);
  return { team: inn.team, text: ok ? text : fallback, source: ok ? 'ai' : 'template', highlights };
}
