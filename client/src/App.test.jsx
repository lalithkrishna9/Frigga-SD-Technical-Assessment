// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from './App.jsx';

const ME = { id: 'u1', name: 'Dana Lee', email: 'dana@x.edu' };
const GROUP = { _id: 'g1', name: 'Bio Lab', inviteCode: 'K7M2QX9PDA', members: ['u1', 'u2'], createdBy: 'u1', approvalsRequired: 1 };
const taskBase = { description: '', dueDate: null, approvals: [], history: [], proof: null, reviewer: null, createdBy: { _id: 'u1', name: 'Dana Lee' } };

function tasksPayload(tasks) {
  return {
    tasks, total: tasks.length, page: 1, pages: 1, reviewQueue: 0,
    counts: { available: 1, claimed: 0, submitted: 1, approved: 0 },
    scores: [{ userId: 'u1', name: 'Dana Lee', score: 0, completed: 0, share: 0 }, { userId: 'u2', name: 'Sam Roy', score: 0, completed: 0, share: 0 }],
    group: { id: 'g1', name: 'Bio Lab', ownerId: 'u1', approvalsRequired: 1, inviteCode: GROUP.inviteCode },
  };
}
const respond = (status, body) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) });

let calls;
let handler;
beforeEach(() => {
  calls = [];
  vi.stubGlobal('fetch', vi.fn((url, options = {}) => {
    const path = String(url).replace(/^.*\/api/, '');
    calls.push({ path, method: options.method || 'GET' });
    return handler(path, options);
  }));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe('App', () => {
  it('shows the login screen when there is no session, without a "session expired" error', async () => {
    handler = () => respond(401, { error: 'Authentication required' });
    render(<App />);
    expect(await screen.findByText('Welcome back')).toBeTruthy();
    expect(screen.queryByText(/session expired/i)).toBeNull();
  });

  it('renders the board, shows readable status labels and keeps tasks visible during actions', async () => {
    const tasks = [
      { ...taskBase, _id: 't1', title: 'Draft intro', weight: 2, status: 'available', claimedBy: null },
      { ...taskBase, _id: 't2', title: 'Run assay', weight: 1, status: 'submitted', claimedBy: { _id: 'u2', name: 'Sam Roy' }, proof: { link: '', note: 'done' } },
    ];
    handler = (path, options) => {
      if (path === '/auth/me') return respond(200, { user: ME });
      if (path === '/groups') return respond(200, { groups: [GROUP] });
      if (path.startsWith('/groups/g1/tasks?')) return respond(200, tasksPayload(tasks));
      if (path === '/groups/g1/tasks/t1/claim' && options.method === 'POST') return respond(200, { task: tasks[0] });
      return respond(404, { error: 'unexpected' });
    };
    render(<App />);
    expect(await screen.findByText('Draft intro')).toBeTruthy();
    expect(screen.getAllByText('Needs review').length).toBeGreaterThan(0);
    expect(screen.getByText('Approvals 0/1')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: /claim task/i }));
    await waitFor(() => expect(calls.some((c) => c.path === '/groups/g1/tasks/t1/claim')).toBe(true));
    // The board is never replaced by a "Loading…" placeholder after the first load.
    expect(screen.queryByText(/Loading your group tasks/)).toBeNull();
    expect(screen.getByText('Run assay')).toBeTruthy();
  });

  it('sends the user back to login when the session expires mid-use', async () => {
    let expired = false;
    handler = (path) => {
      if (path === '/auth/me') return respond(200, { user: ME });
      if (path === '/groups') return expired ? respond(401, { error: 'Invalid or expired session' }) : respond(200, { groups: [GROUP] });
      if (path.startsWith('/groups/g1/tasks?')) return expired ? respond(401, { error: 'Invalid or expired session' }) : respond(200, tasksPayload([]));
      return respond(404, { error: 'unexpected' });
    };
    render(<App />);
    await screen.findByText(/No tasks yet/);
    expired = true;
    await userEvent.type(screen.getByLabelText('Task title'), 'New thing');
    handler = (path) => (path === '/auth/me' ? respond(200, { user: ME }) : respond(401, { error: 'Invalid or expired session' }));
    await userEvent.click(screen.getByRole('button', { name: /add task/i }));
    expect(await screen.findByText('Welcome back')).toBeTruthy();
    expect(screen.getByText(/session expired/i)).toBeTruthy();
  });

  it('lets the owner open group settings', async () => {
    handler = (path) => {
      if (path === '/auth/me') return respond(200, { user: ME });
      if (path === '/groups') return respond(200, { groups: [GROUP] });
      if (path.startsWith('/groups/g1/tasks?')) return respond(200, tasksPayload([]));
      return respond(404, { error: 'unexpected' });
    };
    render(<App />);
    await screen.findByText(/No tasks yet/);
    await userEvent.click(screen.getByRole('button', { name: /group settings/i }));
    const panel = await screen.findByText('Members');
    expect(within(panel.closest('.settings-panel')).getByText(/Sam Roy/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /delete group/i })).toBeTruthy();
  });
});
