import RateLimitHit from '../models/RateLimitHit.js';

// Shared (MongoDB-backed) store so limits hold across serverless instances.
// It fails open: if the store is unavailable, requests are allowed rather than blocked.
export class MongoRateLimitStore {
  constructor(prefix) {
    this.prefix = prefix;
    this.windowMs = 60_000;
  }

  init(options) {
    this.windowMs = options.windowMs;
  }

  id(key) {
    return `${this.prefix}:${key}`;
  }

  async increment(key) {
    const _id = this.id(key);
    const now = new Date();
    try {
      let doc = await RateLimitHit.findOneAndUpdate({ _id, expiresAt: { $gt: now } }, { $inc: { hits: 1 } }, { returnDocument: 'after' });
      if (!doc) {
        const expiresAt = new Date(now.getTime() + this.windowMs);
        try {
          doc = await RateLimitHit.findOneAndReplace({ _id }, { _id, hits: 1, expiresAt }, { upsert: true, returnDocument: 'after' });
        } catch (error) {
          if (error?.code !== 11000) throw error;
          doc = await RateLimitHit.findOneAndUpdate({ _id }, { $inc: { hits: 1 } }, { returnDocument: 'after' });
        }
      }
      return { totalHits: doc.hits, resetTime: doc.expiresAt };
    } catch (error) {
      console.error('Rate limit store error:', error.message);
      return { totalHits: 1, resetTime: new Date(Date.now() + this.windowMs) };
    }
  }

  async decrement(key) {
    await RateLimitHit.updateOne({ _id: this.id(key) }, { $inc: { hits: -1 } }).catch(() => {});
  }

  async resetKey(key) {
    await RateLimitHit.deleteOne({ _id: this.id(key) }).catch(() => {});
  }
}
