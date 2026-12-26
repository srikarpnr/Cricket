// One message bus for balls, commentary, chat, leaderboards and simulator commands.
// Without REDIS_URL it stays in this process; with it, every instance publishes and receives
// through one Redis channel, so a fan on any instance sees every ball.
const CHANNEL = 'krikbuzz';

function fanOut(handlers, msg) {
  for (const handler of handlers) {
    // A failing subscriber must not break the publisher (the simulator) or other subscribers.
    try {
      handler(msg);
    } catch (err) {
      console.error(`Bus handler failed on ${msg.type}:`, err);
    }
  }
}

export async function createBus({ redisUrl } = {}) {
  const handlers = new Set();
  const subscribe = (fn) => {
    handlers.add(fn);
    return () => handlers.delete(fn);
  };

  if (!redisUrl) {
    return {
      mode: 'local',
      publish: (type, payload) => fanOut(handlers, { type, payload }),
      subscribe,
      close: async () => {},
    };
  }

  const { createClient } = await import('redis');
  const pub = createClient({ url: redisUrl });
  const sub = pub.duplicate();
  pub.on('error', (err) => console.error('Redis publisher error:', err.message));
  sub.on('error', (err) => console.error('Redis subscriber error:', err.message));
  await pub.connect();
  await sub.connect();
  await sub.subscribe(CHANNEL, (raw) => fanOut(handlers, JSON.parse(raw)));

  return {
    mode: 'redis',
    publish: (type, payload) => {
      pub.publish(CHANNEL, JSON.stringify({ type, payload })).catch((err) => console.error('Redis publish failed:', err.message));
    },
    subscribe,
    close: async () => {
      await sub.close();
      await pub.close();
    },
  };
}
