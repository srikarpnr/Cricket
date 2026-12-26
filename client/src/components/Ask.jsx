import { useState } from 'react';
import { api } from '../api.js';

const SUGGESTIONS = ['Who is the top scorer?', 'What do they need to win?', 'Who has the most wickets?', 'How did the last over go?'];
const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null;

function speak(text) {
  if (!('speechSynthesis' in window)) return;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(Object.assign(new SpeechSynthesisUtterance(text), { lang: 'en-IN' }));
}

export default function Ask({ matchId }) {
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState(null);

  async function ask(q, { aloud = false } = {}) {
    const text = q.trim();
    if (!text || busy) return;
    setBusy(true);
    setQuestion('');
    const id = Date.now();
    setHistory((prev) => [{ id, q: text, a: null }, ...prev]);
    let answer;
    try {
      answer = (await api(`/matches/${matchId}/ask`, { method: 'POST', body: { question: text } })).answer;
    } catch (err) {
      answer = err.status === 429 ? 'Too many questions. Wait a minute and ask again.' : err.message;
    }
    setHistory((prev) => prev.map((h) => (h.id === id ? { ...h, a: answer } : h)));
    setBusy(false);
    if (aloud) speak(answer);
  }

  // Voice questions get spoken answers; the browser does the speech-to-text, nothing is recorded here.
  function listen() {
    setVoiceError(null);
    const rec = new Recognition();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => ask(e.results[0][0].transcript, { aloud: true });
    rec.onerror = (e) => setVoiceError(e.error === 'not-allowed' ? 'Microphone access is blocked for this site.' : 'Did not catch that. Try again.');
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  return (
    <div className="panel-body">
      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); ask(question); }}>
        <label htmlFor="ask-input" className="field-label">Ask about this match</label>
        <div className="ask-row">
          <input id="ask-input" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={300} placeholder="Who is the top scorer?" autoComplete="off" />
          <button type="submit" className="button button-primary" disabled={busy || !question.trim()}>Ask</button>
          {Recognition && (
            <button type="button" className="button" onClick={listen} disabled={busy || listening} aria-pressed={listening}>
              {listening ? 'Listening…' : 'Ask by voice'}
            </button>
          )}
        </div>
        {voiceError && <p role="alert" className="notice notice-error">{voiceError}</p>}
      </form>
      <div className="chips" aria-label="Suggested questions">
        {SUGGESTIONS.map((s) => <button key={s} type="button" className="chip" disabled={busy} onClick={() => ask(s)}>{s}</button>)}
      </div>
      <p className="muted small">Answers come only from this match's scorecard. If the data cannot answer, it says so.</p>
      <ul className="answers" aria-live="polite">
        {history.map((h) => (
          <li key={h.id} className="answer">
            <p className="answer-q">{h.q}</p>
            <p className="answer-a">{h.a ?? <span className="muted">Checking the scorecard…</span>}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
