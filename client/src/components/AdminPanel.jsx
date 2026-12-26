import { useState } from 'react';
import { api } from '../api.js';

const OUTCOMES = [
  ['', 'Random'], ['0', 'Dot'], ['1', '1 run'], ['2', '2 runs'], ['3', '3 runs'], ['4', 'Four'], ['6', 'Six'],
  ['W', 'Wicket'], ['wd', 'Wide'], ['nb', 'No-ball'], ['lb', 'Leg-bye'], ['b', 'Bye'],
];

export default function AdminPanel({ matchId }) {
  const [outcome, setOutcome] = useState('');
  const [notice, setNotice] = useState(null);

  async function run(body, done) {
    setNotice(null);
    try {
      await api(`/matches/${matchId}/simulate`, { method: 'POST', body });
      setNotice({ text: done });
    } catch (err) {
      setNotice({ error: true, text: err.message });
    }
  }

  return (
    <div className="panel-body">
      <p className="muted">Admin controls for the demo match. The simulator keeps bowling on its own; these add to it.</p>
      <form className="admin-row" onSubmit={(e) => { e.preventDefault(); run({ action: 'ball', outcome: outcome || null }, 'Ball sent.'); }}>
        <label className="field">
          <span>Next ball</span>
          <select value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            {OUTCOMES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button type="submit" className="button button-primary">Bowl it now</button>
      </form>
      <button
        type="button"
        className="button"
        onClick={() => { if (window.confirm('End this game and start a new one?')) run({ action: 'restart' }, 'A new game starts with the next ball.'); }}
      >
        Start a new game
      </button>
      {notice && <p role={notice.error ? 'alert' : 'status'} className={`notice${notice.error ? ' notice-error' : ''}`}>{notice.text}</p>}
    </div>
  );
}
