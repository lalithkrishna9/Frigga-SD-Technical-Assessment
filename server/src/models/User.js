import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
  passwordHash: { type: String, required: true, select: false },
  // Bumped on password change / "log out everywhere"; tokens carry the version they were issued with.
  tokenVersion: { type: Number, default: 0 },
  passwordReset: {
    type: new mongoose.Schema({ tokenHash: String, expiresAt: Date }, { _id: false }),
    select: false,
    default: undefined,
  },
}, { timestamps: true });

export default mongoose.model('User', userSchema);
