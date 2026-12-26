import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import BallToken from './BallToken.jsx';
import { legalBalls } from '../cricket.js';

const BURSTS = { four: 'Four', six: 'Six', wicket: 'Wicket' };

// Broadcast-style flash for the big moments. Screen readers get these from the page's
// announcer instead, so this stays hidden from them.
function EventBurst({ ball }) {
  const firstSeq = useRef(ball?.seq ?? 0);
  const [burst, setBurst] = useState(null);
  useEffect(() => {
    if (!ball || ball.seq <= firstSeq.current) return undefined;
    const kind = ball.wicket ? 'wicket' : ball.runs === 6 ? 'six' : ball.runs === 4 ? 'four' : null;
    if (!kind) return undefined;
    setBurst({ kind, seq: ball.seq });
    const timer = setTimeout(() => setBurst(null), 1500);
    return () => clearTimeout(timer);
    // Keyed on seq: the same ball comes back as a new object when its commentary arrives.
  }, [ball?.seq]);
  return (
    <AnimatePresence>
      {burst && (
        <motion.p
          key={burst.seq}
          className={`burst burst-${burst.kind}`}
          aria-hidden="true"
          initial={{ opacity: 0, x: -60, skewX: -14 }}
          animate={{ opacity: 1, x: 0, skewX: -14 }}
          exit={{ opacity: 0, x: 60, skewX: -14 }}
          transition={{ type: 'spring', stiffness: 340, damping: 24 }}
        >
          {BURSTS[burst.kind]}
        </motion.p>
      )}
    </AnimatePresence>
  );
}

const STATUS_TEXT = { live: 'Live', connecting: 'Connecting', reconnecting: 'Reconnecting', offline: 'Offline' };

function Batter({ batter, onStrike }) {
  if (!batter) return null;
  return (
    <span className="crease-player">
      {batter.name}{onStrike && <span className="on-strike" aria-label="on strike">*</span>}{' '}
      <strong>{batter.runs}</strong> <span className="board-soft">({batter.balls})</span>
    </span>
  );
}

export default function Scoreboard({ snapshot, balls, status }) {
  const latest = balls.at(-1);
  const card = snapshot.scorecard;
  const sameGame = latest && latest.game === card.game;
  const score = sameGame ? latest.score : null;
  const inn = card.innings.at(-1);
  const battingTeam = score?.battingTeam ?? inn.battingTeam;
  const runs = score?.runs ?? inn.runs;
  const wickets = score?.wickets ?? inn.wickets;
  const overs = score?.overs ?? inn.overs;
  const runRate = score?.runRate ?? inn.runRate;
  const target = score?.target ?? inn.target;
  const first = card.innings.length > 1 || (score && score.innings === 2) ? card.innings[0] : null;
  const crease = sameGame && !latest.endOfInnings ? latest.crease : null;
  const thisOver = sameGame
    ? balls.filter((b) => b.game === latest.game && b.innings === latest.innings && b.over === latest.over)
    : [];
  const result = latest?.endOfGame ? latest.result : card.result;
  const ballsLeft = snapshot.match.overs * 6 - legalBalls(overs);
  const need = target ? target - runs : null;
  const flash = latest && (latest.wicket || latest.runs >= 4) ? `flash-${latest.wicket ? 'wicket' : 'boundary'}` : '';

  return (
    <section className="board" aria-label="Scoreboard">
      <EventBurst ball={latest} />
      <div className="board-top">
        <p className="board-match">{snapshot.match.title}</p>
        <p className={`status status-${status}`}><span className="status-dot" aria-hidden="true" />{STATUS_TEXT[status]}</p>
      </div>
      <div className="board-main">
        <h1 className="board-team">{battingTeam}</h1>
        <p className={`board-score ${flash}`} key={latest?.seq}>
          <span className="board-runs">{runs}</span><span className="board-slash">/</span><span className="board-wkts">{wickets}</span>
        </p>
      </div>
      <p className="board-line">
        <span>{overs} of {snapshot.match.overs} overs</span>
        <span>Run rate {Number(runRate).toFixed(2)}</span>
        {first && <span>{first.battingTeam} {first.runs}/{first.wickets}</span>}
      </p>
      {result ? (
        <p className="board-result">{result}. Next game starts shortly.</p>
      ) : need !== null && need > 0 && (
        <p className="board-chase">Need {need} off {ballsLeft} balls</p>
      )}
      {crease && (
        <div className="crease">
          <p className="crease-bat">
            <Batter batter={crease.striker} onStrike />
            <Batter batter={crease.nonStriker} />
          </p>
          <p className="crease-bowl">
            {crease.bowler.name} <span className="board-soft">{crease.bowler.overs} ov, {crease.bowler.runs} runs, {crease.bowler.wickets} wkt</span>
          </p>
        </div>
      )}
      <div className="over-strip">
        <span className="over-strip-label">{latest ? `Over ${latest.over + 1}` : 'Waiting for the first ball'}</span>
        <ol aria-label="Balls this over">
          <AnimatePresence initial={false}>
            {thisOver.map((b) => (
              <motion.li key={b.seq} initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
                <BallToken ball={b} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      </div>
    </section>
  );
}
