import app from './app.js';
import { connectToDatabase } from './database.js';
import { config } from './config.js';

if (!process.env.VERCEL) {
  // Bind the port immediately so /api/health (liveness) answers even while MongoDB
  // is still starting up or briefly unreachable; /api/health/ready reports DB state,
  // and every /api route reconnects lazily on its own. Don't let a slow or down
  // database keep the whole process from listening.
  app.listen(config.port, () => console.log(`TaskMaster API listening on port ${config.port}`));
  connectToDatabase().catch((error) => {
    console.error('Could not connect to MongoDB yet, will keep retrying on incoming requests:', error.message);
  });
}

export default app;
