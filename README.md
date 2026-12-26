# Krikbuzz Live

A real-time cricket match centre: a live scoreboard, a ball-by-ball feed with AI commentary, over-by-over predictions with a live leaderboard, moderated fan chat, and "Ask the match", which answers questions from the stored data only.

**Live demo:** https://krikbuzz-live-eeyt.onrender.com (WebSocket at `wss://krikbuzz-live-eeyt.onrender.com/ws?matchId=demo`). It runs on one free Render instance in Singapore with MongoDB Atlas. Admin credentials for `POST /api/matches/demo/simulate` are shared on request.

An always-live demo match (`demo`) is driven by a built-in simulator. It bowls a ball every 2.5 seconds, plays T10 games (10 overs a side) and loops forever.

- Server: Node 22+, Express 5, `ws`, MongoDB (Mongoose), optional Redis pub/sub
- Client: React 19 + Vite, mobile-first, installable PWA
- AI: OpenRouter (`google/gemini-2.5-flash-lite` by default) for commentary, Q&A, moderation and innings summaries

How it works, and the answers to the walkthrough questions, are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it locally

Prerequisites: Node 22 or newer and a MongoDB you can reach (local `mongod` or Atlas).

```bash
npm install
cp .env.example .env        # set JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD; add OPENROUTER_API_KEY for AI
npm run dev                 # API, WebSocket hub, simulator and the Vite client on http://localhost:4000
```

Production build:

```bash
npm run build && npm start  # serves client/dist and the API from one process
```

Without `OPENROUTER_API_KEY` everything still runs: commentary uses template lines, moderation uses the word list only, and Ask replies that the assistant is unavailable.

### Accounts

- Fans sign up in the app (or via `POST /api/auth/signup`). Every signup gets the `fan` role.
- The admin account is created or updated on start from `ADMIN_EMAIL` and `ADMIN_PASSWORD`. Admins get a Control tab that forces the next ball (for example a wicket) or starts a new game.

## Tests

```bash
npm test                    # unit + contract tests (needs MongoDB at mongodb://127.0.0.1:27017, uses db krikbuzz_test)
npm run loadtest -- http://localhost:4000 50 30
```

- **Unit tests** cover the scoring engine (legal balls, extras, strike rotation, innings and match end), the simulator (3,000 random deliveries checked against the laws of the game), prediction buckets and points, the rate limiter, the chat word list, the number guard used by every AI feature, Ask refusals, and the AI budget.
- **Contract tests** start the real server with a fast simulator and exercise the API contract below end to end: auth and roles, ball replay over REST and WebSocket, reconnect without gaps, prediction locking and double-submit races, chat rate limit and moderation (422), Ask, summaries, push subscription validation, and the login lockout.
- **Load test**: `scripts/loadtest.js` opens N sockets (spread across several instances if you pass several URLs), then checks that every ball reached every client, in order, within 1 second. It prints the delivery delay and how far apart clients received each ball.

Measured on a laptop (local MongoDB), and against the live link:

| Setup | Clients | Missing / gaps | Delivery delay p95 / max |
|---|---|---|---|
| 1 instance | 50 | 0 / 0 | 5 ms / 6 ms |
| 2 instances + Redis | 50 (25 each) | 0 / 0 | 23 ms / 23 ms |
| Live link (Render free, Singapore), from India | 50 | 0 / 0 | 102 ms / 110 ms (includes network) |
| Leader stopped mid-test (2 instances) | 10 | 0 / 0 | 18 ms / 18 ms, longest gap between balls 2.5 s |

## API

All bodies are JSON. Authenticated endpoints take `Authorization: Bearer <token>`.

| Method and path | Auth | Notes |
|---|---|---|
| `GET /api/health` | none | `{ "status": "ok" }` |
| `POST /api/auth/signup` `{email, password, name}` | none | `201 { token, user }`; `409` email taken; `400` invalid |
| `POST /api/auth/login` `{email, password}` | none | `{ token, user }`; `401` wrong password; `429` after 10 failures for one email or 50 from one address (10 minutes) |
| `GET /api/auth/me` | fan | `{ user }` |
| `GET /api/matches` | none | `{ matches: [{ id, title, teams, overs, status, game, lastSeq, score, nextOver }] }` |
| `GET /api/matches/:id` | none | match summary, full scorecard of the current game, last 30 balls |
| `GET /api/matches/:id/balls?since=<seq>&limit=<n>` | none | `{ balls, hasMore }`: every ball with `seq > since`, oldest first (up to 5,000 per page) |
| `POST /api/matches/:id/predictions` `{innings, over, bucket}` | fan | `201`; `409` with `code` `OVER_LOCKED` or `ALREADY_PREDICTED`; `400` invalid |
| `GET /api/matches/:id/predictions/me` | fan | your last 30 predictions with status and points |
| `GET /api/matches/:id/leaderboard` | none | `{ leaderboard: [{ rank, userId, name, points, predictions, exact }] }` |
| `GET /api/matches/:id/chat` | none | last 50 approved messages |
| `POST /api/matches/:id/chat` `{text}` | fan | `201`; `422` blocked by moderation; `429` over 5 per 10 s |
| `POST /api/matches/:id/ask` `{question}` | optional | `{ answer }` |
| `GET /api/matches/:id/summaries` | none | AI innings summaries, each with 3 highlights |
| `POST /api/matches/:id/simulate` `{action, outcome?}` | admin | `202`; `action` is `ball` (default) or `restart`; `outcome` is one of `0 1 2 3 4 6 W wd nb lb b` |
| `GET /api/push/key`, `POST /api/push/subscribe`, `POST /api/push/unsubscribe` | none | wicket push notifications |

**Overs are counted from 0**, as in cricket notation: the ball labelled `4.3` has `over: 4`. A prediction's `over` uses the same numbering. `nextOver` in `GET /api/matches` tells you the first over that is still open. Any over that has not started yet can be predicted. Buckets are `"0-5"`, `"6-10"` and `"11+"`. The exact bucket scores 10 points, the next bucket scores 3.

```bash
TOKEN=$(curl -s localhost:4000/api/auth/signup -H 'Content-Type: application/json' \
  -d '{"email":"fan@example.com","password":"password-123","name":"Fan"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
curl -s localhost:4000/api/matches | node -pe 'JSON.parse(require("fs").readFileSync(0)).matches[0].nextOver'
curl -s localhost:4000/api/matches/demo/ask -H 'Content-Type: application/json' -d '{"question":"who is the top scorer?"}'
```

### WebSocket

`/ws?matchId=demo&since=<seq>`. No auth is needed to watch.

- With `since`, the hub first replays every stored ball with `seq > since`, in order, and then streams live balls. A client further behind than 5,000 balls gets the newest 5,000, after a `replay-truncated` message.
- Without `since`, the first message is `{ "type": "hello", "lastSeq": N }`, and live balls follow from `N + 1`.

| `type` | Payload |
|---|---|
| `ball` | the ball, with an increasing integer `seq`, plus `score` and `crease` after it. Only ball messages carry `seq`. |
| `commentary` | `{ ballSeq, text, source }`, sent after its ball, never before |
| `chat` | `{ message }` |
| `leaderboard` | `{ leaderboard, over: { innings, over, runs, bucket } }` after each over is scored |
| `summary` | `{ game, innings, summary, highlights }` when an innings ends |

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `MONGODB_URI`, `JWT_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | required | database, token signing, admin account |
| `PORT` | `4000` | HTTP port |
| `TRUST_PROXY` | unset | proxy hops in front of the app (set `1` on Render) so rate limits see real client IPs |
| `OPENROUTER_API_KEY`, `LLM_MODEL` | unset, `google/gemini-2.5-flash-lite` | AI features |
| `LLM_DAILY_CAP` | `15000` | hard daily ceiling on all AI calls (20% kept back for moderation); `0` turns AI off |
| `SIM_INTERVAL_MS`, `SIM_OVERS` | `2500`, `10` | ball interval and overs per innings |
| `REDIS_URL` | unset | share balls across several instances |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | unset | wicket push notifications |
| `CHAT_DAILY_LIMIT`, `ASK_DAILY_LIMIT`, `ASK_ANON_DAILY_LIMIT` | `200`, `100`, `1000` | per-fan daily chat and question caps, and the shared logged-out question budget |

## Project layout

```
server/
  index.js        env check, start, graceful shutdown
  app.js          Express app, hub, simulator and hooks wired together
  cricket.js      pure scoring engine: replay balls into a scorecard
  simulator.js    ball generator + leader lease (one writer across instances)
  hub.js          WebSocket rooms, replay-then-live, backpressure, heartbeat
  bus.js          in-process or Redis pub/sub
  predictions.js  buckets, points, locking, scoring after each over
  commentary.js   one line per ball, AI or template
  chat.js         word list + AI moderation
  facts.js, ask.js, summary.js, grounding.js   grounded AI answers and summaries
  llm.js          OpenRouter client with a daily budget
  push.js         wicket push notifications
  limiter.js      sliding-window rate limiter
  routes/         auth, matches, predictions, chat, ask
client/src/       React app (useLive.js holds the realtime logic)
tests/            node:test unit and contract tests
scripts/          load test
```
