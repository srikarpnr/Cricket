import { start } from './app.js';

const REQUIRED_ENV = ['MONGODB_URI', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];
const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing environment variables (set them in .env or on the host): ${missing.join(', ')}`);
  process.exit(1);
}
if (!process.env.OPENROUTER_API_KEY) console.warn('OPENROUTER_API_KEY is not set: AI features fall back to templates and refusals.');

const port = Number(process.env.PORT) || 4000;
const app = await start({ port });
console.log(`Krikbuzz Live running at http://localhost:${port}`);

// On redeploy or scale-down the leader hands its lease over at once, so another instance keeps
// the match going within seconds instead of waiting for the lease to expire.
for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, async () => {
    console.log(`${signal} received, shutting down`);
    await app.close().catch((err) => console.error('Shutdown error:', err));
    process.exit(0);
  });
}

// shortcut: Render's free plan sleeps after 15 idle minutes, which would stop the always-live
// match; pinging our own public URL every 10 minutes keeps it awake. Remove on a paid plan.
if (process.env.RENDER_EXTERNAL_URL) {
  setInterval(() => {
    fetch(`${process.env.RENDER_EXTERNAL_URL}/api/health`).catch((err) => console.error('Keep-awake ping failed:', err.message));
  }, 10 * 60_000);
}
