import mongoose from 'mongoose';

const groupSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  inviteCode: { type: String, required: true, unique: true, index: true },
  members: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  // Distinct teammates (other than the claimant) who must approve before a task counts.
  approvalsRequired: { type: Number, min: 1, max: 3, default: 1 },
}, { timestamps: true });

export default mongoose.model('Group', groupSchema);
