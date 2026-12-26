import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.js';

export default function Home() {
  const [matches, setMatches] = useState(null);
  const [error, setError] = useState(null);

  const load = () => {
    setError(null);
    api('/matches').then((data) => setMatches(data.matches)).catch(setError);
  };
  useEffect(load, []);

  if (error) {
    return (
      <section className="page">
        <p role="alert" className="notice notice-error">Could not load matches. {error.message}</p>
        <button type="button" className="button" onClick={load}>Try again</button>
      </section>
    );
  }
  if (!matches) return <section className="page"><p className="muted" aria-busy="true">Loading matches…</p></section>;
  if (!matches.length) return <section className="page"><p className="muted">No matches are on right now.</p></section>;

  return (
    <section className="page">
      <h1 className="page-title">Matches</h1>
      <ul className="match-list">
        {matches.map((m) => (
          <li key={m.id}>
            <Link to={`/match/${m.id}`} className="match-row">
              <span className="match-status"><span className="live-dot" aria-hidden="true" />Live</span>
              <span className="match-title">{m.title}</span>
              <span className="match-meta">{m.venue}</span>
              {m.score && (
                <span className="match-score">
                  {m.score.battingTeam} {m.score.runs}/{m.score.wickets} <span className="muted">({m.score.overs} ov)</span>
                </span>
              )}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
