import http from 'node:http';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { Match } from './db.js';
import { createBus } from './bus.js';
import { attachHub } from './hub.js';
import { startSimulator } from './simulator.js';
import { demoMatch } from './teams.js';
import { authRoutes, seedAdmin } from './routes/auth.js';
import { matchRoutes } from './routes/matches.js';
import { predictionRoutes } from './routes/predictions.js';
import { scoreOver } from './predictions.js';
import { chatRoutes } from './routes/chat.js';
import { createCommentary } from './commentary.js';
import { askRoutes } from './routes/ask.js';
import { createSummaries } from './summary.js';
import { pushRoutes, pushWicket } from './push.js';

const clientDir = path.resolve(import.meta.dirname, '../client');

function buildApp({ bus }) {
  const app = express();
  app.disable('x-powered-by');
  // X-Forwarded-For is client-controlled unless a real proxy (Render, Nginx) overwrites it, so it
  // is trusted only when TRUST_PROXY says how many proxy hops sit in front of us.
  if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRoutes);
  app.use('/api/matches', matchRoutes({ bus }));
  app.use('/api/matches/:id', predictionRoutes);
  app.use('/api/matches/:id', chatRoutes({ bus }));
  app.use('/api/matches/:id', askRoutes);
  app.use('/api/push', pushRoutes());

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use('/api', (err, req, res, next) => {
    const status = err.status ?? err.statusCode ?? (err.name === 'ValidationError' ? 400 : 500);
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on the server' : err.message });
  });
  return app;
}

async function serveClient(app) {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(clientDir, 'dist'), { index: false }));
    app.get('/{*splat}', (req, res) => res.sendFile(path.join(clientDir, 'dist', 'index.html')));
    return null;
  }
  if (process.env.NODE_ENV === 'test') return null;
  const { createServer } = await import('vite');
  const vite = await createServer({ root: clientDir, server: { middlewareMode: true, hmr: false }, appType: 'spa' });
  app.use(vite.middlewares);
  return vite;
}

async function seedDemoMatch() {
  const { _id, ...match } = demoMatch(Number(process.env.SIM_OVERS) || 10);
  await Match.updateOne({ _id }, { $setOnInsert: match }, { upsert: true });
}

export async function start({ port }) {
  if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.syncIndexes();
  await seedAdmin();
  await seedDemoMatch();

  const bus = await createBus({ redisUrl: process.env.REDIS_URL });
  const app = buildApp({ bus });
  const vite = await serveClient(app);
  const server = http.createServer(app);
  const hub = attachHub(server, bus, { matchIds: (await Match.find().select('_id').lean()).map((m) => m._id) });
  const simulator = startSimulator({
    matchId: 'demo',
    bus,
    intervalMs: Number(process.env.SIM_INTERVAL_MS) || 2500,
    onBall: [(ball) => scoreOver(bus, ball), createCommentary({ bus }), createSummaries({ bus }), pushWicket],
  });
  await simulator.ready;
  await new Promise((resolve) => server.listen(port, resolve));

  async function close() {
    await simulator.stop();
    await hub.close();
    await vite?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await bus.close();
  }
  return { server, bus, hub, simulator, close };
}
