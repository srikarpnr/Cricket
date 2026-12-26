import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const FEED_SIZE = 120;
const OFFLINE_KEY = 'krikbuzz.snapshot';

function remember(matchId, snapshot) {
  try {
    localStorage.setItem(`${OFFLINE_KEY}.${matchId}`, JSON.stringify({ ...snapshot, savedAt: Date.now() }));
  } catch {
    // Storage blocked or full: offline viewing is a nice-to-have, the live view still works.
  }
}

function recall(matchId) {
  try {
    return JSON.parse(localStorage.getItem(`${OFFLINE_KEY}.${matchId}`) ?? 'null');
  } catch {
    return null;
  }
}

// Live state for one match: a REST snapshot, then one WebSocket that resumes from the last
// ball seen (`since`) after any drop, so a fan never misses or repeats a ball.
export function useLive(matchId) {
  const [snapshot, setSnapshot] = useState(null);
  const [balls, setBalls] = useState([]);
  const [chat, setChat] = useState([]);
  const [board, setBoard] = useState({ leaderboard: [], over: null });
  const [summaries, setSummaries] = useState([]);
  const [status, setStatus] = useState('connecting');
  const [error, setError] = useState(null);
  const [stale, setStale] = useState(null);
  const lastSeq = useRef(0);
  const game = useRef(null);

  const refresh = useCallback(async () => {
    const data = await api(`/matches/${matchId}`);
    game.current = data.match.game;
    setSnapshot({ match: data.match, scorecard: data.scorecard });
    remember(matchId, { match: data.match, scorecard: data.scorecard, recent: data.recent });
    return data;
  }, [matchId]);

  useEffect(() => {
    let ws;
    let timer;
    let attempt = 0;
    let closed = false;
    let lastMessageAt = Date.now();

    function onMessage(msg) {
      lastMessageAt = Date.now();
      if (msg.type === 'hello') lastSeq.current = Math.max(lastSeq.current, msg.lastSeq);
      if (msg.type === 'ball') {
        if (msg.seq <= lastSeq.current) return;
        lastSeq.current = msg.seq;
        setBalls((prev) => [...prev, msg].slice(-FEED_SIZE));
        // The full scorecard is refreshed once an over, and at once when a new game starts.
        if (msg.endOfOver || msg.game !== game.current) refresh().catch((err) => console.warn('Scorecard refresh failed:', err.message));
      }
      if (msg.type === 'commentary') {
        setBalls((prev) => prev.map((b) => (b.seq === msg.ballSeq ? { ...b, commentary: msg.text, commentarySource: msg.source } : b)));
      }
      if (msg.type === 'chat') setChat((prev) => (prev.some((m) => m.id === msg.message.id) ? prev : [...prev, msg.message].slice(-100)));
      if (msg.type === 'leaderboard') setBoard({ leaderboard: msg.leaderboard, over: msg.over });
      if (msg.type === 'summary') setSummaries((prev) => [msg, ...prev.filter((s) => s.game !== msg.game || s.innings !== msg.innings)]);
    }

    function connect() {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const since = lastSeq.current > 0 ? `&since=${lastSeq.current}` : '';
      ws = new WebSocket(`${proto}://${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}${since}`);
      ws.onopen = () => {
        attempt = 0;
        lastMessageAt = Date.now();
        setStatus('live');
        setStale(null);
      };
      ws.onmessage = (event) => onMessage(JSON.parse(event.data));
      ws.onclose = () => {
        if (closed) return;
        setStatus(navigator.onLine ? 'reconnecting' : 'offline');
        timer = setTimeout(connect, Math.min(8000, 500 * 2 ** attempt));
        attempt += 1;
      };
    }

    // A socket can look open long after the network died, so reconnecting means dropping the old
    // one outright and starting fresh from the last seq.
    function restart() {
      clearTimeout(timer);
      if (ws) {
        ws.onclose = null;
        ws.onmessage = null;
        ws.close();
      }
      connect();
    }

    const goOffline = () => setStatus('offline');
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', restart);
    // A ball arrives every few seconds; this much silence means the link is dead even if the socket says otherwise.
    const watchdog = setInterval(() => {
      if (navigator.onLine && ws?.readyState === WebSocket.OPEN && Date.now() - lastMessageAt > 12_000) restart();
    }, 4000);

    (async () => {
      try {
        const [data, chatRes, boardRes, sumRes] = await Promise.all([
          refresh(),
          api(`/matches/${matchId}/chat`),
          api(`/matches/${matchId}/leaderboard`),
          api(`/matches/${matchId}/summaries`),
        ]);
        if (closed) return;
        lastSeq.current = data.match.lastSeq;
        setBalls(data.recent);
        setChat(chatRes.messages);
        setBoard({ leaderboard: boardRes.leaderboard, over: null });
        setSummaries(sumRes.summaries);
      } catch (err) {
        const saved = recall(matchId);
        if (saved) {
          // Resume from the saved point, so reconnecting replays every ball missed while offline.
          lastSeq.current = saved.match.lastSeq;
          setSnapshot({ match: saved.match, scorecard: saved.scorecard });
          setBalls(saved.recent ?? []);
          setStale(saved.savedAt);
        } else {
          setError(err);
        }
      }
      connect();
    })();

    return () => {
      closed = true;
      clearTimeout(timer);
      clearInterval(watchdog);
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', restart);
      ws?.close();
    };
  }, [matchId, refresh]);

  return { snapshot, balls, chat, board, summaries, status, error, stale, refresh };
}
