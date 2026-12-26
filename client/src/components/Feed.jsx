import BallToken from './BallToken.jsx';

function Summary({ summary }) {
  return (
    <article className="summary" aria-label={`Innings ${summary.innings} summary`}>
      <h3>End of innings {summary.innings}</h3>
      <p>{summary.summary}</p>
      <ul>{summary.highlights.map((h) => <li key={h}>{h}</li>)}</ul>
    </article>
  );
}

export default function Feed({ balls, summaries }) {
  const latestGame = balls.at(-1)?.game;
  const current = summaries.filter((s) => s.game === latestGame);
  if (!balls.length) return <p className="empty">Waiting for the first ball. The feed fills in as soon as play starts.</p>;
  const newestFirst = [...balls].reverse();

  return (
    <div className="feed">
      {current.map((s) => <Summary key={`${s.game}-${s.innings}`} summary={s} />)}
      <ol className="balls" aria-label="Ball by ball, newest first">
        {newestFirst.map((b) => (
          <li key={b.seq} className={`ball${b.wicket ? ' ball-wicket' : ''}${b.endOfOver ? ' ball-over-end' : ''}`}>
            <BallToken ball={b} />
            <div className="ball-body">
              <p className="ball-text">{b.commentary ?? <span className="muted">Commentary on the way…</span>}</p>
              <p className="ball-meta">
                <span className="ball-label">{b.label}</span> {b.bowler} to {b.striker}
                {b.endOfOver && <span className="ball-over-score">{b.score.battingTeam} {b.score.runs}/{b.score.wickets}</span>}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
