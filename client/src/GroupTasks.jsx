import { useCallback, useEffect, useRef, useState } from 'react';
import { API, call, json } from './api.js';
import {
  actionLabel, buildTaskQuery, formatDue, idOf, isOverdue, pluralize, statusLabel, taskCreatorId, toDateInput,
} from './utils.js';

const POLL_MS = 20000;
const PAGE_SIZE = 25;

function HistoryList({ task }) {
  if (!task.history?.length) return null;
  return <details className="task-history-wrap">
    <summary>History ({task.history.length})</summary>
    <ol className="task-history" aria-label={`History for ${task.title}`}>
      {task.history.map((entry, index) => <li key={`${entry._id || entry.action}-${index}`}>
        <span>{actionLabel(entry.action)}</span><span>{entry.actor?.name || 'A teammate'}</span>
        <time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>
        {entry.reason && <p className="rejection-reason">{entry.action === 'rejected' ? 'Requested changes' : 'Note'}: {entry.reason}</p>}
        {entry.action === 'rejected' && entry.proof && (entry.proof.link || entry.proof.note) && <div className="proof-display past-proof">
          <strong>Rejected submission</strong>
          {entry.proof.link && <a href={entry.proof.link} target="_blank" rel="noreferrer">View proof ↗</a>}
          {entry.proof.note && <p>{entry.proof.note}</p>}
        </div>}
      </li>)}
    </ol>
  </details>;
}

function EditForm({ task, pending, onSave, onCancel }) {
  return <form className="edit-form" onSubmit={(event) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    onSave({
      title: values.get('title'), weight: Number(values.get('weight')),
      description: values.get('description'), dueDate: values.get('dueDate') || null,
    });
  }}>
    <label>Title<input name="title" required maxLength="160" defaultValue={task.title} /></label>
    <label>Points<select name="weight" defaultValue={String(task.weight)}><option value="1">1 point</option><option value="2">2 points</option><option value="3">3 points</option></select></label>
    <label>Due date<input name="dueDate" type="date" defaultValue={toDateInput(task.dueDate)} /></label>
    <label className="wide">Description<textarea name="description" rows="2" maxLength="2000" defaultValue={task.description} /></label>
    <div className="row-actions wide"><button className="primary compact" disabled={pending}>{pending ? 'Saving…' : 'Save changes'}</button><button type="button" className="quiet" onClick={onCancel}>Cancel</button></div>
  </form>;
}

function TaskItem({ task, user, groupInfo, pending, run, groupId }) {
  const [editing, setEditing] = useState(false);
  const claimantId = idOf(task.claimedBy);
  const isClaimant = claimantId === user.id;
  const isOwner = groupInfo.ownerId === user.id;
  const canManage = isOwner || taskCreatorId(task) === user.id;
  const approvals = task.approvals || [];
  const hasApproved = approvals.some((approver) => idOf(approver) === user.id);
  const required = groupInfo.approvalsRequired;
  const path = `/groups/${groupId}/tasks/${task._id}`;
  const canEdit = canManage && task.status !== 'approved' && (task.status !== 'submitted' || isOwner);
  const canDelete = canManage && task.status !== 'approved';
  const overdue = isOverdue(task.dueDate, task.status);

  return <article className="task-item">
    <div className="task-main">
      <div className="task-title-row"><h4>{task.title}</h4><span className={`weight weight-${task.weight}`}>{pluralize(task.weight, 'pt')}</span></div>
      {task.description && <p className="task-description">{task.description}</p>}
      <div className="task-meta">
        <span className={`status status-${task.status}`}>{statusLabel(task.status)}</span>
        {task.claimedBy?.name && <span>Claimed by {isClaimant ? 'you' : task.claimedBy.name}</span>}
        {task.dueDate && <span className={overdue ? 'overdue' : ''}>{overdue ? 'Overdue · ' : 'Due '}{formatDue(task.dueDate)}</span>}
        {task.status === 'submitted' && <span>Approvals {approvals.length}/{required}</span>}
        {task.status === 'approved' && approvals.length > 0 && <span>Approved by {approvals.map((a) => a.name).join(', ')}</span>}
      </div>
      {task.proof && (task.proof.link || task.proof.note) && <div className="proof-display">{task.proof.link && <a href={task.proof.link} target="_blank" rel="noreferrer">View submitted proof ↗</a>}{task.proof.note && <p>{task.proof.note}</p>}</div>}
      <HistoryList task={task} />

      {editing ? <EditForm task={task} pending={pending} onCancel={() => setEditing(false)} onSave={async (body) => {
        if (await run(task._id, () => call(path, { method: 'PATCH', body: json(body) }))) setEditing(false);
      }} /> : <>
        {task.status === 'available' && <button className="secondary task-action" disabled={pending} onClick={() => run(task._id, () => call(`${path}/claim`, { method: 'POST' }))}>{pending ? 'Claiming…' : 'Claim task'} <span>↗</span></button>}
        {task.status === 'claimed' && isClaimant && <form className="proof-form" onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const values = new FormData(form);
          if (await run(task._id, () => call(`${path}/proof`, { method: 'POST', body: json({ link: values.get('link'), note: values.get('note') }) }))) form.reset();
        }}><label>Proof link <input name="link" type="url" maxLength="2048" placeholder="https://…" /></label><label>What did you contribute? <textarea name="note" maxLength="2000" rows="2" placeholder="A short note about your work" /></label><button className="primary" disabled={pending}>{pending ? 'Sending…' : 'Submit for review'} <span>↗</span></button></form>}
        {task.status === 'submitted' && !isClaimant && !hasApproved && <div className="review-actions"><button className="approve-button" disabled={pending} onClick={() => run(task._id, () => call(`${path}/review`, { method: 'POST', body: json({ decision: 'approve' }) }))}>{pending ? 'Saving…' : 'Approve work'}</button><form onSubmit={async (event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const reason = new FormData(form).get('reason');
          if (await run(task._id, () => call(`${path}/review`, { method: 'POST', body: json({ decision: 'reject', reason }) }))) form.reset();
        }}><label className="sr-only" htmlFor={`reason-${task._id}`}>Reason for requesting changes</label><input id={`reason-${task._id}`} name="reason" required maxLength="1000" placeholder="Reason for changes" /><button className="reject-button" disabled={pending}>Request changes</button></form></div>}
        {task.status === 'submitted' && !isClaimant && hasApproved && <p className="pending-note">You approved this. Waiting for {pluralize(required - approvals.length, 'more approval')}.</p>}
        {task.status === 'submitted' && isClaimant && <p className="pending-note">Your proof is waiting for {pluralize(Math.max(required - approvals.length, 1), 'teammate review')}.</p>}
        {task.status === 'approved' && <p className="approved-note">Approved · {pluralize(task.weight, 'point')} added to the score</p>}
        <div className="row-actions task-tools">
          {task.status === 'claimed' && (isClaimant || isOwner) && <button className="link-btn" disabled={pending} onClick={() => {
            const reason = isClaimant ? '' : (window.prompt('Why are you releasing this task? (optional)') ?? null);
            if (reason === null) return;
            run(task._id, () => call(`${path}/unclaim`, { method: 'POST', body: json({ reason }) }));
          }}>{isClaimant ? 'Release task' : 'Release (owner)'}</button>}
          {canEdit && <button className="link-btn" disabled={pending} onClick={() => setEditing(true)}>Edit</button>}
          {canDelete && <button className="link-btn danger" disabled={pending} onClick={() => { if (window.confirm(`Delete "${task.title}"? This cannot be undone.`)) run(task._id, () => call(path, { method: 'DELETE' })); }}>Delete</button>}
        </div>
      </>}
    </div>
  </article>;
}

function SettingsPanel({ group, groupInfo, members, user, run, busy, onLeft, onGroupChanged }) {
  const isOwner = groupInfo.ownerId === user.id;
  const others = members.filter((member) => member.userId !== user.id);
  const base = `/groups/${group._id}`;
  const after = async () => { await onGroupChanged(); };

  if (!isOwner) {
    return <div className="settings-panel">
      <p className="muted small">Leaving hands any task you are working on back to the board.</p>
      <button className="reject-button" disabled={Boolean(busy.leave)} onClick={() => { if (window.confirm(`Leave "${group.name}"?`)) run('leave', async () => { await call(`${base}/leave`, { method: 'POST' }); await onLeft(); }); }}>Leave group</button>
    </div>;
  }
  return <div className="settings-panel">
    <form className="settings-form" onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      run('settings', async () => { await call(base, { method: 'PATCH', body: json({ name: values.get('name'), approvalsRequired: Number(values.get('approvalsRequired')) }) }); await after(); });
    }}>
      <label>Group name<input name="name" required maxLength="100" defaultValue={group.name} key={group.name} /></label>
      <label>Approvals needed per task<select name="approvalsRequired" defaultValue={String(groupInfo.approvalsRequired)} key={groupInfo.approvalsRequired}><option value="1">1 teammate</option><option value="2">2 teammates</option><option value="3">3 teammates</option></select></label>
      <button className="primary compact" disabled={Boolean(busy.settings)}>Save settings</button>
    </form>
    <div className="row-actions">
      <button className="secondary compact" disabled={Boolean(busy.invite)} onClick={() => { if (window.confirm('Generate a new invite code? The old one stops working.')) run('invite', async () => { await call(`${base}/invite/regenerate`, { method: 'POST' }); await after(); }); }}>New invite code</button>
    </div>
    <h4>Members</h4>
    <ul className="member-list">
      {members.map((member) => <li key={member.userId}><span>{member.name}{member.userId === user.id ? ' (you, owner)' : member.userId === groupInfo.ownerId ? ' (owner)' : ''}</span>
        {member.userId !== user.id && <span className="row-actions">
          <button className="link-btn" disabled={Boolean(busy[`own-${member.userId}`])} onClick={() => { if (window.confirm(`Make ${member.name} the owner? You will lose owner rights.`)) run(`own-${member.userId}`, async () => { await call(base, { method: 'PATCH', body: json({ ownerId: member.userId }) }); await after(); }); }}>Make owner</button>
          <button className="link-btn danger" disabled={Boolean(busy[`rm-${member.userId}`])} onClick={() => { if (window.confirm(`Remove ${member.name} from the group?`)) run(`rm-${member.userId}`, async () => { await call(`${base}/members/${member.userId}`, { method: 'DELETE' }); }); }}>Remove</button>
        </span>}
      </li>)}
    </ul>
    {others.length === 0 && <p className="muted small">Invite teammates with the code above.</p>}
    <button className="reject-button" disabled={Boolean(busy.delete)} onClick={() => { if (window.confirm(`Delete "${group.name}" and all of its tasks? This cannot be undone.`)) run('delete', async () => { await call(base, { method: 'DELETE' }); await onLeft(); }); }}>Delete group</button>
  </div>;
}

export default function GroupTasks({ group, user, onError, onGroupChanged, onLeft }) {
  const [data, setData] = useState(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [filtering, setFiltering] = useState(false);
  const [busy, setBusy] = useState({});
  const [filters, setFilters] = useState({ status: '', assignee: '', awaitingMyReview: false });
  const [page, setPage] = useState(1);
  const [showSettings, setShowSettings] = useState(false);
  const [activity, setActivity] = useState(null);
  const [copied, setCopied] = useState(false);
  const requestId = useRef(0);
  const activityOpen = useRef(false);

  const loadActivity = useCallback(async () => {
    try { setActivity((await call(`/groups/${group._id}/activity?limit=30`)).activity); } catch (err) { onError(err.message); }
  }, [group._id, onError]);

  const load = useCallback(async ({ silent }) => {
    const id = ++requestId.current;
    if (!silent) setFiltering(true);
    try {
      const result = await call(`/groups/${group._id}/tasks?${buildTaskQuery({ ...filters, page, limit: PAGE_SIZE })}`);
      if (id !== requestId.current) return; // a newer request superseded this one
      setData(result);
      if (!silent) onError('');
    } catch (err) {
      if (id === requestId.current && !silent) onError(err.message);
    } finally {
      if (id === requestId.current) { setFiltering(false); setInitialLoading(false); }
    }
  }, [group._id, filters, page, onError]);

  useEffect(() => { load({ silent: false }); }, [load]);
  useEffect(() => () => { requestId.current = -1; }, []);

  // Pick up teammates' changes: poll while visible and refresh when the tab regains focus.
  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.hidden) return;
      load({ silent: true });
      if (activityOpen.current) loadActivity();
    };
    const timer = setInterval(refreshIfVisible, POLL_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('focus', refreshIfVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refreshIfVisible); window.removeEventListener('focus', refreshIfVisible); };
  }, [load, loadActivity]);

  // Deleting the last task on a page should not strand the user on an empty page.
  useEffect(() => { if (data && page > data.pages) setPage(data.pages); }, [data, page]);

  // Runs an action with per-key busy state, then refreshes without blanking the board.
  const run = useCallback(async (key, action) => {
    setBusy((current) => ({ ...current, [key]: true }));
    onError('');
    let ok = false;
    try {
      await action();
      ok = true;
    } catch (err) {
      if (err.status !== 401) onError(err.message);
    } finally {
      await load({ silent: true });
      if (activityOpen.current) await loadActivity();
      setBusy((current) => { const next = { ...current }; delete next[key]; return next; });
    }
    return ok;
  }, [load, loadActivity, onError]);

  function changeFilter(next) {
    setPage(1);
    setFilters((current) => ({ ...current, ...next }));
  }

  async function addTask(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const ok = await run('add', () => call(`/groups/${group._id}/tasks`, {
      method: 'POST',
      body: json({ title: values.get('title'), weight: Number(values.get('weight')), description: values.get('description'), dueDate: values.get('dueDate') || null }),
    }));
    if (ok) form.reset();
  }

  async function toggleActivity() {
    if (activity) { setActivity(null); activityOpen.current = false; return; }
    activityOpen.current = true;
    await loadActivity();
  }

  async function copyInvite() {
    try { await navigator.clipboard.writeText(group.inviteCode); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { onError('Could not copy. Select the code and copy it manually.'); }
  }

  const tasks = data?.tasks || [];
  const groupInfo = data?.group || { ownerId: String(group.createdBy), approvalsRequired: group.approvalsRequired ?? 1 };
  const filtered = Boolean(filters.status || filters.assignee || filters.awaitingMyReview);
  const scores = (data?.scores || []).slice().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  return <div className="task-workspace">
    <div className="task-heading"><div><p className="step">GROUP TASKS</p><h2>{group.name}</h2><p className="muted">Claim a task, show your work, and get {pluralize(groupInfo.approvalsRequired, 'teammate')}’s review.</p></div>
      <div className="heading-actions"><span className="invite-pill">INVITE <strong>{group.inviteCode}</strong><button type="button" className="link-btn" onClick={copyInvite}>{copied ? 'Copied' : 'Copy'}</button></span>
        <button type="button" className="quiet" aria-expanded={showSettings} onClick={() => setShowSettings((v) => !v)}>{showSettings ? 'Hide settings' : 'Group settings'}</button></div></div>
    {showSettings && data && <section className="card settings-card"><SettingsPanel group={group} groupInfo={groupInfo} members={data.scores} user={user} run={run} busy={busy} onGroupChanged={onGroupChanged} onLeft={onLeft} /></section>}
    <div className="task-layout">
      <section className="card task-board" aria-busy={filtering}>
        <div className="task-board-head"><div><p className="step">THE BOARD</p><h3>Tasks <span>{data ? data.total : 0}</span></h3></div>
          <form className="task-create" onSubmit={addTask}>
            <label className="sr-only" htmlFor="task-title">Task title</label><input id="task-title" name="title" required maxLength="160" placeholder="Add a task to the board" />
            <label className="sr-only" htmlFor="task-weight">Task weight</label><select id="task-weight" name="weight" defaultValue="1" aria-label="Task weight"><option value="1">1 point</option><option value="2">2 points</option><option value="3">3 points</option></select>
            <label className="sr-only" htmlFor="task-due">Due date</label><input id="task-due" name="dueDate" type="date" className="due-input" aria-label="Due date (optional)" />
            <label className="sr-only" htmlFor="task-desc">Description</label><input id="task-desc" name="description" maxLength="2000" className="desc-input" placeholder="Description (optional)" />
            <button className="primary" disabled={Boolean(busy.add)}>{busy.add ? 'Adding…' : 'Add task'} <span>↗</span></button>
          </form></div>
        <div className="filters" role="group" aria-label="Filter tasks">
          <select aria-label="Filter by status" value={filters.status} onChange={(e) => changeFilter({ status: e.target.value, awaitingMyReview: false })}><option value="">All statuses</option><option value="available">Open</option><option value="claimed">In progress</option><option value="submitted">Needs review</option><option value="approved">Approved</option></select>
          <select aria-label="Filter by assignee" value={filters.assignee} onChange={(e) => changeFilter({ assignee: e.target.value })}><option value="">Anyone</option><option value="me">Claimed by me</option><option value="none">Unclaimed</option>{data?.scores.filter((m) => m.userId !== user.id).map((m) => <option key={m.userId} value={m.userId}>{m.name}</option>)}</select>
          <button type="button" className={`chip ${filters.awaitingMyReview ? 'on' : ''}`} aria-pressed={filters.awaitingMyReview} onClick={() => changeFilter({ awaitingMyReview: !filters.awaitingMyReview, status: '' })}>Needs my review{data?.reviewQueue > 0 && <b className="badge">{data.reviewQueue}</b>}</button>
          {filtered && <button type="button" className="link-btn" onClick={() => changeFilter({ status: '', assignee: '', awaitingMyReview: false })}>Clear filters</button>}
        </div>
        {initialLoading ? <div className="task-state" role="status">Loading your group tasks…</div>
          : tasks.length === 0 ? <div className="task-state"><span>✳</span><p>{filtered ? 'No tasks match these filters.' : 'No tasks yet. Add the first piece of work for your team.'}</p></div>
          : <div className={`task-list ${filtering ? 'is-refreshing' : ''}`}>{tasks.map((task) => <TaskItem key={task._id} task={task} user={user} groupInfo={groupInfo} pending={Boolean(busy[task._id])} run={run} groupId={group._id} />)}</div>}
        {data && data.pages > 1 && <nav className="pager" aria-label="Task pages"><button className="quiet" disabled={page <= 1} onClick={() => setPage(page - 1)}>← Previous</button><span>Page {page} of {data.pages}</span><button className="quiet" disabled={page >= data.pages} onClick={() => setPage(page + 1)}>Next →</button></nav>}
      </section>
      <aside className="side-column">
        <section className="card score-card"><p className="step">APPROVED WORK</p><h3>Team score</h3><p className="muted">Points from approved tasks.</p>
          {initialLoading ? <div className="score-loading">Loading scores…</div> : !scores.length ? <div className="score-empty">Scores appear when teammates join.</div> : <ol className="score-list">{scores.map((score) => <li key={score.userId}><span className="score-avatar">{score.name.charAt(0).toUpperCase()}</span><span className="score-name">{score.name}{score.userId === user.id ? ' (you)' : ''}<small>{pluralize(score.completed, 'task')} · {score.share}% of points</small><i className="share-bar"><i style={{ width: `${score.share}%` }} /></i></span><strong>{score.score}</strong></li>)}</ol>}
          {data && <div className="counts">{['available', 'claimed', 'submitted', 'approved'].map((key) => <span key={key}>{statusLabel(key)} <b>{data.counts[key]}</b></span>)}</div>}
          <div className="export-links"><a href={`${API}/groups/${group._id}/export.csv?view=scores`}>Export scores (CSV)</a><a href={`${API}/groups/${group._id}/export.csv?view=tasks`}>Export tasks (CSV)</a></div>
        </section>
        <section className="card activity-card"><button type="button" className="link-btn" aria-expanded={Boolean(activity)} onClick={toggleActivity}>{activity ? 'Hide recent activity' : 'Show recent activity'}</button>
          {activity && (activity.length === 0 ? <p className="muted small">Nothing yet.</p> : <ul className="activity-list">{activity.map((entry) => <li key={entry._id}><strong>{entry.actorName}</strong> {actionLabel(entry.action)} <em>{entry.taskTitle}</em><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time></li>)}</ul>)}
        </section>
      </aside>
    </div>
  </div>;
}
