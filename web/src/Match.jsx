import { useEffect, useRef } from 'react';
import { BASE, useLoad } from './api.js';

const TEAMS = ['Mumbai Mariners', 'Chennai Chargers'];

export function Scoreboard({ match, last }) {
  if (!match && !last) return <div className="score skeleton" aria-busy="true">Loading match…</div>;
  const score = last?.score ?? match.score;
  const team = last?.battingTeam ?? match.battingTeam;
  const other = TEAMS.find((t) => t !== team);
  const need = score.target ? score.target - score.runs : null;
  const announce = last?.wicket ? `Wicket. ${team} ${score.runs} for ${score.wickets}` : last && last.batRuns >= 4 ? `${last.batRuns === 6 ? 'Six' : 'Four'}. ${team} ${score.runs} for ${score.wickets}` : '';
  return (
    <section className="score" aria-label="Scoreboard">
      <p className="teams">{team} <span>vs {other}</span></p>
      <p className="runs">{score.runs}/{score.wickets} <small>({score.overs} ov)</small></p>
      <p className="meta">
        CRR {score.runRate.toFixed(2)}
        {need !== null && (need > 0 ? ` · Target ${score.target}, need ${need}` : ' · Target reached')}
      </p>
      {/* Screen readers hear only wickets and boundaries, not every ball. */}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </section>
  );
}

const label = (b) => (b.wicket ? 'W' : b.extraType === 'wide' ? 'Wd' : b.extraType === 'noball' ? 'Nb' : String(b.runs));
const kind = (b) => (b.wicket ? 'w' : b.batRuns === 6 ? 'six' : b.batRuns === 4 ? 'four' : '');

export function Feed({ balls, status }) {
  if (!balls.length) return <p className="notice">{status === 'live' ? 'Waiting for the first ball…' : 'Loading the feed…'}</p>;
  return (
    <ol className="feed" aria-label="Ball by ball, newest first">
      {[...balls].reverse().map((b) => (
        <li key={b.seq}>
          <span className={`chip ${kind(b)}`} aria-label={b.wicket ? 'wicket' : `${b.runs} runs`}>{label(b)}</span>
          <div>
            <p className="when">Innings {b.innings} · {b.over - 1}.{b.ball} · {b.score.runs}/{b.score.wickets}</p>
            <p>{b.commentary || `${b.bowler} to ${b.batter}`}{b.ai && <span className="tag">AI</span>}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Scorecard({ seq }) {
  const card = useLoad(`${BASE}/scorecard`);
  const summaries = useLoad(`${BASE}/summaries`);
  const lastFetch = useRef(Date.now());
  useEffect(() => {
    if (Date.now() - lastFetch.current < 5000) return; // refresh at most every 5 s
    lastFetch.current = Date.now();
    card.reload();
    summaries.reload();
  }, [seq]);

  if (card.loading) return <p className="notice">Loading scorecard…</p>;
  if (!card.data) return <p className="notice error" role="alert">{card.error} <button onClick={card.reload}>Retry</button></p>;
  if (!card.data.innings.length) return <p className="notice">No balls bowled yet.</p>;
  return (
    <>
      {card.error && <p className="notice">Offline: showing the last saved scorecard.</p>}
      {[...card.data.innings].reverse().map((i) => (
        <section key={i.innings} className="card">
          <h2>{i.team} <span>{i.runs}/{i.wickets} ({i.oversText})</span></h2>
          <table>
            <caption className="sr-only">Batting</caption>
            <thead><tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th></tr></thead>
            <tbody>{i.batting.map((p) => (
              <tr key={p.name}><th scope="row">{p.name}<small>{p.out || 'not out'}</small></th><td>{p.runs}</td><td>{p.balls}</td><td>{p.fours}</td><td>{p.sixes}</td></tr>
            ))}</tbody>
          </table>
          <p className="meta">Extras {i.extras}</p>
          <table>
            <caption className="sr-only">Bowling</caption>
            <thead><tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th></tr></thead>
            <tbody>{i.bowling.map((p) => (
              <tr key={p.name}><th scope="row">{p.name}</th><td>{p.overs}</td><td>{p.runs}</td><td>{p.wickets}</td></tr>
            ))}</tbody>
          </table>
        </section>
      ))}
      {summaries.data?.summaries.map((s) => (
        <section key={`${s.game}-${s.innings}`} className="card">
          <h2>Innings summary <span>Match {s.game}, innings {s.innings}</span></h2>
          <p>{s.text}</p>
          <ul>{s.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
        </section>
      ))}
    </>
  );
}
