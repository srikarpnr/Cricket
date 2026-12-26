import { useEffect } from 'react';

export default function Scorecard({ scorecard, refresh }) {
  // Opening the tab fetches a fresh card; after that it refreshes at the end of every over.
  useEffect(() => {
    refresh().catch((err) => console.warn('Scorecard refresh failed:', err.message));
  }, [refresh]);

  return (
    <div className="panel-body">
      <p className="muted small">The full scorecard updates at the end of every over. The scoreboard above is live.</p>
      {scorecard.result && <p className="notice">{scorecard.result}</p>}
      {[...scorecard.innings].reverse().map((inn) => (
        <section key={inn.number} className="innings" aria-labelledby={`inn-${inn.number}`}>
          <h3 id={`inn-${inn.number}`} className="subhead">
            {inn.battingTeam} {inn.runs}/{inn.wickets} <span className="muted">({inn.overs} ov)</span>
          </h3>
          <div className="table-wrap">
            <table className="table">
              <caption className="visually-hidden">{inn.battingTeam} batting</caption>
              <thead>
                <tr><th scope="col">Batter</th><th scope="col">R</th><th scope="col">B</th><th scope="col">4s</th><th scope="col">6s</th><th scope="col">SR</th></tr>
              </thead>
              <tbody>
                {inn.batters.map((b) => (
                  <tr key={b.name}>
                    <th scope="row">{b.name}<span className="how-out">{b.out ? b.howOut : 'not out'}</span></th>
                    <td><strong>{b.runs}</strong></td><td>{b.balls}</td><td>{b.fours}</td><td>{b.sixes}</td><td>{b.strikeRate}</td>
                  </tr>
                ))}
                <tr className="row-extras">
                  <th scope="row">Extras <span className="how-out">wd {inn.extras.wide}, nb {inn.extras.noball}, b {inn.extras.bye}, lb {inn.extras.legbye}</span></th>
                  <td colSpan={5}>{inn.extras.total}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="table-wrap">
            <table className="table">
              <caption className="visually-hidden">{inn.bowlingTeam} bowling</caption>
              <thead>
                <tr><th scope="col">Bowler</th><th scope="col">O</th><th scope="col">R</th><th scope="col">W</th><th scope="col">Econ</th></tr>
              </thead>
              <tbody>
                {inn.bowlers.map((b) => (
                  <tr key={b.name}><th scope="row">{b.name}</th><td>{b.overs}</td><td>{b.runs}</td><td><strong>{b.wickets}</strong></td><td>{b.economy}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {inn.fallOfWickets.length > 0 && (
            <p className="muted small">
              Fall of wickets: {inn.fallOfWickets.map((f) => `${f.runs}/${f.wicket} (${f.player}, ${f.overs} ov)`).join(', ')}
            </p>
          )}
        </section>
      ))}
    </div>
  );
}
