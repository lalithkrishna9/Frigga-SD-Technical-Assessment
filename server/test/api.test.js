import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';

// Tests always run against a dedicated database, never the development one.
process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/taskmaster_test';
if (!/test/i.test(new URL(process.env.MONGODB_URI).pathname)) {
  throw new Error('Refusing to run tests: the database name must contain "test" (set TEST_MONGODB_URI).');
}

const { default: mongoose } = await import('mongoose');
const { default: request } = await import('supertest');
const { default: app } = await import('../src/app.js');
const { config } = await import('../src/config.js');
const { default: User } = await import('../src/models/User.js');
const { default: Group } = await import('../src/models/Group.js');
const { default: Task } = await import('../src/models/Task.js');
const { default: RateLimitHit } = await import('../src/models/RateLimitHit.js');
const { testOutbox } = await import('../src/lib/mailer.js');

const agent = request.agent(app);

test('serves the health route with the /api prefix and trusts one proxy hop', async () => {
  const response = await request(app).get('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: 'ok' });
  assert.equal(app.get('trust proxy'), 1);
  assert.ok(response.headers['x-content-type-options'], 'helmet headers are set');
});

before(async () => {
  await mongoose.connect(config.mongoUri);
  await Promise.all([Task.deleteMany({}), User.deleteMany({}), Group.deleteMany({}), RateLimitHit.deleteMany({})]);
});

after(async () => {
  await Promise.all([Task.deleteMany({}), User.deleteMany({}), Group.deleteMany({}), RateLimitHit.deleteMany({})]);
  await mongoose.disconnect();
});

let fixtureNumber = 0;
async function makeTaskFixture() {
  fixtureNumber += 1;
  const suffix = `${Date.now()}-${fixtureNumber}`;
  const owner = request.agent(app);
  const member = request.agent(app);
  const outsider = request.agent(app);
  const password = 'long-password';
  const createUser = async (agent, name, email) => {
    const response = await agent.post('/api/auth/register').send({ name, email, password });
    assert.equal(response.status, 201);
  };
  await createUser(owner, 'Task Owner', `owner-${suffix}@taskmaster-test.local`);
  await createUser(member, 'Task Member', `member-${suffix}@taskmaster-test.local`);
  await createUser(outsider, 'Task Outsider', `outsider-${suffix}@taskmaster-test.local`);
  const created = await owner.post('/api/groups').send({ name: `API test task group ${suffix}` });
  assert.equal(created.status, 201);
  const joined = await member.post('/api/groups/join').send({ inviteCode: created.body.group.inviteCode });
  assert.equal(joined.status, 200);
  return { owner, member, outsider, groupId: created.body.group._id };
}

test('validates registration input and creates a cookie-backed session', async () => {
  const invalid = await request(app).post('/api/auth/register').send({ name: '', email: 'bad', password: 'short' });
  assert.equal(invalid.status, 400);
  const response = await agent.post('/api/auth/register').send({ name: 'Test Student', email: 'one@taskmaster-test.local', password: 'long-password' });
  assert.equal(response.status, 201);
  assert.equal(response.body.user.email, 'one@taskmaster-test.local');
  assert.match(response.headers['set-cookie'][0], /HttpOnly/i);
  assert.equal(Object.hasOwn(response.body.user, 'passwordHash'), false);
});

test('logs in and logs out with a session cookie', async () => {
  const login = await agent.post('/api/auth/login').send({ email: 'one@taskmaster-test.local', password: 'long-password' });
  assert.equal(login.status, 200);
  const logout = await agent.post('/api/auth/logout');
  assert.equal(logout.status, 200);
  assert.match(logout.headers['set-cookie'][0], /token=;/);
});

test('restores the current user from a valid session and rejects missing sessions', async () => {
  const unauthenticated = await request(app).get('/api/auth/me');
  assert.equal(unauthenticated.status, 401);
  const session = request.agent(app);
  await session.post('/api/auth/login').send({ email: 'one@taskmaster-test.local', password: 'long-password' });
  const response = await session.get('/api/auth/me');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.user, { id: response.body.user.id, name: 'Test Student', email: 'one@taskmaster-test.local' });
  assert.equal(Object.hasOwn(response.body.user, 'passwordHash'), false);
});

test('requires authentication to create and join groups', async () => {
  const unauthenticated = await request(app).post('/api/groups').send({ name: 'API test group' });
  assert.equal(unauthenticated.status, 401);
  const owner = request.agent(app);
  await owner.post('/api/auth/login').send({ email: 'one@taskmaster-test.local', password: 'long-password' });
  const created = await owner.post('/api/groups').send({ name: 'API test group' });
  assert.equal(created.status, 201);
  assert.match(created.body.group.inviteCode, /^[A-HJKMNP-Z2-9]{10}$/);

  const joiner = request.agent(app);
  await joiner.post('/api/auth/register').send({ name: 'Second Student', email: 'two@taskmaster-test.local', password: 'long-password' });
  const joined = await joiner.post('/api/groups/join').send({ inviteCode: created.body.group.inviteCode.toLowerCase() });
  assert.equal(joined.status, 200);
  assert.equal(joined.body.group.members.length, 2);
});

test('group task access is limited to members and validates task weight', async () => {
  const { owner, outsider, groupId } = await makeTaskFixture();
  const denied = await outsider.get(`/api/groups/${groupId}/tasks`);
  assert.equal(denied.status, 403);
  const invalid = await owner.post(`/api/groups/${groupId}/tasks`).send({ title: 'API test invalid weight', weight: 4 });
  assert.equal(invalid.status, 400);
  const created = await owner.post(`/api/groups/${groupId}/tasks`).send({ title: 'API test valid task', weight: 2 });
  assert.equal(created.status, 201);
  assert.equal(created.body.task.status, 'available');
});

test('claims are atomic, proof links require HTTP or HTTPS, and peers review submitted work', async () => {
  const { owner, member, groupId } = await makeTaskFixture();
  const created = await owner.post(`/api/groups/${groupId}/tasks`).send({ title: 'API test atomic task', weight: 3 });
  assert.equal(created.status, 201);
  const taskId = created.body.task._id;

  const claims = await Promise.all([
    owner.post(`/api/groups/${groupId}/tasks/${taskId}/claim`),
    member.post(`/api/groups/${groupId}/tasks/${taskId}/claim`),
  ]);
  assert.deepEqual(claims.map(({ status }) => status).sort(), [200, 409]);
  const claimant = claims[0].status === 200 ? owner : member;
  const reviewer = claimant === owner ? member : owner;
  const badProof = await claimant.post(`/api/groups/${groupId}/tasks/${taskId}/proof`).send({ link: 'javascript:alert(1)' });
  assert.equal(badProof.status, 400);
  const submitted = await claimant.post(`/api/groups/${groupId}/tasks/${taskId}/proof`).send({ link: 'https://example.edu/project', note: 'API test evidence' });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.task.status, 'submitted');
  const selfReview = await claimant.post(`/api/groups/${groupId}/tasks/${taskId}/review`).send({ decision: 'approve' });
  assert.equal(selfReview.status, 403);
  const approved = await reviewer.post(`/api/groups/${groupId}/tasks/${taskId}/review`).send({ decision: 'approve' });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.task.status, 'approved');

  const listing = await owner.get(`/api/groups/${groupId}/tasks`);
  assert.equal(listing.status, 200);
  assert.equal(listing.body.scores.find(({ score }) => score === 3)?.score, 3);
});

test('rejection requires a reason, returns the task to claimed, and records history', async () => {
  const { owner, member, groupId } = await makeTaskFixture();
  const created = await owner.post(`/api/groups/${groupId}/tasks`).send({ title: 'API test retry task', weight: 1 });
  const taskId = created.body.task._id;
  const claim = await owner.post(`/api/groups/${groupId}/tasks/${taskId}/claim`);
  assert.equal(claim.status, 200);
  const submission = await owner.post(`/api/groups/${groupId}/tasks/${taskId}/proof`).send({ note: 'API test first attempt' });
  assert.equal(submission.status, 200);
  const missingReason = await member.post(`/api/groups/${groupId}/tasks/${taskId}/review`).send({ decision: 'reject' });
  assert.equal(missingReason.status, 400);
  const rejected = await member.post(`/api/groups/${groupId}/tasks/${taskId}/review`).send({ decision: 'reject', reason: 'API test please add detail' });
  assert.equal(rejected.status, 200);
  assert.equal(rejected.body.task.status, 'claimed');
  assert.equal(rejected.body.task.proof, null);
  assert.equal(rejected.body.task.history.at(-1).reason, 'API test please add detail');
  const history = await owner.get(`/api/groups/${groupId}/tasks`);
  const events = history.body.tasks.find(({ _id }) => _id === taskId).history;
  assert.deepEqual(events.map(({ action }) => action), ['created', 'claimed', 'proof_submitted', 'rejected']);
  assert.equal(events.at(-1).actor.name, 'Task Member');
  assert.equal(events.at(-1).reason, 'API test please add detail');
  assert.ok(events.every(({ createdAt }) => Number.isFinite(Date.parse(createdAt))));
});

// ---------------------------------------------------------------------------
// Hardening and new-feature tests
// ---------------------------------------------------------------------------
const base = (groupId) => `/api/groups/${groupId}/tasks`;

async function fixtureWithThree() {
  const f = await makeTaskFixture();
  const group = await Group.findById(f.groupId);
  const joined = await f.outsider.post('/api/groups/join').send({ inviteCode: group.inviteCode });
  assert.equal(joined.status, 200);
  return f; // owner, member and outsider are now all members
}
async function newTask(agent, groupId, extra = {}) {
  const res = await agent.post(base(groupId)).send({ title: 'API test task', weight: 1, ...extra });
  assert.equal(res.status, 201);
  return res.body.task._id;
}
async function submitted(claimant, groupId, taskId) {
  assert.equal((await claimant.post(`${base(groupId)}/${taskId}/claim`)).status, 200);
  assert.equal((await claimant.post(`${base(groupId)}/${taskId}/proof`).send({ note: 'API test proof' })).status, 200);
}

test('liveness does not need the database and readiness reports it', async () => {
  assert.equal((await request(app).get('/api/health')).status, 200);
  assert.equal((await request(app).get('/api/health/ready')).status, 200);
});

test('malformed and oversized JSON return 400 and 413, not 500', async () => {
  const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email": ');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error, 'Malformed JSON body');
  const big = await request(app).post('/api/auth/login').send({ email: 'a@b.co', password: 'x'.repeat(20000) });
  assert.equal(big.status, 413);
});

test('passwords are limited by bytes, not characters', async () => {
  const tooManyBytes = await request(app).post('/api/auth/register').send({ name: 'Euro', email: 'euro@taskmaster-test.local', password: '€'.repeat(25) });
  assert.equal(tooManyBytes.status, 400);
});

test('forged, wrongly-signed and expired tokens are rejected', async () => {
  const user = await User.findOne({ email: 'one@taskmaster-test.local' });
  const forged = jwt.sign({ sub: user.id, v: 0 }, 'wrong-secret');
  const expired = jwt.sign({ sub: user.id, v: 0 }, config.jwtSecret, { expiresIn: -10 });
  const noneAlg = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${Buffer.from(JSON.stringify({ sub: user.id, v: 0 })).toString('base64url')}.`;
  for (const token of [forged, expired, noneAlg]) {
    const res = await request(app).get('/api/auth/me').set('Cookie', `token=${token}`);
    assert.equal(res.status, 401);
  }
  const valid = jwt.sign({ sub: user.id, v: 0 }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '1h' });
  assert.equal((await request(app).get('/api/auth/me').set('Cookie', `token=${valid}`)).status, 200);
});

test('a deleted user cannot keep using an old token', async () => {
  const doomed = request.agent(app);
  const reg = await doomed.post('/api/auth/register').send({ name: 'Doomed', email: 'doomed@taskmaster-test.local', password: 'long-password' });
  assert.equal(reg.status, 201);
  await User.deleteOne({ email: 'doomed@taskmaster-test.local' });
  assert.equal((await doomed.get('/api/groups')).status, 401);
});

test('changing the password revokes other sessions; logout-all revokes everything', async () => {
  const email = 'rotate@taskmaster-test.local';
  const a = request.agent(app);
  const b = request.agent(app);
  await a.post('/api/auth/register').send({ name: 'Rotate', email, password: 'long-password' });
  await b.post('/api/auth/login').send({ email, password: 'long-password' });
  const wrong = await a.post('/api/auth/password').send({ currentPassword: 'nope-nope-nope', newPassword: 'another-password' });
  assert.equal(wrong.status, 403);
  const changed = await a.post('/api/auth/password').send({ currentPassword: 'long-password', newPassword: 'another-password' });
  assert.equal(changed.status, 200);
  assert.equal((await a.get('/api/auth/me')).status, 200, 'the session that changed the password stays signed in');
  assert.equal((await b.get('/api/auth/me')).status, 401, 'other sessions are revoked');
  assert.equal((await request(app).post('/api/auth/login').send({ email, password: 'long-password' })).status, 401);
  const c = request.agent(app);
  await c.post('/api/auth/login').send({ email, password: 'another-password' });
  assert.equal((await c.post('/api/auth/logout-all')).status, 200);
  assert.equal((await a.get('/api/auth/me')).status, 401);
});

test('password reset: generic response, single-use token, old sessions revoked', async () => {
  const email = 'forgot@taskmaster-test.local';
  const session = request.agent(app);
  await session.post('/api/auth/register').send({ name: 'Forgot', email, password: 'long-password' });
  const unknown = await request(app).post('/api/auth/forgot-password').send({ email: 'nobody@taskmaster-test.local' });
  const known = await request(app).post('/api/auth/forgot-password').send({ email });
  assert.equal(unknown.status, 200);
  assert.deepEqual(unknown.body, known.body);
  const mail = testOutbox.findLast((m) => m.to === email);
  const token = mail.text.match(/#reset=([a-f0-9]{64})/)[1];
  assert.equal((await request(app).post('/api/auth/reset-password').send({ token: 'a'.repeat(64), password: 'brand-new-pass' })).status, 400);
  const ok = await request(app).post('/api/auth/reset-password').send({ token, password: 'brand-new-pass' });
  assert.equal(ok.status, 200);
  assert.equal((await request(app).post('/api/auth/reset-password').send({ token, password: 'brand-new-pass2' })).status, 400);
  assert.equal((await session.get('/api/auth/me')).status, 401);
  assert.equal((await request(app).post('/api/auth/login').send({ email, password: 'brand-new-pass' })).status, 200);
});

test('repeated failed logins for one account are throttled', async () => {
  const email = 'throttle@taskmaster-test.local';
  await request(app).post('/api/auth/register').send({ name: 'Throttle', email, password: 'long-password' });
  let last;
  for (let i = 0; i < 11; i += 1) last = await request(app).post('/api/auth/login').send({ email, password: 'wrong-password' });
  assert.equal(last.status, 429);
  await RateLimitHit.deleteMany({});
});

test('invite codes cannot be brute-forced: failed joins are rate limited', async () => {
  const guesser = request.agent(app);
  await guesser.post('/api/auth/register').send({ name: 'Guesser', email: 'guesser@taskmaster-test.local', password: 'long-password' });
  let last;
  for (let i = 0; i < 11; i += 1) last = await guesser.post('/api/groups/join').send({ inviteCode: 'ZZZZZZZZZZ' });
  assert.equal(last.status, 429);
  await RateLimitHit.deleteMany({});
});

test('submitting proof for an unclaimed task is a 409, not a misleading 403', async () => {
  const { owner, groupId } = await makeTaskFixture();
  const taskId = await newTask(owner, groupId);
  const res = await owner.post(`${base(groupId)}/${taskId}/proof`).send({ note: 'too early' });
  assert.equal(res.status, 409);
});

test('legacy 8-character invite codes still work', async () => {
  const { groupId, outsider } = await makeTaskFixture();
  await Group.updateOne({ _id: groupId }, { $set: { inviteCode: 'ABCD1234' } });
  assert.equal((await outsider.post('/api/groups/join').send({ inviteCode: 'abcd1234' })).status, 200);
});

test('groups can require several distinct approvals (and concurrent votes still finalise)', async () => {
  const { owner, member, outsider, groupId } = await fixtureWithThree();
  assert.equal((await member.patch(`/api/groups/${groupId}`).send({ approvalsRequired: 2 })).status, 403);
  assert.equal((await owner.patch(`/api/groups/${groupId}`).send({ approvalsRequired: 2 })).status, 200);
  const taskId = await newTask(owner, groupId, { weight: 3 });
  await submitted(member, groupId, taskId);
  const first = await owner.post(`${base(groupId)}/${taskId}/review`).send({ decision: 'approve' });
  assert.equal(first.body.task.status, 'submitted');
  assert.equal((await owner.post(`${base(groupId)}/${taskId}/review`).send({ decision: 'approve' })).status, 409);
  const second = await outsider.post(`${base(groupId)}/${taskId}/review`).send({ decision: 'approve' });
  assert.equal(second.body.task.status, 'approved');

  const racing = await newTask(owner, groupId, { weight: 2 });
  await submitted(member, groupId, racing);
  const votes = await Promise.all([
    owner.post(`${base(groupId)}/${racing}/review`).send({ decision: 'approve' }),
    outsider.post(`${base(groupId)}/${racing}/review`).send({ decision: 'approve' }),
  ]);
  assert.ok(votes.every(({ status }) => status === 200));
  assert.equal((await Task.findById(racing)).status, 'approved');
});

test('a rejection clears earlier approvals', async () => {
  const { owner, member, outsider, groupId } = await fixtureWithThree();
  await owner.patch(`/api/groups/${groupId}`).send({ approvalsRequired: 2 });
  const taskId = await newTask(owner, groupId);
  await submitted(member, groupId, taskId);
  await owner.post(`${base(groupId)}/${taskId}/review`).send({ decision: 'approve' });
  await outsider.post(`${base(groupId)}/${taskId}/review`).send({ decision: 'reject', reason: 'API test needs work' });
  assert.deepEqual((await Task.findById(taskId)).approvals, []);
});

test('tasks can be released by the claimant or owner but not by others', async () => {
  const { owner, member, outsider, groupId } = await fixtureWithThree();
  const taskId = await newTask(owner, groupId);
  assert.equal((await member.post(`${base(groupId)}/${taskId}/claim`)).status, 200);
  assert.equal((await outsider.post(`${base(groupId)}/${taskId}/unclaim`)).status, 403);
  const released = await member.post(`${base(groupId)}/${taskId}/unclaim`).send({ reason: 'API test busy' });
  assert.equal(released.body.task.status, 'available');
  assert.equal(released.body.task.claimedBy, null);
  await outsider.post(`${base(groupId)}/${taskId}/claim`);
  assert.equal((await owner.post(`${base(groupId)}/${taskId}/unclaim`)).status, 200);
  assert.equal((await owner.post(`${base(groupId)}/${taskId}/unclaim`)).status, 409);
});

test('tasks can be edited and deleted only by their creator or the owner; approved tasks are frozen', async () => {
  const { owner, member, outsider, groupId } = await fixtureWithThree();
  const taskId = await newTask(member, groupId, { description: 'API test desc', dueDate: '2030-01-31' });
  assert.equal((await outsider.patch(`${base(groupId)}/${taskId}`).send({ weight: 3 })).status, 403);
  const edited = await member.patch(`${base(groupId)}/${taskId}`).send({ title: 'API test renamed', dueDate: null });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.task.title, 'API test renamed');
  assert.equal(edited.body.task.dueDate, null);
  assert.equal(edited.body.task.history.at(-1).action, 'edited');
  assert.equal((await member.patch(`${base(groupId)}/${taskId}`).send({ dueDate: 'tomorrow' })).status, 400);
  assert.equal((await owner.patch(`${base(groupId)}/${taskId}`).send({ weight: 3 })).status, 200);
  await submitted(outsider, groupId, taskId);
  assert.equal((await member.patch(`${base(groupId)}/${taskId}`).send({ title: 'sneaky' })).status, 409);
  assert.equal((await owner.post(`${base(groupId)}/${taskId}/review`).send({ decision: 'approve' })).body.task.status, 'approved');
  assert.equal((await owner.patch(`${base(groupId)}/${taskId}`).send({ title: 'too late' })).status, 409);
  assert.equal((await owner.delete(`${base(groupId)}/${taskId}`)).status, 409);
  const spare = await newTask(member, groupId);
  assert.equal((await outsider.delete(`${base(groupId)}/${spare}`)).status, 403);
  assert.equal((await member.delete(`${base(groupId)}/${spare}`)).status, 200);
  assert.equal((await member.delete(`${base(groupId)}/${spare}`)).status, 404);
});

test('listing supports filters, pagination, review queue and score share', async () => {
  const { owner, member, groupId } = await makeTaskFixture();
  for (let i = 0; i < 5; i += 1) await newTask(owner, groupId, { title: `API test list ${i}` });
  const ids = (await owner.get(`${base(groupId)}?limit=100`)).body.tasks.map(({ _id }) => _id);
  await submitted(member, groupId, ids[0]);
  const page = await owner.get(`${base(groupId)}?limit=2&page=2`);
  assert.equal(page.body.tasks.length, 2);
  assert.equal(page.body.total, 5);
  assert.equal(page.body.pages, 3);
  const queue = await owner.get(`${base(groupId)}?awaitingMyReview=true`);
  assert.equal(queue.body.total, 1);
  assert.equal(queue.body.reviewQueue, 1);
  assert.equal((await member.get(`${base(groupId)}`)).body.reviewQueue, 0);
  assert.equal((await owner.get(`${base(groupId)}?assignee=none`)).body.total, 4);
  assert.equal((await owner.get(`${base(groupId)}?status=bogus`)).status, 400);
  await owner.post(`${base(groupId)}/${ids[0]}/review`).send({ decision: 'approve' });
  const scores = (await owner.get(base(groupId))).body.scores;
  assert.deepEqual(scores.find(({ name }) => name === 'Task Member'), { userId: scores.find(({ name }) => name === 'Task Member').userId, name: 'Task Member', score: 1, completed: 1, share: 100 });
});

test('owner tools: leave/remove release work, invite regeneration, transfer and delete', async () => {
  const { owner, member, outsider, groupId } = await fixtureWithThree();
  const taskId = await newTask(owner, groupId);
  await submitted(member, groupId, taskId);
  assert.equal((await owner.post(`/api/groups/${groupId}/leave`)).status, 409);
  const outsiderId = (await outsider.get('/api/auth/me')).body.user.id;
  const memberId = (await member.get('/api/auth/me')).body.user.id;
  assert.equal((await member.delete(`/api/groups/${groupId}/members/${outsiderId}`)).status, 403);
  assert.equal((await member.post(`/api/groups/${groupId}/leave`)).status, 200);
  assert.equal((await Task.findById(taskId)).status, 'available');
  assert.equal((await member.get(base(groupId))).status, 403);

  const outsiderUser = { _id: outsiderId, id: outsiderId };
  await submitted(outsider, groupId, await newTask(owner, groupId));
  assert.equal((await owner.delete(`/api/groups/${groupId}/members/${outsiderUser._id}`)).status, 200);
  assert.equal(await Task.countDocuments({ group: groupId, claimedBy: outsiderUser._id }), 0);

  const oldCode = (await Group.findById(groupId)).inviteCode;
  const regen = await owner.post(`/api/groups/${groupId}/invite/regenerate`);
  assert.notEqual(regen.body.group.inviteCode, oldCode);
  assert.equal((await member.post('/api/groups/join').send({ inviteCode: oldCode })).status, 404);
  assert.equal((await member.post('/api/groups/join').send({ inviteCode: regen.body.group.inviteCode })).status, 200);

  const memberUser = { id: memberId };
  assert.equal((await owner.patch(`/api/groups/${groupId}`).send({ ownerId: outsiderUser.id })).status, 400);
  assert.equal((await owner.patch(`/api/groups/${groupId}`).send({ ownerId: memberUser.id })).status, 200);
  assert.equal((await owner.patch(`/api/groups/${groupId}`).send({ name: 'nope' })).status, 403);
  assert.equal((await owner.delete(`/api/groups/${groupId}`)).status, 403);
  assert.equal((await member.delete(`/api/groups/${groupId}`)).status, 200);
  assert.equal(await Task.countDocuments({ group: groupId }), 0);
});

test('activity feed and CSV export work and neutralise spreadsheet formulas', async () => {
  const { owner, member, groupId } = await makeTaskFixture();
  const taskId = await newTask(owner, groupId, { title: '=HYPERLINK("http://evil","x")' });
  await submitted(member, groupId, taskId);
  const feed = await owner.get(`/api/groups/${groupId}/activity`);
  assert.equal(feed.status, 200);
  assert.equal(feed.body.activity[0].action, 'proof_submitted');
  assert.equal(feed.body.activity[0].actorName, 'Task Member');
  const tasksCsv = await owner.get(`/api/groups/${groupId}/export.csv?view=tasks`);
  assert.match(tasksCsv.headers['content-type'], /text\/csv/);
  assert.match(tasksCsv.text, /"'=HYPERLINK/);
  const scoresCsv = await owner.get(`/api/groups/${groupId}/export.csv`);
  assert.match(scoresCsv.text, /^Member,Approved points,Approved tasks,Share of points \(%\)/);
  const outsider = request.agent(app);
  await outsider.post('/api/auth/register').send({ name: 'Nosy', email: 'nosy@taskmaster-test.local', password: 'long-password' });
  assert.equal((await outsider.get(`/api/groups/${groupId}/export.csv`)).status, 403);
  assert.equal((await owner.get('/api/groups/not-an-id/tasks')).status, 404);
});
