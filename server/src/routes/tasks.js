import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Task from '../models/Task.js';
import { computeScores } from '../lib/scores.js';

// Mounted at /api/groups/:groupId/tasks; req.group is loaded and membership-checked by the parent router.
const router = Router({ mergeParams: true });

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const weight = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const dueDate = z.union([
  z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be YYYY-MM-DD').refine((v) => !Number.isNaN(new Date(`${v}T00:00:00.000Z`).getTime()), 'Invalid date'),
  z.literal(''),
  z.null(),
]).transform((value) => (value ? new Date(`${value}T00:00:00.000Z`) : null));

const createTask = z.object({
  title: z.string().trim().min(1).max(160),
  weight,
  description: z.string().trim().max(2000).optional().default(''),
  dueDate: dueDate.optional().default(null),
});
const editTask = z.object({
  title: z.string().trim().min(1).max(160).optional(),
  weight: weight.optional(),
  description: z.string().trim().max(2000).optional(),
  dueDate: dueDate.optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update');
const listQuery = z.object({
  status: z.enum(['available', 'claimed', 'submitted', 'approved']).optional(),
  assignee: z.union([z.literal('me'), z.literal('none'), objectId]).optional(),
  awaitingMyReview: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(100).optional().default(50),
});
const proofInput = z.object({
  link: z.string().trim().max(2048).refine((link) => {
    if (!link) return true;
    try { return ['http:', 'https:'].includes(new URL(link).protocol); } catch { return false; }
  }, 'Proof link must use HTTP or HTTPS').optional().default(''),
  note: z.string().trim().max(2000).optional().default(''),
}).refine(({ link, note }) => Boolean(link || note), 'Provide a proof link or note');
const reviewInput = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(1000).optional().default(''),
}).refine(({ decision, reason }) => decision !== 'reject' || Boolean(reason), {
  path: ['reason'], message: 'A reason is required when rejecting work',
});
const unclaimInput = z.object({ reason: z.string().trim().max(1000).optional().default('') });

const isOwner = (group, userId) => group.createdBy.equals(userId);
const creatorOf = (task) => task.createdBy || task.history?.[0]?.actor || null;
const canManage = (task, group, userId) => isOwner(group, userId) || Boolean(creatorOf(task)?.equals?.(userId));

const populate = (query) => query.populate('claimedBy', 'name').populate('reviewer', 'name').populate('approvals', 'name').populate('createdBy', 'name').populate('history.actor', 'name');
const respondWith = async (res, id) => res.json({ task: await populate(Task.findById(id)) });

async function findTask(req, res) {
  if (!mongoose.isValidObjectId(req.params.taskId)) { res.status(404).json({ error: 'Task not found' }); return null; }
  const task = await Task.findOne({ _id: req.params.taskId, group: req.group._id });
  if (!task) res.status(404).json({ error: 'Task not found' });
  return task;
}

router.get('/', async (req, res) => {
  const query = listQuery.parse(req.query);
  const filter = { group: req.group._id };
  if (query.status) filter.status = query.status;
  if (query.assignee === 'none') filter.claimedBy = null;
  else if (query.assignee === 'me') filter.claimedBy = req.userId;
  else if (query.assignee) filter.claimedBy = query.assignee;
  if (query.awaitingMyReview === 'true') {
    Object.assign(filter, { status: 'submitted', claimedBy: { $ne: req.userId }, approvals: { $ne: req.userId } });
  }
  const reviewFilter = { group: req.group._id, status: 'submitted', claimedBy: { $ne: req.userId }, approvals: { $ne: req.userId } };

  const [tasks, total, scores, statusCounts, reviewQueue] = await Promise.all([
    populate(Task.find(filter).sort({ createdAt: -1, _id: -1 }).skip((query.page - 1) * query.limit).limit(query.limit)),
    Task.countDocuments(filter),
    computeScores(req.group),
    Task.aggregate([{ $match: { group: req.group._id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Task.countDocuments(reviewFilter),
  ]);
  const counts = { available: 0, claimed: 0, submitted: 0, approved: 0 };
  statusCounts.forEach(({ _id, count }) => { counts[_id] = count; });
  return res.json({
    tasks, total, page: query.page, pages: Math.max(1, Math.ceil(total / query.limit)), scores, counts, reviewQueue,
    group: { id: req.group.id, name: req.group.name, ownerId: req.group.createdBy.toString(), approvalsRequired: req.group.approvalsRequired ?? 1, inviteCode: req.group.inviteCode },
  });
});

router.post('/', async (req, res) => {
  const input = createTask.parse(req.body);
  const task = await Task.create({
    group: req.group._id, ...input, createdBy: req.userId,
    history: [{ action: 'created', actor: req.userId }],
  });
  return res.status(201).json({ task });
});

router.patch('/:taskId', async (req, res) => {
  const input = editTask.parse(req.body);
  const existing = await findTask(req, res);
  if (!existing) return;
  if (!canManage(existing, req.group, req.userId)) return res.status(403).json({ error: 'Only the task creator or group owner can edit this task' });
  if (existing.status === 'approved') return res.status(409).json({ error: 'Approved tasks cannot be edited' });
  if (existing.status === 'submitted' && !isOwner(req.group, req.userId)) {
    return res.status(409).json({ error: 'Tasks under review can only be edited by the group owner' });
  }
  const changed = Object.keys(input).filter((key) => key !== 'dueDate' ? input[key] !== existing[key] : (input.dueDate?.getTime() ?? null) !== (existing.dueDate?.getTime() ?? null));
  if (changed.length === 0) return respondWith(res, existing._id);
  const update = { $set: { ...input }, $push: { history: { action: 'edited', actor: req.userId, reason: `Changed ${changed.join(', ')}` } } };
  // Changing a task under review invalidates votes already cast on the old version.
  if (existing.status === 'submitted') update.$set.approvals = [];
  const task = await Task.findOneAndUpdate({ _id: existing._id, group: req.group._id, status: existing.status }, update, { returnDocument: 'after', runValidators: true });
  if (!task) return res.status(409).json({ error: 'Task changed before the edit was saved' });
  return respondWith(res, task._id);
});

router.delete('/:taskId', async (req, res) => {
  const existing = await findTask(req, res);
  if (!existing) return;
  if (!canManage(existing, req.group, req.userId)) return res.status(403).json({ error: 'Only the task creator or group owner can delete this task' });
  const deleted = await Task.findOneAndDelete({ _id: existing._id, group: req.group._id, status: { $ne: 'approved' } });
  if (!deleted) return res.status(409).json({ error: 'Approved tasks cannot be deleted' });
  return res.json({ message: 'Task deleted' });
});

router.post('/:taskId/claim', async (req, res) => {
  const task = await Task.findOneAndUpdate(
    { _id: req.params.taskId, group: req.group._id, status: 'available' },
    { $set: { status: 'claimed', claimedBy: req.userId, proof: null, reviewer: null, approvals: [] }, $push: { history: { action: 'claimed', actor: req.userId } } },
    { returnDocument: 'after', runValidators: true },
  );
  if (task) return res.json({ task });
  const exists = mongoose.isValidObjectId(req.params.taskId) && await Task.exists({ _id: req.params.taskId, group: req.group._id });
  if (!exists) return res.status(404).json({ error: 'Task not found' });
  return res.status(409).json({ error: 'Task is no longer available' });
});

router.post('/:taskId/unclaim', async (req, res) => {
  const { reason } = unclaimInput.parse(req.body ?? {});
  const existing = await findTask(req, res);
  if (!existing) return;
  const isClaimant = existing.claimedBy?.equals(req.userId);
  if (!isClaimant && !isOwner(req.group, req.userId)) return res.status(403).json({ error: 'Only the claimant or group owner can release this task' });
  if (existing.status !== 'claimed') return res.status(409).json({ error: 'Only claimed tasks can be released' });
  const task = await Task.findOneAndUpdate(
    { _id: existing._id, group: req.group._id, status: 'claimed', claimedBy: existing.claimedBy },
    {
      $set: { status: 'available', claimedBy: null, proof: null, reviewer: null, approvals: [] },
      $push: { history: { action: 'unclaimed', actor: req.userId, ...(reason ? { reason } : {}) } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!task) return res.status(409).json({ error: 'Task changed before it could be released' });
  return res.json({ task });
});

router.post('/:taskId/proof', async (req, res) => {
  const input = proofInput.parse(req.body);
  const task = await Task.findOneAndUpdate(
    { _id: req.params.taskId, group: req.group._id, status: 'claimed', claimedBy: req.userId },
    {
      $set: { status: 'submitted', proof: { link: input.link, note: input.note }, approvals: [] },
      $push: { history: { action: 'proof_submitted', actor: req.userId, proof: { link: input.link, note: input.note } } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (task) return res.json({ task });
  const existing = mongoose.isValidObjectId(req.params.taskId) ? await Task.findOne({ _id: req.params.taskId, group: req.group._id }) : null;
  if (!existing) return res.status(404).json({ error: 'Task not found' });
  if (existing.status === 'available') return res.status(409).json({ error: 'Claim the task before submitting proof' });
  if (!existing.claimedBy?.equals(req.userId)) return res.status(403).json({ error: 'Only the claimant can submit proof' });
  return res.status(409).json({ error: 'Task is not waiting for proof' });
});

router.post('/:taskId/review', async (req, res) => {
  const input = reviewInput.parse(req.body);
  const existing = await findTask(req, res);
  if (!existing) return;
  if (existing.claimedBy?.equals(req.userId)) return res.status(403).json({ error: 'You cannot review your own work' });
  if (existing.status !== 'submitted') return res.status(409).json({ error: 'Task is not waiting for review' });

  const base = { _id: existing._id, group: req.group._id, status: 'submitted', claimedBy: { $ne: req.userId } };

  if (input.decision === 'reject') {
    const task = await Task.findOneAndUpdate(
      base,
      {
        $set: { status: 'claimed', reviewer: null, proof: null, approvals: [] },
        $push: { history: { action: 'rejected', actor: req.userId, reason: input.reason, proof: existing.proof } },
      },
      { returnDocument: 'after', runValidators: true },
    );
    if (!task) return res.status(409).json({ error: 'Task changed before the review was saved' });
    return res.json({ task });
  }

  if (existing.approvals.some((approver) => approver.equals(req.userId))) {
    return res.status(409).json({ error: 'You have already approved this task' });
  }
  const voted = await Task.findOneAndUpdate(
    { ...base, approvals: { $ne: req.userId } },
    { $addToSet: { approvals: req.userId }, $push: { history: { action: 'approved', actor: req.userId } } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!voted) return res.status(409).json({ error: 'Task changed before the review was saved' });

  // Two simultaneous votes could each see "not enough yet", so finalise from the stored vote count.
  if (voted.approvals.length >= (req.group.approvalsRequired ?? 1)) {
    const finalised = await Task.findOneAndUpdate(
      { _id: voted._id, status: 'submitted' },
      { $set: { status: 'approved', reviewer: req.userId } },
      { returnDocument: 'after' },
    );
    return res.json({ task: finalised || await Task.findById(voted._id) });
  }
  return res.json({ task: voted });
});

export default router;
