import { useEffect, useMemo, useState } from 'react';

const API = import.meta.env.PROD
  ? '/api'
  : import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

async function call(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    credentials: 'include',
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function GroupTasks({ group, user, onError }) {
  const [data, setData] = useState({ tasks: [], scores: [] });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState('');

  async function refresh() {
    setLoading(true);
    try {
      setData(await call(`/groups/${group._id}/tasks`));
      onError('');
    } catch (err) {
      onError(err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let mounted = true;
    call(`/groups/${group._id}/tasks`).then((result) => {
      if (mounted) { setData(result); onError(''); }
    }).catch((err) => {
      if (mounted) onError(err.message);
    }).finally(() => {
      if (mounted) setLoading(false);
    });
    return () => { mounted = false; };
  }, [group._id]);

  async function run(key, action) {
    setBusy(key);
    onError('');
    try {
      await action();
      await refresh();
    } catch (err) {
      onError(err.message);
    } finally {
      setBusy('');
    }
  }

  async function addTask(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run('add', async () => {
      await call(`/groups/${group._id}/tasks`, {
        method: 'POST',
        body: JSON.stringify({ title: values.get('title'), weight: Number(values.get('weight')) }),
      });
      form.reset();
    });
  }

  async function submitProof(event, task) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    await run(task._id, async () => {
      await call(`/groups/${group._id}/tasks/${task._id}/proof`, {
        method: 'POST',
        body: JSON.stringify({ link: values.get('link'), note: values.get('note') }),
      });
      form.reset();
    });
  }

  async function review(task, decision, reason = '') {
    await run(task._id, () => call(`/groups/${group._id}/tasks/${task._id}/review`, {
      method: 'POST', body: JSON.stringify({ decision, reason }),
    }));
  }

  const tasks = useMemo(() => data.tasks || [], [data.tasks]);

  return <div className="task-workspace">
    <div className="task-heading"><div><p className="step">GROUP TASKS</p><h2>{group.name}</h2><p className="muted">Claim a task, show your work, and get a teammate’s review.</p></div><span className="invite-pill">INVITE <strong>{group.inviteCode}</strong></span></div>
    <div className="task-layout">
      <section className="card task-board">
        <div className="task-board-head"><div><p className="step">THE BOARD</p><h3>Tasks <span>{tasks.length}</span></h3></div><form className="task-create" onSubmit={addTask}>
          <label className="sr-only" htmlFor="task-title">Task title</label><input id="task-title" name="title" required maxLength="160" placeholder="Add a task to the board" />
          <label className="sr-only" htmlFor="task-weight">Task weight</label><select id="task-weight" name="weight" defaultValue="1" aria-label="Task weight"><option value="1">1 point</option><option value="2">2 points</option><option value="3">3 points</option></select>
          <button className="primary" disabled={busy === 'add'}>{busy === 'add' ? 'Adding…' : 'Add task'} <span>↗</span></button>
        </form></div>
        {loading ? <div className="task-state" role="status">Loading your group tasks…</div> : tasks.length === 0 ? <div className="task-state"><span>✳</span><p>No tasks yet. Add the first piece of work for your team.</p></div> : <div className="task-list">{tasks.map((task) => {
          const claimantId = task.claimedBy?._id || task.claimedBy;
          const isClaimant = String(claimantId || '') === String(user.id);
          const pending = busy === task._id;
          return <article className="task-item" key={task._id}>
            <div className="task-main"><div className="task-title-row"><h4>{task.title}</h4><span className={`weight weight-${task.weight}`}>{task.weight} pt{task.weight > 1 ? 's' : ''}</span></div>
              <div className="task-meta"><span className={`status status-${task.status}`}>{task.status === 'available' ? 'Open' : task.status === 'submitted' ? 'Needs review' : task.status}</span>{task.claimedBy?.name && <span>Claimed by {isClaimant ? 'you' : task.claimedBy.name}</span>}{task.reviewer?.name && <span>Reviewed by {task.reviewer.name}</span>}</div>
              {task.proof && <div className="proof-display">{task.proof.link && <a href={task.proof.link} target="_blank" rel="noreferrer">View submitted proof ↗</a>}{task.proof.note && <p>{task.proof.note}</p>}</div>}
              {task.history?.length > 0 && <ol className="task-history" aria-label={`History for ${task.title}`}>{task.history.map((entry, index) => <li key={`${entry._id || entry.action}-${index}`}><span>{entry.action.replaceAll('_', ' ')}</span><span>{entry.actor?.name || 'A teammate'}</span><time dateTime={entry.createdAt}>{new Date(entry.createdAt).toLocaleString()}</time>{entry.reason && <p className="rejection-reason">Requested changes: {entry.reason}</p>}</li>)}</ol>}
              {task.status === 'available' && <button className="secondary task-action" disabled={pending} onClick={() => run(task._id, () => call(`/groups/${group._id}/tasks/${task._id}/claim`, { method: 'POST' }))}>{pending ? 'Claiming…' : 'Claim task'} <span>↗</span></button>}
              {task.status === 'claimed' && isClaimant && <form className="proof-form" onSubmit={(event) => submitProof(event, task)}><label>Proof link <input name="link" type="url" maxLength="2048" placeholder="https://…" /></label><label>What did you contribute? <textarea name="note" maxLength="2000" rows="2" placeholder="A short note about your work" /></label><button className="primary" disabled={pending}>{pending ? 'Sending…' : 'Submit for review'} <span>↗</span></button></form>}
              {task.status === 'submitted' && !isClaimant && <div className="review-actions"><button className="approve-button" disabled={pending} onClick={() => review(task, 'approve')}>{pending ? 'Saving…' : 'Approve work'}</button><form onSubmit={(event) => { event.preventDefault(); const reason = new FormData(event.currentTarget).get('reason'); review(task, 'reject', reason); }}><label className="sr-only" htmlFor={`reason-${task._id}`}>Reason for requesting changes</label><input id={`reason-${task._id}`} name="reason" required maxLength="1000" placeholder="Reason for changes" /><button className="reject-button" disabled={pending}>Request changes</button></form></div>}
              {task.status === 'submitted' && isClaimant && <p className="pending-note">Your proof is waiting for a teammate’s review.</p>}
              {task.status === 'approved' && <p className="approved-note">Approved · {task.weight} point{task.weight > 1 ? 's' : ''} added to the score</p>}
            </div>
          </article>;
        })}</div>}
      </section>
      <aside className="card score-card"><p className="step">APPROVED WORK</p><h3>Team score</h3><p className="muted">Points from approved tasks.</p>{loading ? <div className="score-loading">Loading scores…</div> : !data.scores?.length ? <div className="score-empty">Scores appear when teammates join.</div> : <ol className="score-list">{data.scores.slice().sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).map((score) => <li key={score.userId}><span className="score-avatar">{score.name.charAt(0).toUpperCase()}</span><span className="score-name">{score.name}{String(score.userId) === String(user.id) ? ' (you)' : ''}</span><strong>{score.score}</strong></li>)}</ol>}</aside>
    </div>
  </div>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupLoadingError, setGroupLoadingError] = useState('');
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let mounted = true;
    call('/auth/me').then((data) => {
      if (mounted) setUser(data.user);
    }).catch(() => {
      if (mounted) setUser(null);
    }).finally(() => {
      if (mounted) setSessionLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  async function refreshGroups() {
    setGroupsLoading(true);
    try {
      const data = await call('/groups');
      setGroups(data.groups);
      setSelectedGroupId((current) => current && data.groups.some((group) => group._id === current) ? current : data.groups[0]?._id || '');
      setGroupLoadingError('');
    } catch (err) {
      setGroupLoadingError(err.message);
    } finally {
      setGroupsLoading(false);
    }
  }

  useEffect(() => {
    if (user) refreshGroups();
  }, [user]);

  async function submitAuth(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const data = await call(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(body) });
      setUser(data.user);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function createGroup(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const form = event.currentTarget;
    const name = new FormData(form).get('name');
    try { await call('/groups', { method: 'POST', body: JSON.stringify({ name }) }); form.reset(); await refreshGroups(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function joinGroup(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const form = event.currentTarget;
    const inviteCode = new FormData(form).get('inviteCode');
    try { await call('/groups/join', { method: 'POST', body: JSON.stringify({ inviteCode }) }); form.reset(); await refreshGroups(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function logout() {
    setError(''); setBusy(true);
    try { await call('/auth/logout', { method: 'POST' }); setUser(null); setGroups([]); setSelectedGroupId(''); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const selectedGroup = groups.find((group) => group._id === selectedGroupId);

  return <main className="shell">
    <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">r</span> receipts</a><span className="tagline">Group work, made visible.</span></header>
    {sessionLoading ? <section className="auth-layout"><div className="card auth-card" role="status">Restoring your session…</div></section> : !user ? <section className="auth-layout">
      <div className="intro"><p className="eyebrow">MAKE EVERY EFFORT COUNT</p><h1>Good work deserves<br /><em>a clear record.</em></h1><p>Bring your project team together and keep everyone’s contribution in view.</p><div className="orbit"><span>plan</span><i>✳</i><span>build</span><span>share</span></div></div>
      <form className="card auth-card" onSubmit={submitAuth}>
        <div className="card-top"><span className="step">01 / ACCOUNT</span><span className="spark">✳</span></div>
        <h2>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h2><p className="muted">{mode === 'login' ? 'Pick up where your team left off.' : 'Start tracking the work you do together.'}</p>
        {mode === 'register' && <label>Your name<input name="name" autoComplete="name" required minLength="1" maxLength="80" placeholder="Alex Morgan" /></label>}
        <label>Email address<input name="email" type="email" autoComplete="email" required maxLength="254" placeholder="you@university.edu" /></label>
        <label>Password<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength="8" maxLength="72" placeholder="At least 8 characters" /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'} <span>↗</span></button>
        <p className="switch">{mode === 'login' ? 'New to Receipts?' : 'Already have an account?'} <button type="button" onClick={() => { setError(''); setMode(mode === 'login' ? 'register' : 'login'); }}>{mode === 'login' ? 'Create an account' : 'Log in'}</button></p>
        <p className="privacy">Your account is private to your team.</p>
      </form>
    </section> : <section className="workspace">
      <div className="welcome"><div><p className="eyebrow">YOUR PROJECT SPACE</p><h1>Hello, {user.name.split(' ')[0]}<em>.</em></h1><p className="muted">A good team knows what everyone brings.</p></div><button className="quiet" disabled={busy} onClick={logout}>Log out ↗</button></div>
      <div className="dashboard-grid"><section className="card group-list"><div className="card-top"><span className="step">YOUR GROUPS</span><span className="spark">✳</span></div><h2>Work in progress</h2>
        {groupsLoading ? <div className="empty" role="status">Loading your groups…</div> : groupLoadingError ? <div className="error" role="alert">{groupLoadingError} <button className="inline-button" onClick={refreshGroups}>Try again</button></div> : groups.length ? <div className="groups">{groups.map((group) => <button className={`group group-select ${selectedGroupId === group._id ? 'selected' : ''}`} key={group._id} onClick={() => { setSelectedGroupId(group._id); setError(''); }} aria-pressed={selectedGroupId === group._id}><span className="group-icon">✳</span><span className="group-info"><strong>{group.name}</strong><small>{group.members.length} {group.members.length === 1 ? 'member' : 'members'} · Invite {group.inviteCode}</small></span><span className="group-arrow">↗</span></button>)}</div> : <div className="empty"><span>✳</span><p>No groups yet. Create one or join with a teammate’s invite.</p></div>}</section>
        <aside className="side-forms"><form className="card mini-card" onSubmit={createGroup}><span className="step">START A TEAM</span><h2>Create a group</h2><p className="muted">Give your project a home base.</p><label>Group name<input name="name" required maxLength="100" placeholder="e.g. Biology Lab Team" /></label><button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Create group'} <span>↗</span></button></form><form className="card mini-card join-card" onSubmit={joinGroup}><span className="step">JOIN A TEAM</span><h2>Have an invite?</h2><p className="muted">Enter the code from a teammate.</p><label>Invite code<input name="inviteCode" required maxLength="8" pattern="[A-Za-z0-9]{8}" placeholder="A1B2C3D4" /></label><button className="secondary" disabled={busy}>{busy ? 'Please wait…' : 'Join group'} <span>↗</span></button></form></aside></div>
      {error && <p className="error" role="alert">{error}</p>}
      {selectedGroup ? <GroupTasks key={selectedGroup._id} group={selectedGroup} user={user} onError={setError} /> : !groupsLoading && groups.length > 0 ? <p className="muted group-hint">Choose a group to see its work.</p> : null}
    </section>}
    <footer><span>RECEIPTS © 2026</span><span>GOOD WORK, MADE VISIBLE.</span></footer>
  </main>;
}
