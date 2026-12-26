import { AnimatePresence, motion } from 'motion/react';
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
  // Only the newest balls can still be waiting for a line; older ones missed theirs while offline.
  const pendingFrom = balls.at(-1).seq - 2;

  return (
    <div className="feed">
      {current.map((s) => <Summary key={`${s.game}-${s.innings}`} summary={s} />)}
      <ol className="balls" aria-label="Ball by ball, newest first">
        <AnimatePresence initial={false}>
        {newestFirst.map((b) => (
          <motion.li
            key={b.seq}
            layout="position"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            className={`ball${b.wicket ? ' ball-wicket' : ''}${b.endOfOver ? ' ball-over-end' : ''}`}
          >
            <BallToken ball={b} />
            <div className="ball-body">
              {b.commentary
                ? <p className="ball-text">{b.commentary}</p>
                : b.seq >= pendingFrom && <p className="ball-text muted">Commentary on the way…</p>}
              <p className="ball-meta">
                <span className="ball-label">{b.label}</span> {b.bowler} to {b.striker}
                {b.endOfOver && <span className="ball-over-score">{b.score.battingTeam} {b.score.runs}/{b.score.wickets}</span>}
              </p>
            </div>
          </motion.li>
        ))}
        </AnimatePresence>
      </ol>
    </div>
  );
}
