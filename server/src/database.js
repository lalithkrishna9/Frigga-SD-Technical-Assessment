import mongoose from 'mongoose';
import { config } from './config.js';

const connectionCache = globalThis.mongooseConnectionCache || {
  promise: null,
};

globalThis.mongooseConnectionCache = connectionCache;

mongoose.connection.on('disconnected', () => {
  connectionCache.promise = null;
});

export function connectToDatabase() {
  if (mongoose.connection.readyState === 1) {
    return Promise.resolve(mongoose.connection);
  }

  if (!connectionCache.promise) {
    connectionCache.promise = mongoose.connect(config.mongoUri, {
      // Fail fast instead of hanging until the platform kills the request.
      serverSelectionTimeoutMS: 5000,
      // Do not silently queue queries when there is no connection (important on serverless).
      bufferCommands: false,
    }).catch((error) => {
      connectionCache.promise = null;
      throw error;
    });
  }

  return connectionCache.promise;
}
