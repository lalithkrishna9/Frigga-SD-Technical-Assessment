import mongoose from 'mongoose';

const proofSchema = new mongoose.Schema({
  link: { type: String, trim: true, maxlength: 2048 },
  note: { type: String, trim: true, maxlength: 2000 },
}, { _id: false });

const historySchema = new mongoose.Schema({
  action: {
    type: String,
    enum: ['created', 'edited', 'claimed', 'unclaimed', 'proof_submitted', 'approved', 'rejected'],
    required: true,
  },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  reason: { type: String, trim: true, maxlength: 1000 },
  proof: { type: proofSchema },
}, { timestamps: true });

const taskSchema = new mongoose.Schema({
  group: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  description: { type: String, trim: true, maxlength: 2000, default: '' },
  dueDate: { type: Date, default: null },
  weight: { type: Number, required: true, min: 1, max: 3, enum: [1, 2, 3] },
  status: { type: String, required: true, enum: ['available', 'claimed', 'submitted', 'approved'], default: 'available', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  claimedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  proof: { type: proofSchema, default: null },
  reviewer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  approvals: { type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }], default: [] },
  history: { type: [historySchema], default: [] },
}, { timestamps: true });

taskSchema.index({ group: 1, status: 1, createdAt: -1 });
taskSchema.index({ group: 1, claimedBy: 1 });

export default mongoose.model('Task', taskSchema);
