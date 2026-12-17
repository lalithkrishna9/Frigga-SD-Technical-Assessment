import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import Group from '../models/Group.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const createGroup = z.object({ name: z.string().trim().min(1).max(100) });
const joinGroup = z.object({ inviteCode: z.string().trim().regex(/^[A-Z0-9]{8}$/i).transform((code) => code.toUpperCase()) });
const createTask = z.object({
  title: z.string().trim().min(1).max(160),
  weight: z.union([z.literal(1), z.literal(2), z.literal(3)]),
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

router.use(requireAuth);

router.get('/', async (req, res) => {
  const groups = await Group.find({ members: req.userId }).select('name inviteCode members createdAt');
  return res.json({ groups });
});

router.post('/', async (req, res) => {
  const input = createGroup.parse(req.body);
  let group;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      group = await Group.create({ name: input.name, inviteCode: randomBytes(4).toString('hex').toUpperCase(), members: [req.userId], createdBy: req.userId });
      break;
    } catch (error) {
      if (error?.code !== 11000 || attempt === 2) throw error;
    }
  }
  return res.status(201).json({ group });
});

router.post('/join', async (req, res) => {
  const { inviteCode } = joinGroup.parse(req.body);
  const group = await Group.findOneAndUpdate({ inviteCode }, { $addToSet: { members: req.userId } }, { returnDocument: 'after' });
  if (!group) return res.status(404).json({ error: 'Invite code not found' });
  return res.json({ group });
});

router.use('/:groupId/tasks', async (req, res, next) => {
  const group = await Group.findById(req.params.groupId);
  if (!group) return res.status(404).json({ error: 'Group not found' });
  if (!group.members.some((member) => member.equals(req.userId))) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }
  req.group = group;
  return next();
});

router.get('/:groupId/tasks', async (req, res) => {
  const [tasks, totals, members] = await Promise.all([
    Task.find({ group: req.group._id }).populate('claimedBy', 'name').populate('reviewer', 'name').populate('history.actor', 'name').sort({ createdAt: -1 }),
    Task.aggregate([
      { $match: { group: req.group._id, status: 'approved', claimedBy: { $ne: null } } },
      { $group: { _id: '$claimedBy', score: { $sum: '$weight' } } },
    ]),
    User.find({ _id: { $in: req.group.members } }).select('name'),
  ]);
  const scoreByUser = new Map(totals.map(({ _id, score }) => [_id.toString(), score]));
  const scores = members.map((member) => ({
    userId: member.id,
    name: member.name,
    score: scoreByUser.get(member.id) || 0,
  }));
  return res.json({ tasks, scores });
});

router.post('/:groupId/tasks', async (req, res) => {
  const input = createTask.parse(req.body);
  const task = await Task.create({
    group: req.group._id,
    ...input,
    history: [{ action: 'created', actor: req.userId }],
  });
  return res.status(201).json({ task });
});

router.post('/:groupId/tasks/:taskId/claim', async (req, res) => {
  const task = await Task.findOneAndUpdate(
    { _id: req.params.taskId, group: req.group._id, status: 'available' },
    { $set: { status: 'claimed', claimedBy: req.userId, proof: null, reviewer: null }, $push: { history: { action: 'claimed', actor: req.userId } } },
    { returnDocument: 'after', runValidators: true },
  );
  if (task) return res.json({ task });
  const exists = await Task.exists({ _id: req.params.taskId, group: req.group._id });
  if (!exists) return res.status(404).json({ error: 'Task not found' });
  return res.status(409).json({ error: 'Task is no longer available' });
});

router.post('/:groupId/tasks/:taskId/proof', async (req, res) => {
  const input = proofInput.parse(req.body);
  const task = await Task.findOneAndUpdate(
    { _id: req.params.taskId, group: req.group._id, status: 'claimed', claimedBy: req.userId },
    {
      $set: { status: 'submitted', proof: { link: input.link, note: input.note } },
      $push: { history: { action: 'proof_submitted', actor: req.userId, proof: { link: input.link, note: input.note } } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (task) return res.json({ task });
  const existing = await Task.findOne({ _id: req.params.taskId, group: req.group._id });
  if (!existing) return res.status(404).json({ error: 'Task not found' });
  if (!existing.claimedBy?.equals(req.userId)) return res.status(403).json({ error: 'Only the claimant can submit proof' });
  return res.status(409).json({ error: 'Task is not waiting for proof' });
});

router.post('/:groupId/tasks/:taskId/review', async (req, res) => {
  const input = reviewInput.parse(req.body);
  const existing = await Task.findOne({ _id: req.params.taskId, group: req.group._id });
  if (!existing) return res.status(404).json({ error: 'Task not found' });
  if (existing.claimedBy?.equals(req.userId)) return res.status(403).json({ error: 'You cannot review your own work' });
  if (existing.status !== 'submitted') return res.status(409).json({ error: 'Task is not waiting for review' });

  const approved = input.decision === 'approve';
  const task = await Task.findOneAndUpdate(
    { _id: existing._id, group: req.group._id, status: 'submitted', claimedBy: { $ne: req.userId } },
    {
      $set: approved
        ? { status: 'approved', reviewer: req.userId }
        : { status: 'claimed', reviewer: null, proof: null },
      $push: { history: {
        action: approved ? 'approved' : 'rejected',
        actor: req.userId,
        ...(approved ? {} : { reason: input.reason, proof: existing.proof }),
      } },
    },
    { returnDocument: 'after', runValidators: true },
  );
  if (!task) return res.status(409).json({ error: 'Task changed before the review was saved' });
  return res.json({ task });
});

export default router;
