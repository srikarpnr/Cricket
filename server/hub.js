import { WebSocket, WebSocketServer } from 'ws';
import { Ball } from './db.js';
import { ballMessage } from './simulator.js';

// A client this far behind is not keeping up; dropping it is cheaper than buffering for it,
// and it reconnects with `since` and replays what it missed.
const MAX_BUFFERED_BYTES = 1_000_000;

export function attachHub(server, bus, { matchIds }) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  const rooms = new Map(matchIds.map((id) => [id, new Set()]));
  let clientCount = 0;

  function send(client, data) {
    if (client.ws.readyState !== WebSocket.OPEN) return;
    if (client.ws.bufferedAmount > MAX_BUFFERED_BYTES) {
      client.ws.terminate();
      return;
    }
    client.ws.send(data);
  }

  // Balls are delivered strictly once and in order: anything at or below the client's cursor is skipped.
  function deliver(client, item) {
    if (item.seq !== null) {
      if (item.seq <= client.lastSeq) return;
      client.lastSeq = item.seq;
    }
    send(client, item.data);
  }

  const announcePresence = () => bus.publish('presence', { count: clientCount, at: Date.now() });

  wss.on('connection', async (ws, req) => {
    const params = new URL(req.url, 'http://localhost').searchParams;
    const matchId = params.get('matchId');
    const sinceParam = params.get('since');
    const since = sinceParam === null || sinceParam === '' ? null : Number(sinceParam);
    const room = rooms.get(matchId);
    if (!room) return ws.close(4404, 'Unknown match');
    if (since !== null && (!Number.isInteger(since) || since < 0)) return ws.close(4400, 'since must be a non-negative integer');

    // Join the room before reading the database: live balls that arrive during the replay wait
    // in the queue, so nothing published in between can be lost.
    const client = { ws, lastSeq: 0, queue: [], live: false, alive: true };
    room.add(client);
    clientCount += 1;
    if (clientCount === 1) announcePresence();
    ws.on('pong', () => { client.alive = true; });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => {
      room.delete(client);
      clientCount -= 1;
    });

    try {
      if (since === null) {
        const last = await Ball.findOne({ matchId }).sort({ seq: -1 }).select('seq').lean();
        client.lastSeq = last?.seq ?? 0;
        send(client, JSON.stringify({ type: 'hello', matchId, lastSeq: client.lastSeq }));
      } else {
        // Same ceiling as GET /balls: a client further behind gets the newest balls plus a note,
        // and can page older ones over HTTP if it wants them.
        const replayMax = Number(process.env.WS_REPLAY_MAX) || 5000;
        const last = await Ball.findOne({ matchId }).sort({ seq: -1 }).select('seq').lean();
        let from = since;
        if ((last?.seq ?? 0) - since > replayMax) {
          from = last.seq - replayMax;
          send(client, JSON.stringify({ type: 'replay-truncated', matchId, requestedSince: since, since: from }));
        }
        client.lastSeq = from;
        const cursor = Ball.find({ matchId, seq: { $gt: from } }).sort({ seq: 1 }).lean().cursor({ batchSize: 500 });
        for await (const doc of cursor) {
          if (ws.readyState !== WebSocket.OPEN) break;
          deliver(client, { seq: doc.seq, data: JSON.stringify(ballMessage(doc)) });
        }
      }
      for (const item of client.queue) deliver(client, item);
      client.queue = null;
      client.live = true;
    } catch (err) {
      console.error('Replay failed:', err);
      ws.close(1011, 'Replay failed, please reconnect');
    }
  });

  const unsubscribe = bus.subscribe(({ type, payload }) => {
    if (type === 'presence' || type === 'simulate' || type === 'lease-released') return;
    const room = rooms.get(payload.matchId);
    if (!room?.size) return;
    // Serialise once per message, not once per fan.
    const item = type === 'ball'
      ? { seq: payload.seq, data: JSON.stringify(payload) }
      : { seq: null, data: JSON.stringify({ type, ...payload }) };
    for (const client of room) {
      if (client.live) deliver(client, item);
      else client.queue.push(item);
    }
  });

  const heartbeat = setInterval(() => {
    for (const room of rooms.values()) {
      for (const client of room) {
        if (!client.alive) {
          client.ws.terminate();
          continue;
        }
        client.alive = false;
        client.ws.ping();
      }
    }
  }, 30_000);
  const presence = setInterval(() => { if (clientCount > 0) announcePresence(); }, 15_000);

  return {
    clientCount: () => clientCount,
    async close() {
      clearInterval(heartbeat);
      clearInterval(presence);
      unsubscribe();
      for (const client of wss.clients) client.terminate();
      await new Promise((resolve) => wss.close(resolve));
    },
  };
}
