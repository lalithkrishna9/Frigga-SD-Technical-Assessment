import { useEffect, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:4000/api';

async function call(path, options = {}) {
  const response = await fetch(`${API}${path}`, { credentials: 'include', ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [groups, setGroups] = useState([]);
  const [mode, setMode] = useState('login');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function refreshGroups() {
    const data = await call('/groups');
    setGroups(data.groups);
  }

  useEffect(() => {
    if (user) refreshGroups().catch((err) => setError(err.message));
  }, [user]);

  async function submitAuth(event) {
    event.preventDefault(); setError(''); setBusy(true);
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    try {
      const data = await call(`/auth/${mode}`, { method: 'POST', body: JSON.stringify(body) });
      setUser(data.user);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function createGroup(event) {
    event.preventDefault(); setError('');
    const name = new FormData(event.currentTarget).get('name');
    try { await call('/groups', { method: 'POST', body: JSON.stringify({ name }) }); event.currentTarget.reset(); await refreshGroups(); }
    catch (err) { setError(err.message); }
  }

  async function joinGroup(event) {
    event.preventDefault(); setError('');
    const inviteCode = new FormData(event.currentTarget).get('inviteCode');
    try { await call('/groups/join', { method: 'POST', body: JSON.stringify({ inviteCode }) }); event.currentTarget.reset(); await refreshGroups(); }
    catch (err) { setError(err.message); }
  }

  async function logout() {
    await call('/auth/logout', { method: 'POST' }); setUser(null); setGroups([]);
  }

  return <main className="shell">
    <header className="topbar"><a className="brand" href="#home"><span className="brand-mark">r</span> receipts</a><span className="tagline">Group work, made visible.</span></header>
    {!user ? <section className="auth-layout">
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
      <div className="welcome"><div><p className="eyebrow">YOUR PROJECT SPACE</p><h1>Hello, {user.name.split(' ')[0]}<em>.</em></h1><p className="muted">A good team knows what everyone brings.</p></div><button className="quiet" onClick={logout}>Log out ↗</button></div>
      <div className="dashboard-grid"><section className="card group-list"><div className="card-top"><span className="step">YOUR GROUPS</span><span className="spark">✳</span></div><h2>Work in progress</h2>{groups.length ? <div className="groups">{groups.map((group) => <article className="group" key={group._id}><div className="group-icon">✳</div><div><h3>{group.name}</h3><p>{group.members.length} {group.members.length === 1 ? 'member' : 'members'} · Invite code <strong>{group.inviteCode}</strong></p></div></article>)}</div> : <div className="empty"><span>✳</span><p>Your project groups will show up here.</p></div>}</section>
        <aside className="side-forms"><form className="card mini-card" onSubmit={createGroup}><span className="step">START A TEAM</span><h2>Create a group</h2><p className="muted">Give your project a home base.</p><label>Group name<input name="name" required maxLength="100" placeholder="e.g. Biology Lab Team" /></label><button className="primary">Create group <span>↗</span></button></form><form className="card mini-card join-card" onSubmit={joinGroup}><span className="step">JOIN A TEAM</span><h2>Have an invite?</h2><p className="muted">Enter the code from a teammate.</p><label>Invite code<input name="inviteCode" required maxLength="8" pattern="[A-Za-z0-9]{8}" placeholder="A1B2C3D4" /></label><button className="secondary">Join group <span>↗</span></button></form></aside></div>
      {error && <p className="error" role="alert">{error}</p>}
    </section>}
    <footer><span>RECEIPTS © 2026</span><span>GOOD WORK, MADE VISIBLE.</span></footer>
  </main>;
}
