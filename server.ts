import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { apiRouter } from './server/routes.js';
import { dbService } from './server/db.js';

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Ensure Cloud Firestore database layer is fully hydrated and verified
  console.log('[MEP System] Synchronizing and verifying Cloud Firestore database...');
  await dbService.waitForReady();
  console.log('[MEP System] Cloud Firestore database ready and verified!');

  // Body parser with 50mb limit for site inspection photos and reports
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ extended: true, limit: '50mb' }));

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', time: new Date().toISOString() });
  });

  // Mount MEP Testing & Commissioning API routes
  app.use('/api', apiRouter);

  // Vite middleware in dev mode, static files in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[MEP System] Server live on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('[MEP System] Failed to start server:', err);
  process.exit(1);
});
