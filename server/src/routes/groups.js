import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import Group from '../models/Group.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
const createGroup = z.object({ name: z.string().trim().min(1).max(100) });
const joinGroup = z.object({ inviteCode: z.string().trim().regex(/^[A-Z0-9]{8}$/i).transform((code) => code.toUpperCase()) });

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
  const group = await Group.findOneAndUpdate({ inviteCode }, { $addToSet: { members: req.userId } }, { new: true });
  if (!group) return res.status(404).json({ error: 'Invite code not found' });
  return res.json({ group });
});

export default router;
