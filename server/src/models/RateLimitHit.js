import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  _id: { type: String },
  hits: { type: Number, required: true },
  expiresAt: { type: Date, required: true },
}, { versionKey: false });

// MongoDB removes expired counters automatically.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model('RateLimitHit', schema);
