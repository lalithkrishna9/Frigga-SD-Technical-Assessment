import { useCallback, useEffect, useState } from 'react';
import { call, json, setUnauthorizedHandler } from './api.js';
import CopyCode from './CopyCode.jsx';
import GroupTasks from './GroupTasks.jsx';
import { parseResetToken, pluralize } from './utils.js';

const AUTH_COPY = {
  login: { title: 'Welcome back', sub: 'Pick up where your team left off.', cta: 'Log in' },
  register: { title: 'Create your account', sub: 'Start tracking the work you do together.', cta: 'Create account' },
  forgot: { title: 'Reset your password', sub: 'We will email you a link to choose a new one.', cta: 'Send reset link' },
  reset: { title: 'Choose a new password', sub: 'Your reset link is valid for one hour.', cta: 'Update password' },
};

function AccountPanel({ onNotice, onError, onLoggedOutEverywhere }) {
  const [busy, setBusy] = useState(false);
  async function changePassword(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    setBusy(true); onError(''); onNotice('');
    try {
      await call('/auth/password', { method: 'POST', body: json({ currentPassword: values.get('currentPassword'), newPassword: values.get('newPassword') }) });
      form.reset();
      onNotice('Password updated. Your other sessions were signed out.');
    } catch (err) { onError(err.message); } finally { setBusy(false); }
  }
  async function logoutEverywhere() {
    if (!window.confirm('Sign out of every device, including this one?')) return;
    setBusy(true);
    try { await call('/auth/logout-all', { method: 'POST' }); onLoggedOutEverywhere(); } catch (err) { onError(err.message); setBusy(false); }
  }
  return <section className="card account-card">
    <form onSubmit={changePassword}>
      <span className="step">ACCOUNT</span><h2>Change password</h2>
      <label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength="288" /></label>
      <label>New password<input name="newPassword" type="password" autoComplete="new-password" required minLength="8" maxLength="72" placeholder="At least 8 characters" /></label>
      <div className="row-actions"><button className="primary compact" disabled={busy}>{busy ? 'Please wait…' : 'Update password'}</button><button type="button" className="quiet" disabled={busy} onClick={logoutEverywhere}>Log out everywhere</button></div>
    </form>
  </section>;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [groups, setGroups] = useState([]);
  const [selectedGroupId, setSelectedGroupId] = useState('');
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [groupLoadingError, setGroupLoadingError] = useState('');
  const [mode, setMode] = useState('login');
  const [resetToken, setResetToken] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [showAccount, setShowAccount] = useState(false);

  const resetSession = useCallback(() => {
    setUser(null); setGroups([]); setSelectedGroupId(''); setShowAccount(false);
  }, []);

  // A 401 on an authenticated request means the session ended: return to the login screen.
  useEffect(() => {
    setUnauthorizedHandler(() => {
      resetSession();
      setMode('login');
      setNotice('');
      setError('Your session expired. Please log in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [resetSession]);

  // A password-reset email links to "/#reset=<token>".
  useEffect(() => {
    const token = parseResetToken(window.location.hash);
    if (token) {
      setResetToken(token);
      setMode('reset');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    call('/auth/me', { skipUnauthorized: true }).then((data) => {
      if (mounted) setUser(data.user);
    }).catch(() => {
      if (mounted) setUser(null);
    }).finally(() => {
      if (mounted) setSessionLoading(false);
    });
    return () => { mounted = false; };
  }, []);

  const refreshGroups = useCallback(async () => {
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
  }, []);

  useEffect(() => {
    if (user) refreshGroups();
  }, [user, refreshGroups]);

  function switchMode(next) {
    setError(''); setNotice(''); setMode(next);
  }

  async function submitAuth(event) {
    event.preventDefault(); setError(''); setNotice(''); setBusy(true);
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      if (mode === 'forgot') {
        const data = await call('/auth/forgot-password', { method: 'POST', body: json(body), skipUnauthorized: true });
        setNotice(data.message);
      } else if (mode === 'reset') {
        const data = await call('/auth/reset-password', { method: 'POST', body: json({ token: resetToken, password: body.password }), skipUnauthorized: true });
        setResetToken('');
        setUser(data.user);
      } else {
        const data = await call(`/auth/${mode}`, { method: 'POST', body: json(body), skipUnauthorized: true });
        setUser(data.user);
      }
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function createGroup(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const form = event.currentTarget;
    const name = new FormData(form).get('name');
    try { await call('/groups', { method: 'POST', body: json({ name }) }); form.reset(); await refreshGroups(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function joinGroup(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const form = event.currentTarget;
    const inviteCode = new FormData(form).get('inviteCode');
    try {
      const data = await call('/groups/join', { method: 'POST', body: json({ inviteCode }) });
      form.reset();
      await refreshGroups();
      setSelectedGroupId(data.group._id);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function logout() {
    setError(''); setBusy(true);
    try { await call('/auth/logout', { method: 'POST' }); resetSession(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const selectedGroup = groups.find((group) => group._id === selectedGroupId);
  const copy = AUTH_COPY[mode];

  return <main className="shell">
    <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">t</span> taskmaster</a><span className="tagline">Group work, made visible.</span></header>
    {sessionLoading ? <section className="auth-layout"><div className="card auth-card" role="status">Restoring your session…</div></section> : !user ? <section className="auth-layout view-enter">
      <div className="intro"><p className="eyebrow">MAKE EVERY EFFORT COUNT</p><h1>Good work deserves<br /><em>a clear record.</em></h1><p>Bring your project team together and keep everyone’s contribution in view.</p><div className="orbit"><span>plan</span><i>✳</i><span>build</span><span>share</span></div></div>
      <form className="card auth-card" onSubmit={submitAuth} key={mode}>
        <div className="card-top"><span className="step">01 / ACCOUNT</span><span className="spark">✳</span></div>
        <h2>{copy.title}</h2><p className="muted">{copy.sub}</p>
        {mode === 'register' && <label>Your name<input name="name" autoComplete="name" required minLength="1" maxLength="80" placeholder="Alex Morgan" /></label>}
        {mode !== 'reset' && <label>Email address<input name="email" type="email" autoComplete="email" required maxLength="254" placeholder="you@university.edu" /></label>}
        {mode !== 'forgot' && <label>{mode === 'reset' ? 'New password' : 'Password'}<input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength="8" maxLength="72" placeholder="At least 8 characters" /></label>}
        {error && <p className="error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : copy.cta} <span>↗</span></button>
        {mode === 'login' && <p className="switch"><button type="button" onClick={() => switchMode('forgot')}>Forgot your password?</button></p>}
        <p className="switch">{mode === 'login' ? 'New to TaskMaster?' : mode === 'register' ? 'Already have an account?' : 'Remembered it?'} <button type="button" onClick={() => switchMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Create an account' : 'Log in'}</button></p>
        <p className="privacy">Your account is private to your team.</p>
      </form>
    </section> : <section className="workspace view-enter">
      <div className="welcome"><div><p className="eyebrow">YOUR PROJECT SPACE</p><h1>Hello, {user.name.split(' ')[0]}<em>.</em></h1><p className="muted">A good team knows what everyone brings.</p></div>
        <div className="row-actions"><button className="quiet" aria-expanded={showAccount} onClick={() => setShowAccount((v) => !v)}>Account</button><button className="quiet" disabled={busy} onClick={logout}>Log out ↗</button></div></div>
      {showAccount && <AccountPanel onNotice={setNotice} onError={setError} onLoggedOutEverywhere={() => { resetSession(); setMode('login'); setNotice('You were signed out everywhere.'); }} />}
      <div className="dashboard-grid"><section className="card group-list"><div className="card-top"><span className="step">YOUR GROUPS</span><span className="spark">✳</span></div><h2>Work in progress</h2>
        {groupsLoading && groups.length === 0 ? <div className="empty" role="status">Loading your groups…</div> : groupLoadingError ? <div className="error" role="alert">{groupLoadingError} <button className="inline-button" onClick={refreshGroups}>Try again</button></div> : groups.length ? <div className="groups">{groups.map((group, i) => <div className={`group group-card ${selectedGroupId === group._id ? 'selected' : ''}`} key={group._id} style={{ '--i': i }}><button type="button" className="group-select" onClick={() => { setSelectedGroupId(group._id); setError(''); }} aria-pressed={selectedGroupId === group._id}><span className="group-icon">✳</span><span className="group-info"><strong>{group.name}</strong><small>{pluralize(group.members.length, 'member')} · Invite {group.inviteCode}{String(group.createdBy) === user.id ? ' · You own this' : ''}</small></span></button><CopyCode code={group.inviteCode} /><span className="group-arrow" aria-hidden="true">↗</span></div>)}</div> : <div className="empty"><span>✳</span><p>No groups yet. Create one or join with a teammate’s invite.</p></div>}</section>
        <aside className="side-forms"><form className="card mini-card" onSubmit={createGroup}><span className="step">START A TEAM</span><h2>Create a group</h2><p className="muted">Give your project a home base.</p><label>Group name<input name="name" required maxLength="100" placeholder="e.g. Biology Lab Team" /></label><button className="primary" disabled={busy}>{busy ? 'Please wait…' : 'Create group'} <span>↗</span></button></form><form className="card mini-card join-card" onSubmit={joinGroup}><span className="step">JOIN A TEAM</span><h2>Have an invite?</h2><p className="muted">Enter the code from a teammate.</p><label>Invite code<input name="inviteCode" required minLength="8" maxLength="12" pattern="[A-Za-z0-9]{8,12}" placeholder="K7M2QX9PDA" /></label><button className="secondary" disabled={busy}>{busy ? 'Please wait…' : 'Join group'} <span>↗</span></button></form></aside></div>
      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {selectedGroup ? <GroupTasks key={selectedGroup._id} group={selectedGroup} user={user} onError={setError} onGroupChanged={refreshGroups} onLeft={refreshGroups} /> : !groupsLoading && groups.length > 0 ? <p className="muted group-hint">Choose a group to see its work.</p> : null}
    </section>}
    <footer><span>TASKMASTER © 2026</span><span>GOOD WORK, MADE VISIBLE.</span></footer>
  </main>;
}
