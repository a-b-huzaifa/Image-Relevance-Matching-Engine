import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import triggerIngestionRouter from './routes/triggerIngestion.js';
import jobStatusRouter from './routes/jobStatus.js';
import matchPostRouter from './routes/matchPost.js';
import reviewSuggestionsRouter from './routes/reviewSuggestions.js';
import { startWorker, stopWorker } from './jobs/worker.js';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());

// Request logging middleware
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`[HTTP] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${duration}ms)`);
  });
  next();
});

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Register API routes
app.use('/', triggerIngestionRouter);
app.use('/', jobStatusRouter);
app.use('/', matchPostRouter);
app.use('/', reviewSuggestionsRouter);

// Start server and background worker when run directly
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

let server;
if (isMain) {
  server = app.listen(PORT, () => {
    console.log(`\n🚀 Capstone Image Matching Engine running on http://localhost:${PORT}`);
    startWorker(3000);
  });

  // Graceful shutdown handling
  const shutdown = () => {
    console.log('\n[Server] Shutting down gracefully...');
    stopWorker();
    if (server) {
      server.close(() => {
        console.log('[Server] HTTP server closed.');
        process.exit(0);
      });
    }
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

export { app, server };
export default app;
