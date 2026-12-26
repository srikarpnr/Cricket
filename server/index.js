import { start } from './app.js';

const REQUIRED_ENV = ['MONGODB_URI', 'JWT_SECRET', 'ADMIN_EMAIL', 'ADMIN_PASSWORD'];
const missing = REQUIRED_ENV.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`Missing environment variables (set them in .env or on the host): ${missing.join(', ')}`);
  process.exit(1);
}
if (!process.env.OPENROUTER_API_KEY) console.warn('OPENROUTER_API_KEY is not set: AI features fall back to templates and refusals.');

const port = Number(process.env.PORT) || 4000;
await start({ port });
console.log(`Krikbuzz Live running at http://localhost:${port}`);
