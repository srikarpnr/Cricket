import { useState, useSyncExternalStore } from 'react';
import { useParams } from 'react-router';
import { useAuth } from '../auth.jsx';
import { useLive } from '../useLive.js';
import Scoreboard from '../components/Scoreboard.jsx';
import Feed from '../components/Feed.jsx';
import Tabs from '../components/Tabs.jsx';
import Predict from '../components/Predict.jsx';
import Leaderboard from '../components/Leaderboard.jsx';
import Chat from '../components/Chat.jsx';
import Ask from '../components/Ask.jsx';
import Scorecard from '../components/Scorecard.jsx';
import AdminPanel from '../components/AdminPanel.jsx';
import WicketAlerts from '../components/WicketAlerts.jsx';

function useMedia(query) {
  return useSyncExternalStore(
    (notify) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', notify);
      return () => list.removeEventListener('change', notify);
    },
    () => window.matchMedia(query).matches,
  );
}

// Screen readers hear the moments that matter (wickets, boundaries, end of over), not every ball.
function announcement(ball) {
  if (!ball) return '';
  const score = `${ball.score.battingTeam} ${ball.score.runs} for ${ball.score.wickets}`;
  if (ball.wicket) return `Wicket. ${ball.wicket.playerOut} is out. ${score}.`;
  if (ball.runs === 6) return `Six by ${ball.striker}. ${score}.`;
  if (ball.runs === 4) return `Four by ${ball.striker}. ${score}.`;
  if (ball.endOfOver) return `End of over ${ball.over + 1}. ${score} after ${ball.score.overs} overs.`;
  return '';
}

export default function MatchCentre() {
  const { id } = useParams();
  const { user } = useAuth();
  const live = useLive(id);
  const wide = useMedia('(min-width: 960px)');
  const [tab, setTab] = useState('live');

  if (!live.snapshot) {
    if (live.error) {
      return (
        <section className="page">
          <p role="alert" className="notice notice-error">
            {live.error.status === 404 ? 'There is no such match.' : `Could not load the match. ${live.error.message}`}
          </p>
          <button type="button" className="button" onClick={() => window.location.reload()}>Try again</button>
        </section>
      );
    }
    return (
      <section className="page" aria-busy="true">
        <div className="board board-loading"><p>Loading the scoreboard…</p></div>
      </section>
    );
  }

  const tabs = [
    !wide && ['live', 'Live'],
    ['predict', 'Predict'],
    ['leaders', 'Leaders'],
    ['chat', 'Chat'],
    ['ask', 'Ask'],
    ['card', 'Scorecard'],
    user?.role === 'admin' && ['admin', 'Control'],
  ].filter(Boolean);
  const active = tabs.some(([key]) => key === tab) ? tab : tabs[0][0];
  const panels = {
    live: (
      <>
        <WicketAlerts matchId={id} />
        <Feed balls={live.balls} summaries={live.summaries} />
      </>
    ),
    predict: <Predict matchId={id} balls={live.balls} overs={live.snapshot.match.overs} scoredOver={live.board.over} />,
    leaders: <Leaderboard board={live.board} />,
    chat: <Chat matchId={id} messages={live.chat} />,
    ask: <Ask matchId={id} />,
    card: <Scorecard scorecard={live.snapshot.scorecard} refresh={live.refresh} />,
    admin: <AdminPanel matchId={id} />,
  };

  return (
    <div className="centre">
      <Scoreboard snapshot={live.snapshot} balls={live.balls} status={live.status} />
      {live.stale && (
        <p className="notice notice-offline" role="status">
          You are offline. This is the scorecard saved at {new Date(live.stale).toLocaleTimeString()}. It updates when you reconnect.
        </p>
      )}
      <p className="visually-hidden" aria-live="polite">{announcement(live.balls.at(-1))}</p>
      <div className="centre-grid">
        {wide && (
          <section className="feed-col" aria-labelledby="feed-title">
            <h2 id="feed-title" className="col-title">Ball by ball</h2>
            {panels.live}
          </section>
        )}
        <section className="panel-col">
          <Tabs tabs={tabs} active={active} onChange={setTab} label="Match centre" />
          <div role="tabpanel" id={`panel-${active}`} aria-labelledby={`tab-${active}`} tabIndex={0} className="panel">
            {panels[active]}
          </div>
        </section>
      </div>
    </div>
  );
}
