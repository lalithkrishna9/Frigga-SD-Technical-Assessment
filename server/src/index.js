import app from './app.js';
import { connectToDatabase } from './database.js';
import { config } from './config.js';

if (!process.env.VERCEL) {
  try {
    await connectToDatabase();
    app.listen(config.port, () => console.log(`Receipts API listening on port ${config.port}`));
  } catch (error) {
    console.error('Could not connect to MongoDB:', error.message);
    process.exitCode = 1;
  }
}

export default app;
