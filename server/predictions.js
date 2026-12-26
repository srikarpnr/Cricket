import { Ball, Prediction } from './db.js';

export const BUCKETS = ['0-5', '6-10', '11+'];

export const bucketOf = (runs) => (runs <= 5 ? '0-5' : runs <= 10 ? '6-10' : '11+');

export function pointsFor(predicted, actual) {
  const distance = Math.abs(BUCKETS.indexOf(predicted) - BUCKETS.indexOf(actual));
  return distance === 0 ? 10 : distance === 1 ? 3 : 0;
}

// Open means the over has not started: it is the next over or any later one in this game.
export function isOpen(target, next, overs) {
  if (![1, 2].includes(target.innings) || target.over < 0 || target.over >= overs) return false;
  if (target.innings !== next.innings) return target.innings > next.innings;
  return target.over >= next.over;
}

export function publicPrediction(p) {
  return {
    id: String(p._id),
    game: p.game,
    innings: p.innings,
    over: p.over,
    bucket: p.bucket,
    status: p.status,
    points: p.points,
    actualRuns: p.actualRuns ?? null,
    createdAt: p.createdAt,
  };
}

export async function leaderboard(matchId, limit = 20) {
  const rows = await Prediction.aggregate([
    { $match: { matchId, status: 'scored' } },
    {
      $group: {
        _id: '$userId',
        name: { $last: '$userName' },
        points: { $sum: '$points' },
        predictions: { $sum: 1 },
        exact: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
      },
    },
    { $sort: { points: -1, exact: -1, predictions: 1, _id: 1 } },
    { $limit: limit },
  ]);
  let rank = 0;
  return rows.map((row, i) => {
    if (i === 0 || row.points !== rows[i - 1].points) rank = i + 1;
    return { rank, userId: String(row._id), name: row.name, points: row.points, predictions: row.predictions, exact: row.exact };
  });
}

// Ball hook on the simulator leader: scores an over once its last ball is stored.
export async function scoreOver(bus, ball) {
  const { matchId, game, innings, over } = ball;
  if (ball.innings === 1 && ball.over === 0 && ball.ball === 1) {
    // A new game (or an admin restart) leaves earlier games' open predictions with nothing to score.
    await Prediction.updateMany({ matchId, game: { $lt: game }, status: 'pending' }, { status: 'void' });
  }
  if (!ball.endOfOver) return;

  const balls = await Ball.find({ matchId, game, innings, over }).sort({ seq: 1 }).lean();
  const runs = balls.reduce((sum, b) => sum + b.runs + b.extras, 0);
  const actual = bucketOf(runs);
  const firstBallAt = balls[0]?.ts ?? ball.ts;
  const pending = await Prediction.find({ matchId, game, innings, over, status: 'pending' }).lean();
  // The API refuses predictions once the over starts; this re-check closes the gap where a
  // request passed that check just as the first ball was being stored.
  const ops = pending.map((p) => ({
    updateOne: {
      filter: { _id: p._id },
      update: p.createdAt > firstBallAt
        ? { status: 'void' }
        : { status: 'scored', points: pointsFor(p.bucket, actual), actualRuns: runs },
    },
  }));
  if (ops.length) await Prediction.bulkWrite(ops);
  if (ball.endOfInnings) {
    await Prediction.updateMany({ matchId, game, innings, over: { $gt: over }, status: 'pending' }, { status: 'void' });
  }

  bus.publish('leaderboard', {
    matchId,
    over: { game, innings, over, runs, bucket: actual },
    leaderboard: await leaderboard(matchId, 10),
  });
}
