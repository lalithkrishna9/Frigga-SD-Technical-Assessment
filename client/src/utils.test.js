import { describe, expect, it } from 'vitest';
import { buildTaskQuery, formatDue, idOf, isOverdue, parseResetToken, pluralize, statusLabel, taskCreatorId, toDateInput } from './utils.js';

describe('utils', () => {
  it('labels statuses for humans', () => {
    expect(statusLabel('available')).toBe('Open');
    expect(statusLabel('claimed')).toBe('In progress');
    expect(statusLabel('approved')).toBe('Approved');
  });

  it('pluralizes', () => {
    expect(pluralize(1, 'point')).toBe('1 point');
    expect(pluralize(3, 'point')).toBe('3 points');
  });

  it('round-trips calendar due dates without timezone drift', () => {
    expect(toDateInput('2030-01-31T00:00:00.000Z')).toBe('2030-01-31');
    expect(formatDue('2030-01-31T00:00:00.000Z')).toContain('31');
    expect(formatDue(null)).toBe('');
  });

  it('flags overdue tasks only when unfinished', () => {
    const now = new Date(2030, 0, 15);
    expect(isOverdue('2030-01-10T00:00:00.000Z', 'claimed', now)).toBe(true);
    expect(isOverdue('2030-01-10T00:00:00.000Z', 'approved', now)).toBe(false);
    expect(isOverdue('2030-01-20T00:00:00.000Z', 'claimed', now)).toBe(false);
    expect(isOverdue(null, 'claimed', now)).toBe(false);
  });

  it('builds task queries', () => {
    expect(buildTaskQuery({ status: 'claimed', page: 2 })).toBe('status=claimed&page=2&limit=25');
    expect(buildTaskQuery({ awaitingMyReview: true })).toContain('awaitingMyReview=true');
  });

  it('extracts ids from populated and raw references', () => {
    expect(idOf({ _id: 'a' })).toBe('a');
    expect(idOf('b')).toBe('b');
    expect(idOf(null)).toBe('');
    expect(taskCreatorId({ createdBy: { _id: 'c' } })).toBe('c');
    expect(taskCreatorId({ createdBy: null, history: [{ actor: { _id: 'd' } }] })).toBe('d');
  });

  it('parses reset tokens from the hash', () => {
    const token = 'a'.repeat(64);
    expect(parseResetToken(`#reset=${token}`)).toBe(token);
    expect(parseResetToken('#reset=short')).toBe('');
    expect(parseResetToken('')).toBe('');
  });
});
