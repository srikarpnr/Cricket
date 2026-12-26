import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useLive } from '../useLive.js';
import { BUCKETS } from '../cricket.js';
import BallToken from '../components/BallToken.jsx';
import Manhattan from '../components/Manhattan.jsx';

// three.js is only needed here, so it loads as its own chunk and never slows the match centre.
const Hero3D = lazy(() => import('../components/Hero3D.jsx'));

function topScorer(scorecard) {
  const batters = scorecard?.innings.flatMap((i) => i.batters) ?? [];
  return [...batters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0] ?? null;
}

function LiveChip({ latest, status }) {
  if (!latest) return <p className="live-chip"><span className="live-dot" aria-hidden="true" />Live match loading</p>;
  const { battingTeam, runs, wickets, overs } = latest.score;
  return (
    <p className="live-chip">
      <span className={`live-dot${status === 'live' ? ' live-dot-on' : ''}`} aria-hidden="true" />
      <span className="live-chip-label">{status === 'live' ? 'Live now' : 'Reconnecting'}</span>
      <span>{battingTeam} <strong>{runs}/{wickets}</strong></span>
      <span className="muted">{overs} overs</span>
    </p>
  );
}

function Ticker({ balls }) {
  const recent = balls.slice(-18);
  if (recent.length < 4) return null;
  const items = (hidden) => recent.map((b) => (
    <li key={`${hidden ? 'b' : 'a'}-${b.seq}`} aria-hidden={hidden || undefined}>
      <BallToken ball={b} size="sm" />
      <span>{b.label}</span>
    </li>
  ));
  return (
    <section className="ticker" aria-label="Recent balls in the live match">
      <ul className="ticker-track">
        {items(false)}
        {items(true)}
      </ul>
    </section>
  );
}

function BucketDemo() {
  const reduce = useReducedMotion();
  const [active, setActive] = useState(1);
  useEffect(() => {
    if (reduce) return undefined;
    const timer = setInterval(() => setActive((a) => (a + 1) % BUCKETS.length), 1600);
    return () => clearInterval(timer);
  }, [reduce]);
  return (
    <div className="bucket-demo" aria-hidden="true">
      {BUCKETS.map((b, i) => (
        <span key={b} className={`bucket-pill${i === active ? ' bucket-pill-on' : ''}`}>
          {i === active && <motion.span layoutId="bucket-glow" className="bucket-pill-glow" transition={{ type: 'spring', stiffness: 380, damping: 30 }} />}
          <span className="bucket-pill-text">{b}</span>
        </span>
      ))}
    </div>
  );
}

function TypedAnswer({ text }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? text.length : 0);
  useEffect(() => {
    if (reduce) {
      setShown(text.length);
      return undefined;
    }
    setShown(0);
    const timer = setInterval(() => setShown((n) => (n >= text.length ? n : n + 1)), 28);
    return () => clearInterval(timer);
  }, [text, reduce]);
  return <p className="ask-demo-a">{text.slice(0, shown)}<span className="caret" aria-hidden="true" /></p>;
}

export default function Landing() {
  const live = useLive('demo');
  const latest = live.balls.at(-1);
  const thisOver = latest ? live.balls.filter((b) => b.game === latest.game && b.innings === latest.innings && b.over === latest.over) : [];
  const lines = live.balls.filter((b) => b.commentary).slice(-1);
  const top = topScorer(live.snapshot?.scorecard);
  const answer = top ? `${top.name} is the top scorer with ${top.runs} off ${top.balls} balls.` : 'The scorecard is loading.';

  return (
    <div className="landing">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-backdrop" aria-hidden="true" />
        <Suspense fallback={null}>
          <Hero3D />
        </Suspense>
        <div className="hero-copy">
          <LiveChip latest={latest} status={live.status} />
          <motion.h1
            id="hero-title"
            className="hero-title"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          >
            Every ball, the second it is bowled.
          </motion.h1>
          <p className="hero-sub">
            A match centre built for your phone: the score in under a second, a call on every over,
            a fan chat that stays clean, and answers that come only from the scorecard.
          </p>
          <div className="hero-ctas">
            <Link to="/match/demo" className="button button-primary button-lg">Watch the live match</Link>
            <Link to="/login" state={{ mode: 'signup', from: '/match/demo' }} className="button button-lg">Create an account</Link>
          </div>
        </div>
      </section>

      <Ticker balls={live.balls} />

      <section className="features" aria-labelledby="features-title">
        <h2 id="features-title" className="section-title">What you get on match day</h2>
        <div className="bento">
          <article className="tile tile-live">
            <div className="tile-beam" aria-hidden="true" />
            <h3>The scoreboard, live</h3>
            <p className="tile-text">Every ball reaches every fan within a second. Lose signal and you catch up ball by ball when it comes back.</p>
            {latest && (
              <div className="mini-board">
                <p className="mini-team">{latest.score.battingTeam}</p>
                <p className="mini-score">{latest.score.runs}<span>/</span>{latest.score.wickets}</p>
                <p className="muted small">{latest.score.overs} overs, run rate {Number(latest.score.runRate).toFixed(2)}</p>
                <ol className="mini-over" aria-label="Balls this over">
                  <AnimatePresence initial={false}>
                    {thisOver.map((b) => (
                      <motion.li key={b.seq} initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 420, damping: 22 }}>
                        <BallToken ball={b} />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ol>
              </div>
            )}
            <Manhattan balls={live.balls} overs={live.snapshot?.match.overs ?? 10} />
          </article>

          <article className="tile tile-predict">
            <h3>Call the next over</h3>
            <p className="tile-text">Pick 0-5, 6-10 or 11+ runs before the over starts. The right range scores 10 points, the next one scores 3.</p>
            <BucketDemo />
          </article>

          <article className="tile tile-ask">
            <h3>Ask the match</h3>
            <p className="tile-text">Answers come from the stored scorecard. If the data cannot answer, it says so.</p>
            <div className="ask-demo">
              <p className="ask-demo-q">Who is the top scorer?</p>
              <TypedAnswer text={answer} />
            </div>
          </article>

          <article className="tile tile-commentary">
            <h3>A line of commentary on every ball</h3>
            <div className="commentary-demo" aria-live="off">
              <AnimatePresence mode="popLayout" initial={false}>
                {lines.map((b) => (
                  <motion.figure key={b.seq} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.35 }}>
                    <blockquote>{b.commentary}</blockquote>
                    <figcaption className="muted small">Ball {b.label}, {b.bowler} to {b.striker}</figcaption>
                  </motion.figure>
                ))}
              </AnimatePresence>
            </div>
          </article>

          <article className="tile tile-chat">
            <h3>A chat that stays about cricket</h3>
            <p className="tile-text">Five messages every ten seconds, and AI moderation on every one.</p>
            <ul className="chat-demo" aria-hidden="true">
              <li className="chat-bubble">What a catch at long-on!</li>
              <li className="chat-bubble chat-bubble-blocked">Message blocked: abusive language</li>
            </ul>
          </article>
        </div>
      </section>

      <section className="cta-band" aria-labelledby="cta-title">
        <h2 id="cta-title" className="section-title">The demo match never stops.</h2>
        <p className="muted">A new ball every two and a half seconds, and a new game the moment this one ends.</p>
        <Link to="/match/demo" className="button button-primary button-lg">Watch the live match</Link>
      </section>

      <footer className="footer">
        <p className="muted small">Krikbuzz Live. Teams and players are fictional and every score is simulated.</p>
      </footer>
    </div>
  );
}
