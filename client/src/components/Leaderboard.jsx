import { useAuth } from '../auth.jsx';
import { overName } from '../cricket.js';

export default function Leaderboard({ board }) {
  const { user } = useAuth();
  return (
    <div className="panel-body">
      {board.over && (
        <p className="notice" role="status">
          Innings {board.over.innings}, {overName(board.over.over)} went for {board.over.runs} runs ({board.over.bucket}).
        </p>
      )}
      {board.leaderboard.length ? (
        <table className="table leaderboard">
          <caption className="visually-hidden">Prediction leaderboard</caption>
          <thead>
            <tr><th scope="col">Rank</th><th scope="col">Fan</th><th scope="col">Points</th><th scope="col">Exact</th></tr>
          </thead>
          <tbody>
            {board.leaderboard.map((r) => (
              <tr key={r.userId} className={r.userId === user?.id ? 'row-me' : undefined}>
                <td>{r.rank}</td>
                <td>{r.name}{r.userId === user?.id ? ' (you)' : ''}</td>
                <td><strong>{r.points}</strong></td>
                <td>{r.exact} of {r.predictions}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="empty">No scored predictions yet. Predict the next over to get on the board.</p>
      )}
    </div>
  );
}
