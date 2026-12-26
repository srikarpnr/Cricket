import http from 'node:http';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import { authRoutes, seedAdmin } from './routes/auth.js';

const clientDir = path.resolve(import.meta.dirname, '../client');

function buildApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));

  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/api/auth', authRoutes);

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
    app.get('/*splat', (req, res) => res.sendFile(path.join(clientDir, 'dist', 'index.html')));
    return null;
  }
  if (process.env.NODE_ENV === 'test') return null;
  const { createServer } = await import('vite');
  const vite = await createServer({ root: clientDir, server: { middlewareMode: true, hmr: false }, appType: 'spa' });
  app.use(vite.middlewares);
  return vite;
}

export async function start({ port }) {
  if (mongoose.connection.readyState !== 1) await mongoose.connect(process.env.MONGODB_URI);
  await mongoose.syncIndexes();
  await seedAdmin();

  const app = buildApp();
  const vite = await serveClient(app);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(port, resolve));

  async function close() {
    await vite?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  return { server, close };
}
