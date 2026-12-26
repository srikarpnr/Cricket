# Architecture

```
                 ┌──────────────── one Node process (any number of these) ────────────────┐
 browser ──HTTP──►  Express API: auth, matches, predictions, chat, ask, push               │
   ▲             │                                                                        │
   │ WebSocket   │  Hub (/ws): rooms per match, replay-then-live, backpressure, heartbeat │
   └─────────────┤        ▲                                                               │
                 │        │ bus: in-process, or Redis pub/sub when REDIS_URL is set        │
                 │        │                                                               │
                 │  Simulator: runs only on the instance holding the Mongo lease          │
                 │    └─ every 2.5 s: next ball ─► insert into MongoDB ─► publish on bus  │
                 │         └─ hooks after publish (never in the hot path):                │
                 │            commentary · over scoring · innings summary · wicket push   │
                 └────────────────────────────────────────────────────────────────────────┘
                                       │
                              MongoDB: users, matches, balls, predictions, chat, summaries
```

## Data model

- **Ball** is the source of truth. Each delivery is stored with a per-match `seq` (unique index on `matchId, seq`), plus `game`, `innings`, `over` (0-based) and `ball`. It records the delivery itself (batter, bowler, runs off the bat, extras and their type, `legal`, wicket) and flags for the end of the over, innings and game. It also stores a snapshot of the score and the crease after the ball, so a client can draw the scoreboard from one message.
- **Scorecard** is never stored. `cricket.js` replays a game's balls through `applyBall`. The scoreboard, the simulator's state, and the facts given to the AI all come from that one function, so they cannot disagree. Its rules are unit-tested: wides and no-balls are not legal balls, but they are charged to the bowler. Byes are not charged to the bowler. A batter faces every delivery except a wide. Strike changes on odd runs actually run and at the end of an over. An innings ends at 10 wickets, at the over limit, or when the chase reaches the target.
- **Prediction** has a unique index on `matchId, game, innings, over, userId`, so the database enforces one prediction per fan per over, even when two requests race.
- The demo match loops. `seq` keeps increasing across games, and `game` tells the loops apart.

## How a reconnecting fan gets the balls they missed

1. The client always knows the `seq` of the last ball it has. On reconnect it opens `/ws?matchId=demo&since=<that seq>`.
2. The hub adds the client to the match room **before** it reads the database. The client is marked "replaying", so live balls that arrive meanwhile wait in its queue.
3. The hub streams every stored ball with `seq > since` from a MongoDB cursor, oldest first.
4. Then it flushes the queue, skipping anything at or below the last `seq` it sent, and marks the client live.

No ball can fall between the database read and the live stream. A ball is inserted before it is published, so a ball published before the client joined is already in the database, and one published after it joined is in the queue. The `seq <= lastSent` check removes the overlap, so a ball is never sent twice. The contract tests reconnect a client after a second offline and assert a gap-free sequence. The same logic serves `GET /balls?since=` for clients that prefer HTTP.

On the client (`useLive.js`), the reconnect delay backs off from 0.5 s to 8 s. The client also reconnects as soon as the browser reports it is online again. A watchdog forces a fresh socket if nothing arrives for 12 seconds, because a socket can look open long after the network died (seen in Chromium during testing).

## How the AI is stopped from inventing stats

AI is used in four places: commentary, Ask, innings summaries and chat moderation. The first three follow the same rules.

1. **The model only sees computed facts.** Ask gets a fact sheet built by the scoring engine from stored balls: both innings, every batter and bowler, fall of wickets, extras, the target and the required rate, the last 12 balls, and pre-computed leaders (top scorer, best bowler, most sixes and fours). The model is never asked to count or calculate. Commentary gets only the one delivery and the score after it.
2. **The prompt allows no other source.** No outside knowledge is allowed, and every number must appear in the facts. If the facts cannot answer, the model must say so (`answerable: false`), and the question is passed as data with the instruction to ignore commands inside it.
3. **Then the output is checked, not trusted** (`grounding.js`). Every number in the answer, including spelled-out ones such as "third", "fifty" or "a dozen", must appear in the fact sheet. Decimals stay whole, so "9.3 overs" cannot excuse a stray "3". The question is not a source, so "Arjun is on 99, right?" cannot plant a 99. If any number fails, the fan gets the standard refusal: "I can't answer that from this match's data." A failed commentary line is replaced by a template line, and a failed summary by a deterministic one.
4. **Refusals are first-class.** Questions about the future, other matches or career records are refused.

Moderation runs in layers. A normalised word list goes first: it undoes accents, hidden characters, leet spellings and stretched letters, and covers English and romanised Hindi. Then the model reviews the message. Only an explicit `allowed: true` lets a message through, and a blocked message returns HTTP 422. The rate limit is counted before moderation, so six parallel messages give five 201s and one 429.

## Cost and abuse guards

- Commentary uses the model only while a fan has been connected in the last 60 seconds. Otherwise a free template line covers the ball. Commentary cost is per ball, not per fan: about one small call every 2.5 seconds, whether 1 or 100,000 people watch.
- One daily cap covers all AI calls (`LLM_DAILY_CAP`). Moderation keeps 20% of it for itself, so commentary and Ask traffic can never leave chat unchecked. If moderation's own budget runs out, chat pauses (503) rather than letting messages through unchecked.
- Rate limits:
  - chat: 5 messages per 10 seconds and 200 a day for each fan
  - Ask: 6 a minute; 100 a day for each signed-in fan; logged-out use gets 30 a day per address plus a shared daily budget
  - login: 10 failed passwords per address and email, and 50 per address across all emails, per 10 minutes; counted before the password check so parallel guesses cannot all pass
  - signup: a high limit per address
- Admin rights are read from the database on every privileged call, not from the token.
- Push endpoints must be HTTPS URLs of the real push services (no SSRF). Simulated outcomes use a CSPRNG, so fans cannot model them to win predictions.

## Scaling out (G1)

- **Fan-out:** with `REDIS_URL` set, every instance publishes and subscribes on one Redis channel. A fan on any instance gets every ball, commentary line, chat message and leaderboard update. Each message is serialised once per instance, not once per fan.
- **One writer:** only the instance holding a MongoDB lease (10 s, renewed every 3 s, re-checked after loading state) runs the simulator. A clean shutdown hands the lease over at once, and the follower bowls the next ball right away. In testing, stopping the leader mid-match left a longest gap of 2.5 s between balls, with no gaps or duplicates for clients. A crash, as opposed to a clean shutdown, costs at most the lease time. The unique `seq` index is the final guard: even two leaders cannot write two balls with the same `seq`.

## What breaks first at 100,000 fans, and the fix order

Each ball message is about 1 KB. At 100,000 fans that is about 100 MB of egress per ball, about 40 MB/s at one ball every 2.5 seconds.

1. **Connections per instance.** A Node process with `ws` holds tens of thousands of idle sockets, but CPU for `send()` and memory for socket buffers run out first. Fix: 10 to 20 instances behind a load balancer, fanned out over Redis, which this code already supports. Raise the file-descriptor limits.
2. **Reconnect storms.** After a deploy or a network blip, 100,000 clients reconnect at once and each runs a replay query. Fix: add random jitter to client backoff, and serve replays from an in-memory ring buffer of the last few thousand balls on each instance, so MongoDB is not touched. Keep the database path for clients that are far behind.
3. **Redis pub/sub** is fine at this message rate (a few messages per second), but it is a single point of failure. Fix: Redis with a replica, or sharded pub/sub per match.
4. **MongoDB reads on page load.** `GET /api/matches/:id` replays the current game for every visitor. Fix: cache the scorecard per ball, either in memory per instance or behind a CDN with a 1-second TTL.
5. **Per-instance rate limits.** Chat and Ask limits are in memory, so with N instances a user gets up to N times the limit. Fix: move the limiter to Redis (`INCR` plus `EXPIRE`, or a sorted set for a sliding window).
6. **Chat volume.** Thousands of messages a second cannot be read and cost a moderation call each. Fix: sample or shard chat rooms, show a rolling window, and batch moderation.
7. **The predictions leaderboard** is an aggregate over all scored predictions. Fix: keep running totals per fan, updated by the over-scoring hook, so the leaderboard is a sorted read.

The AI cost does not grow with viewers for commentary. It grows only with chat and Ask, and those are rate limited per fan.

## Known limits

- Rate limits live in each instance's memory (see point 5 above).
- Web Push was verified up to subscription validation and payload building. Headless browsers cannot register with a push service, so delivery to real devices still needs checking on the live link.
- The demo is one simulated match with fictional players. The data model is not tied to the simulator: any feed that writes `Ball` documents and publishes them on the bus would drive the same UI.
