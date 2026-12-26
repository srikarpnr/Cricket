import os from 'node:os';
import crypto from 'node:crypto';
import { Ball, Lease, Match } from './db.js';
import { applyBall, newGame, oversText, replay, runRate } from './cricket.js';

// Rough T10 shape: ~8 runs an over, a wicket every ~22 balls, an extra every ~17.
const OUTCOMES = [['0', 33], ['1', 30], ['2', 8], ['3', 1], ['4', 12], ['6', 5.5], ['W', 4.5], ['wd', 3], ['nb', 1], ['lb', 1.5], ['b', 0.5]];
const NO_BALL_RUNS = [[0, 60], [1, 25], [4, 10], [6, 5]];
const DISMISSALS = [['caught', 50], ['bowled', 25], ['lbw', 15], ['stumped', 5], ['run out', 5]];
export const FORCEABLE = OUTCOMES.map(([o]) => o);

// Outcomes decide who wins predictions, so they come from a CSPRNG that fans cannot model,
// not Math.random. Tests inject a seeded generator instead.
const secureRandom = () => crypto.randomInt(2 ** 32) / 2 ** 32;

function pick(table, rng) {
  const total = table.reduce((sum, [, w]) => sum + w, 0);
  let r = rng() * total;
  for (const [value, weight] of table) {
    r -= weight;
    if (r < 0) return value;
  }
  return table.at(-1)[0];
}

function figures(inn, name) {
  const b = inn.batters.find((x) => x.name === name);
  return b ? { name, runs: b.runs, balls: b.balls } : null;
}

// Picks the next delivery, applies it to `state` (mutating it) and returns the ball with its
// end-of-over/innings/game flags and the score after it.
export function deliver(state, rng = secureRandom, forced = null) {
  const inn = state.innings.at(-1);
  const bowlingTeam = state.match.teams[1 - inn.battingIdx];
  const over = Math.floor(inn.legalBalls / 6);
  // Five bowlers in rotation: nobody bowls two overs running and each bowls 2 of the 10.
  const bowlers = bowlingTeam.players.slice(-5);
  const bowler = bowlers[over % bowlers.length];
  const ball = {
    innings: inn.number,
    over,
    ball: inn.legalInOver + 1,
    label: `${over}.${inn.legalInOver + 1}`,
    battingTeam: inn.battingTeam,
    bowlingTeam: inn.bowlingTeam,
    striker: inn.striker,
    nonStriker: inn.nonStriker,
    bowler,
    runs: 0,
    extras: 0,
    extraType: null,
    legal: true,
    wicket: null,
  };

  const outcome = forced ?? pick(OUTCOMES, rng);
  if (outcome === 'W') {
    const kind = pick(DISMISSALS, rng);
    const fielders = bowlingTeam.players.filter((p) => p !== bowler);
    const fielder = kind === 'stumped' ? bowlingTeam.players[5] : fielders[Math.floor(rng() * fielders.length)];
    ball.wicket = { kind, playerOut: inn.striker, ...(['caught', 'stumped', 'run out'].includes(kind) ? { fielder } : {}) };
  } else if (outcome === 'wd' || outcome === 'nb') {
    Object.assign(ball, { extraType: outcome === 'wd' ? 'wide' : 'noball', extras: 1, legal: false });
    if (outcome === 'nb') ball.runs = pick(NO_BALL_RUNS, rng);
  } else if (outcome === 'lb' || outcome === 'b') {
    Object.assign(ball, { extraType: outcome === 'lb' ? 'legbye' : 'bye', extras: 1 });
  } else {
    ball.runs = Number(outcome);
  }

  applyBall(state, ball);

  ball.endOfInnings = inn.complete;
  ball.endOfOver = (ball.legal && inn.legalInOver === 0) || inn.complete;
  ball.endOfGame = state.complete;
  if (state.complete) ball.result = state.result;
  ball.score = {
    innings: inn.number,
    battingTeam: inn.battingTeam,
    runs: inn.runs,
    wickets: inn.wickets,
    overs: oversText(inn.legalBalls),
    runRate: runRate(inn.runs, inn.legalBalls),
    target: inn.target,
  };
  const bowlerFigures = inn.bowlers.find((b) => b.name === bowler);
  ball.crease = {
    striker: figures(inn, inn.striker),
    nonStriker: figures(inn, inn.nonStriker),
    bowler: { name: bowler, overs: oversText(bowlerFigures.legalBalls), runs: bowlerFigures.runs, wickets: bowlerFigures.wickets },
  };
  return ball;
}

// The one wire shape for a ball, used by the WebSocket hub and GET /balls alike.
export function ballMessage(doc) {
  const { _id, __v, ts, ...rest } = doc;
  return { type: 'ball', ...rest, ts: new Date(ts).getTime() };
}

const LEASE_MS = 10_000;

// Runs the demo match forever. Only the instance holding the Mongo lease writes balls, so with
// several instances there is still exactly one sequence of balls.
export function startSimulator({ matchId, bus, intervalMs, onBall = [] }) {
  const owner = `${os.hostname()}:${process.pid}:${crypto.randomUUID().slice(0, 8)}`;
  let leader = false;
  let stopped = false;
  let match;
  let state;
  let seq = 0;
  let busy = false;
  let loopTimer;

  async function load() {
    match = await Match.findById(matchId).lean();
    const last = await Ball.findOne({ matchId }).sort({ seq: -1 }).lean();
    seq = last?.seq ?? 0;
    const game = !last ? 1 : last.endOfGame ? last.game + 1 : last.game;
    const balls = await Ball.find({ matchId, game }).sort({ seq: 1 }).lean();
    state = replay(match, game, balls);
  }

  async function tick(forced = null) {
    if (!leader || busy || stopped) return;
    busy = true;
    try {
      if (state.complete) state = newGame(match, state.game + 1);
      const doc = { matchId, seq: seq + 1, game: state.game, ...deliver(state, secureRandom, forced), ts: new Date() };
      await Ball.create(doc);
      seq = doc.seq;
      bus.publish('ball', ballMessage(doc));
      // Side effects (commentary, scoring, summaries, push) must never hold up the next ball.
      for (const hook of onBall) Promise.resolve().then(() => hook(doc)).catch((err) => console.error('Ball hook failed:', err));
    } catch (err) {
      console.error('Simulator tick failed, reloading state:', err.message);
      await load().catch((e) => console.error('Reload failed:', e.message));
    } finally {
      busy = false;
    }
  }

  function loop() {
    loopTimer = setTimeout(async () => {
      await tick();
      if (!stopped) loop();
    }, intervalMs);
  }

  const releaseLease = () => Lease.updateOne({ _id: `sim:${matchId}`, owner }, { expiresAt: new Date(0) });

  let renewing = false;

  async function renewLease() {
    // One attempt at a time: a slow load must not overlap the next 3-second renewal.
    if (stopped || renewing) return;
    renewing = true;
    try {
      await claimAndLoad();
    } finally {
      renewing = false;
    }
  }

  async function claimAndLoad() {
    const now = new Date();
    try {
      await Lease.findOneAndUpdate(
        { _id: `sim:${matchId}`, $or: [{ owner }, { expiresAt: { $lt: now } }] },
        { owner, expiresAt: new Date(now.getTime() + LEASE_MS) },
        { upsert: true },
      );
    } catch (err) {
      // A live lease held by someone else makes the upsert collide on _id: we are a follower.
      if (err.code !== 11000) console.error('Lease renewal failed:', err.message);
      leader = false;
      return;
    }
    if (leader || stopped) return;
    try {
      await load();
    } catch (err) {
      // Holding the lease without a usable state would stall the match for every instance.
      console.error('Could not load match state, giving up the lease:', err.message);
      await releaseLease().catch(() => {});
      return;
    }
    // The load took time; lead only if the lease is still ours, so two instances never both write.
    const still = await Lease.updateOne(
      { _id: `sim:${matchId}`, owner, expiresAt: { $gt: new Date() } },
      { expiresAt: new Date(Date.now() + LEASE_MS) },
    );
    if (still.matchedCount !== 1 || stopped) return;
    leader = true;
    console.log(`Simulator for ${matchId}: this instance is the leader`);
    // Bowl at once: a failover should not add a full interval to the gap between balls.
    tick();
  }

  async function restart() {
    if (!leader) return;
    while (busy) await new Promise((resolve) => setTimeout(resolve, 20));
    state = newGame(match, state.game + 1);
  }

  const unsubscribe = bus.subscribe((msg) => {
    // A leader that shut down cleanly says so; followers claim the lease now instead of on their next timer.
    if (msg.type === 'lease-released' && msg.payload.matchId === matchId && !leader) {
      renewLease();
      return;
    }
    if (msg.type !== 'simulate' || msg.payload.matchId !== matchId || !leader) return;
    if (msg.payload.action === 'restart') restart().catch((err) => console.error('Restart failed:', err));
    else tick(msg.payload.outcome ?? null);
  });

  const ready = renewLease();
  const leaseTimer = setInterval(renewLease, 3000);
  loop();

  return {
    ready,
    isLeader: () => leader,
    async stop() {
      stopped = true;
      clearTimeout(loopTimer);
      clearInterval(leaseTimer);
      unsubscribe();
      while (busy) await new Promise((resolve) => setTimeout(resolve, 20));
      // Hand over at once instead of making the next leader wait out the lease.
      if (leader) {
        await releaseLease();
        bus.publish('lease-released', { matchId });
      }
    },
  };
}
