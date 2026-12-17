export const STATUS_LABELS = {
  available: 'Open',
  claimed: 'In progress',
  submitted: 'Needs review',
  approved: 'Approved',
};
export const statusLabel = (status) => STATUS_LABELS[status] || status;

export const ACTION_LABELS = {
  created: 'created the task',
  edited: 'edited the task',
  claimed: 'claimed it',
  unclaimed: 'released it',
  proof_submitted: 'submitted proof',
  approved: 'approved it',
  rejected: 'requested changes',
};
export const actionLabel = (action) => ACTION_LABELS[action] || String(action).replaceAll('_', ' ');

export const pluralize = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Due dates are calendar dates (stored as UTC midnight), so format them in UTC to avoid off-by-one days.
export function formatDue(dueDate) {
  if (!dueDate) return '';
  return new Date(dueDate).toLocaleDateString(undefined, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
}

export const toDateInput = (dueDate) => (dueDate ? new Date(dueDate).toISOString().slice(0, 10) : '');

export function isOverdue(dueDate, status, now = new Date()) {
  if (!dueDate || status === 'approved') return false;
  // Due dates are UTC-midnight calendar dates, so "today" must also be read in UTC —
  // otherwise users behind UTC (the Americas) see tasks flip overdue up to a day early.
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(dueDate).getTime() < today;
}

export function buildTaskQuery({ status, assignee, awaitingMyReview, page = 1, limit = 25 } = {}) {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (assignee) params.set('assignee', assignee);
  if (awaitingMyReview) params.set('awaitingMyReview', 'true');
  params.set('page', String(page));
  params.set('limit', String(limit));
  return params.toString();
}

export const idOf = (value) => (value && typeof value === 'object' ? value._id || value.id : value) || '';

export function taskCreatorId(task) {
  return idOf(task.createdBy) || idOf(task.history?.[0]?.actor);
}

// Reads "#reset=<token>" from a URL hash.
export function parseResetToken(hash) {
  const match = /^#reset=([a-f0-9]{64})$/i.exec(hash || '');
  return match ? match[1] : '';
}
