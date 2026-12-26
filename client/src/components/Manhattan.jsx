import { motion } from 'motion/react';

// Runs per over for the innings in progress (a cricket "Manhattan"): one series, so no legend;
// the over being bowled is gold and a red marker sits on overs that cost a wicket.
export default function Manhattan({ balls, overs }) {
  const latest = balls.at(-1);
  if (!latest) return null;
  const innings = balls.filter((b) => b.game === latest.game && b.innings === latest.innings);
  const perOver = Array.from({ length: overs }, (_, over) => ({ over, runs: 0, wickets: 0, bowled: false }));
  for (const b of innings) {
    const o = perOver[b.over];
    o.runs += b.runs + b.extras;
    o.wickets += b.wicket ? 1 : 0;
    o.bowled = true;
  }
  const scale = Math.max(15, ...perOver.map((o) => o.runs));
  const peak = perOver.reduce((best, o) => (o.runs > best.runs ? o : best), perOver[0]);
  const summary = perOver.filter((o) => o.bowled).map((o) => `over ${o.over + 1}: ${o.runs} runs${o.wickets ? `, ${o.wickets} wicket${o.wickets > 1 ? 's' : ''}` : ''}`).join('; ');

  return (
    <figure className="manhattan">
      <figcaption className="manhattan-title">Runs per over, {latest.score.battingTeam}</figcaption>
      <div className="manhattan-plot" role="img" aria-label={summary ? `Runs per over. ${summary}.` : 'The first over is under way.'}>
        {perOver.map((o) => (
          <div key={o.over} className="manhattan-col" title={o.bowled ? `Over ${o.over + 1}: ${o.runs} runs${o.wickets ? `, ${o.wickets} wicket` : ''}` : `Over ${o.over + 1}: not bowled yet`}>
            <div className="manhattan-track">
              <motion.div
                className={`manhattan-bar${o.over === latest.over && !latest.endOfInnings ? ' manhattan-bar-now' : ''}`}
                initial={false}
                animate={{ height: `${(o.runs / scale) * 100}%` }}
                transition={{ type: 'spring', stiffness: 160, damping: 22 }}
              >
                {o.wickets > 0 && <span className="manhattan-wicket" aria-hidden="true" />}
                {o === peak && o.runs > 0 && <span className="manhattan-peak">{o.runs}</span>}
              </motion.div>
            </div>
            <span className="manhattan-axis">{o.over + 1}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}
