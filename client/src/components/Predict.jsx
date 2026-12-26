import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';
import { BUCKETS, nextOverAfter, overName } from '../cricket.js';

function statusText(p) {
  if (p.status === 'pending') return 'Waiting for the over';
  if (p.status === 'void') return 'Void, the over was not bowled in time';
  return `${p.points ? `+${p.points}` : '0'} points, the over went for ${p.actualRuns}`;
}

export default function Predict({ matchId, balls, overs, scoredOver }) {
  const { user } = useAuth();
  const [mine, setMine] = useState([]);
  const [bucket, setBucket] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!user) return;
    api(`/matches/${matchId}/predictions/me`).then((d) => setMine(d.predictions)).catch((err) => setNotice({ error: true, text: err.message }));
  }, [matchId, user, scoredOver]);

  if (!user) {
    return (
      <div className="panel-body">
        <p className="empty">Predict how many runs the next over goes for and climb the leaderboard. <Link to="/login" state={{ from: `/match/${matchId}` }}>Sign in to play</Link>.</p>
      </div>
    );
  }

  const next = nextOverAfter(balls.at(-1));
  const taken = (o) => mine.some((p) => p.game === next.game && p.innings === o.innings && p.over === o.over);
  const candidates = [next, { ...next, over: next.over + 1 }].filter((o) => o.over < overs);
  const target = candidates.find((o) => !taken(o));

  async function submit(e) {
    e.preventDefault();
    if (!target || !bucket) return;
    setBusy(true);
    setNotice(null);
    try {
      const { prediction } = await api(`/matches/${matchId}/predictions`, { method: 'POST', body: { innings: target.innings, over: target.over, bucket } });
      setMine((prev) => [prediction, ...prev]);
      setNotice({ text: `Locked in ${bucket} for ${overName(target.over)} of innings ${target.innings}.` });
      setBucket(null);
    } catch (err) {
      const text = err.body?.code === 'OVER_LOCKED' ? `${overName(target.over)} has already started. Pick for the next one.` : err.message;
      setNotice({ error: true, text });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-body">
      {target ? (
        <form className="predict" onSubmit={submit}>
          <fieldset>
            <legend>How many runs will <strong>{overName(target.over)}</strong> of innings {target.innings} go for?</legend>
            <div className="buckets">
              {BUCKETS.map((b) => (
                <label key={b} className={`bucket${bucket === b ? ' bucket-on' : ''}`}>
                  <input type="radio" name="bucket" value={b} checked={bucket === b} onChange={() => setBucket(b)} />
                  <span>{b}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit" className="button button-primary" disabled={!bucket || busy}>{busy ? 'Locking in…' : 'Lock in prediction'}</button>
          <p className="muted small">10 points for the right range, 3 if you are one range away. Predictions lock when the over's first ball is bowled.</p>
        </form>
      ) : (
        <p className="empty">You have predicted the next overs. New overs open as play goes on.</p>
      )}
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`notice${notice.error ? ' notice-error' : ''}`}>{notice.text}</p>}
      <h3 className="subhead">Your predictions</h3>
      {mine.length ? (
        <ul className="predictions">
          {mine.slice(0, 8).map((p) => (
            <li key={p.id} className={`prediction prediction-${p.status}`}>
              <span>Innings {p.innings}, {overName(p.over)}: <strong>{p.bucket}</strong></span>
              <span className="muted">{statusText(p)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">No predictions yet.</p>
      )}
    </div>
  );
}
