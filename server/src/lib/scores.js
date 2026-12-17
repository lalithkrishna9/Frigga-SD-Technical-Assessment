import Task from '../models/Task.js';
import User from '../models/User.js';

// Per-member approved points, approved task count and share of the group's total points.
export async function computeScores(group) {
  const [totals, members] = await Promise.all([
    Task.aggregate([
      { $match: { group: group._id, status: 'approved', claimedBy: { $ne: null } } },
      { $group: { _id: '$claimedBy', score: { $sum: '$weight' }, completed: { $sum: 1 } } },
    ]),
    User.find({ _id: { $in: group.members } }).select('name'),
  ]);
  const byUser = new Map(totals.map(({ _id, score, completed }) => [_id.toString(), { score, completed }]));
  const memberScores = members.map((member) => ({
    userId: member.id,
    name: member.name,
    score: byUser.get(member.id)?.score || 0,
    completed: byUser.get(member.id)?.completed || 0,
  }));
  const totalPoints = memberScores.reduce((sum, member) => sum + member.score, 0);
  return memberScores.map((member) => ({ ...member, share: totalPoints ? Math.round((member.score / totalPoints) * 100) : 0 }));
}
