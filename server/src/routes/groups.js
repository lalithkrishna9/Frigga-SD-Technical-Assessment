import { Router } from 'express';
import mongoose from 'mongoose';
import { z } from 'zod';
import Group from '../models/Group.js';
import Task from '../models/Task.js';
import User from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';
import { joinLimiter } from '../middleware/limiters.js';
import { generateInviteCode } from '../lib/invite.js';
import { toCsv } from '../lib/csv.js';
import tasksRouter from './tasks.js';
import { computeScores } from '../lib/scores.js';

const router = Router();
const objectId = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid id');
const createGroup = z.object({ name: z.string().trim().min(1).max(100) });
// Legacy groups have 8-character hex codes; new ones have 10 characters.
const joinGroup = z.object({ inviteCode: z.string().trim().regex(/^[A-Z0-9]{8,12}$/i).transform((code) => code.toUpperCase()) });
const updateGroup = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  approvalsRequired: z.number().int().min(1).max(3).optional(),
  ownerId: objectId.optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update');

export const isOwner = (group, userId) => group.createdBy.equals(userId);

async function createWithUniqueCode(buildDoc) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      return await buildDoc(generateInviteCode());
    } catch (error) {
      if (error?.code !== 11000 || attempt === 4) throw error;
    }
  }
  return null;
}

// Hands a departing member's unfinished work back to the board.
export async function releaseMemberTasks(groupId, userId, reason) {
  await Task.updateMany(
    { group: groupId, claimedBy: userId, status: { $in: ['claimed', 'submitted'] } },
    {
      $set: { status: 'available', claimedBy: null, proof: null, reviewer: null, approvals: [] },
      $push: { history: { action: 'unclaimed', actor: userId, reason } },
    },
  );
}

router.use(requireAuth);

router.get('/', async (req, res) => {
  const groups = await Group.find({ members: req.userId }).select('name inviteCode members createdBy approvalsRequired createdAt').sort({ createdAt: 1 });
  return res.json({ groups });
});

router.post('/', async (req, res) => {
  const input = createGroup.parse(req.body);
  const group = await createWithUniqueCode((inviteCode) => Group.create({ name: input.name, inviteCode, members: [req.userId], createdBy: req.userId }));
  return res.status(201).json({ group });
});

router.post('/join', joinLimiter, async (req, res) => {
  const { inviteCode } = joinGroup.parse(req.body);
  const group = await Group.findOneAndUpdate({ inviteCode }, { $addToSet: { members: req.userId } }, { returnDocument: 'after' });
  if (!group) return res.status(404).json({ error: 'Invite code not found' });
  return res.json({ group });
});

// Loads the group and enforces membership for every /:groupId route below.
router.param('groupId', async (req, res, next, id) => {
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Group not found' });
  const group = await Group.findById(id);
  if (!group) return res.status(404).json({ error: 'Group not found' });
  if (!group.members.some((member) => member.equals(req.userId))) {
    return res.status(403).json({ error: 'You are not a member of this group' });
  }
  req.group = group;
  return next();
});

router.patch('/:groupId', async (req, res) => {
  if (!isOwner(req.group, req.userId)) return res.status(403).json({ error: 'Only the group owner can change settings' });
  const input = updateGroup.parse(req.body);
  if (input.ownerId && !req.group.members.some((member) => member.equals(input.ownerId))) {
    return res.status(400).json({ error: 'New owner must be a member of the group' });
  }
  if (input.name !== undefined) req.group.name = input.name;
  if (input.approvalsRequired !== undefined) req.group.approvalsRequired = input.approvalsRequired;
  if (input.ownerId) req.group.createdBy = input.ownerId;
  await req.group.save();
  return res.json({ group: req.group });
});

router.delete('/:groupId', async (req, res) => {
  if (!isOwner(req.group, req.userId)) return res.status(403).json({ error: 'Only the group owner can delete the group' });
  await Task.deleteMany({ group: req.group._id });
  await req.group.deleteOne();
  return res.json({ message: 'Group deleted' });
});

router.post('/:groupId/invite/regenerate', async (req, res) => {
  if (!isOwner(req.group, req.userId)) return res.status(403).json({ error: 'Only the group owner can change the invite code' });
  const group = await createWithUniqueCode((inviteCode) => Group.findOneAndUpdate({ _id: req.group._id }, { $set: { inviteCode } }, { returnDocument: 'after' }));
  return res.json({ group });
});

router.post('/:groupId/leave', async (req, res) => {
  if (isOwner(req.group, req.userId)) {
    return res.status(409).json({ error: 'Owners cannot leave. Transfer ownership first, or delete the group.' });
  }
  await releaseMemberTasks(req.group._id, req.userId, 'Member left the group');
  await Group.updateOne({ _id: req.group._id }, { $pull: { members: req.userId } });
  return res.json({ message: 'You left the group' });
});

router.delete('/:groupId/members/:userId', async (req, res) => {
  if (!isOwner(req.group, req.userId)) return res.status(403).json({ error: 'Only the group owner can remove members' });
  if (!mongoose.isValidObjectId(req.params.userId)) return res.status(404).json({ error: 'Member not found' });
  if (req.group.createdBy.equals(req.params.userId)) return res.status(409).json({ error: 'The owner cannot be removed' });
  if (!req.group.members.some((member) => member.equals(req.params.userId))) return res.status(404).json({ error: 'Member not found' });
  await releaseMemberTasks(req.group._id, req.params.userId, 'Removed from the group by the owner');
  await Group.updateOne({ _id: req.group._id }, { $pull: { members: req.params.userId } });
  return res.json({ message: 'Member removed' });
});

router.get('/:groupId/activity', async (req, res) => {
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 30, 1), 100);
  const entries = await Task.aggregate([
    { $match: { group: req.group._id } },
    { $project: { title: 1, history: 1 } },
    { $unwind: '$history' },
    { $sort: { 'history.createdAt': -1, 'history._id': -1 } },
    { $limit: limit },
    { $lookup: { from: 'users', localField: 'history.actor', foreignField: '_id', as: 'actor', pipeline: [{ $project: { name: 1 } }] } },
    { $project: {
      _id: '$history._id', taskId: '$_id', taskTitle: '$title', action: '$history.action', reason: '$history.reason',
      createdAt: '$history.createdAt', actorName: { $ifNull: [{ $arrayElemAt: ['$actor.name', 0] }, 'A teammate'] },
    } },
  ]);
  return res.json({ activity: entries });
});

router.get('/:groupId/export.csv', async (req, res) => {
  const view = req.query.view === 'tasks' ? 'tasks' : 'scores';
  const safeName = req.group.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'group';
  let rows;
  if (view === 'scores') {
    const scores = await computeScores(req.group);
    rows = [['Member', 'Approved points', 'Approved tasks', 'Share of points (%)'], ...scores.map((s) => [s.name, s.score, s.completed, s.share])];
  } else {
    const tasks = await Task.find({ group: req.group._id }).populate('claimedBy', 'name').populate('approvals', 'name').sort({ createdAt: 1 });
    rows = [['Task', 'Points', 'Status', 'Claimed by', 'Approved by', 'Due date', 'Created'],
      ...tasks.map((t) => [t.title, t.weight, t.status, t.claimedBy?.name || '', t.approvals.map((a) => a.name).join('; '), t.dueDate ? t.dueDate.toISOString().slice(0, 10) : '', t.createdAt.toISOString()])];
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${safeName}-${view}.csv"`);
  return res.send(toCsv(rows));
});

router.use('/:groupId/tasks', tasksRouter);

export default router;
