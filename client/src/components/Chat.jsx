import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api.js';
import { useAuth } from '../auth.jsx';

const LIMIT = 280;

function errorText(err) {
  if (err.status === 422) return `Not sent: ${err.body?.reason ? err.body.reason.toLowerCase() : 'it breaks the chat rules'}. Keep it about the cricket.`;
  if (err.status === 429) return `Slow down. You can send again in ${Math.ceil((err.body?.retryAfterMs ?? 10000) / 1000)} seconds.`;
  return err.message;
}

export default function Chat({ matchId, messages }) {
  const { user } = useAuth();
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);

  // Follow new messages only when the fan is already at the bottom, so reading history is not interrupted.
  useEffect(() => {
    const el = listRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 80) el.scrollTop = el.scrollHeight;
  }, [messages]);

  async function send(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/matches/${matchId}/chat`, { method: 'POST', body: { text } });
      setText('');
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="panel-body chat">
      <ol className="messages" ref={listRef} role="log" aria-label="Fan chat">
        {messages.length ? messages.map((m) => (
          <li key={m.id} className={`message${m.userName === user?.name ? ' message-mine' : ''}`}>
            <span className="message-author">{m.userName}</span>
            <span className="message-text">{m.text}</span>
          </li>
        )) : <li className="empty">No messages yet. Say something about the match.</li>}
      </ol>
      {user ? (
        <form className="chat-form" onSubmit={send}>
          <label className="visually-hidden" htmlFor="chat-input">Message</label>
          <input id="chat-input" value={text} onChange={(e) => setText(e.target.value)} maxLength={LIMIT} placeholder="Say something about the match" autoComplete="off" />
          <button type="submit" className="button button-primary" disabled={busy || !text.trim()}>Send</button>
          <span className="muted small chat-count" aria-live="polite">{text.length > LIMIT - 40 ? `${LIMIT - text.length} characters left` : ''}</span>
        </form>
      ) : (
        <p className="muted"><Link to="/login" state={{ from: `/match/${matchId}` }}>Sign in</Link> to chat.</p>
      )}
      {error && <p role="alert" className="notice notice-error">{error}</p>}
    </div>
  );
}
