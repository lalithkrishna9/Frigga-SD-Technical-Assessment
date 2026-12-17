import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { config } from '../src/config.js';
import User from '../src/models/User.js';
import Group from '../src/models/Group.js';
import Task from '../src/models/Task.js';

const agent = request.agent(app);

test('serves the health route with the /api prefix and trusts one proxy hop', async () => {
  const response = await request(app).get('/api/health');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, { status: 'ok' });
  assert.equal(app.get('trust proxy'), 1);
});

before(async () => {
  await mongoose.connect(config.mongoUri);
  await Promise.all([Task.deleteMany({ title: /^API test / }), User.deleteMany({ email: /@receipts-test\.local$/ }), Group.deleteMany({ name: /^API test / })]);
});

after(async () => {
  await Promise.all([Task.deleteMany({ title: /^API test / }), Group.deleteMany({ name: /^API test / }), User.deleteMany({ email: /@receipts-test\.local$/ })]);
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
  await createUser(owner, 'Task Owner', `owner-${suffix}@receipts-test.local`);
  await createUser(member, 'Task Member', `member-${suffix}@receipts-test.local`);
  await createUser(outsider, 'Task Outsider', `outsider-${suffix}@receipts-test.local`);
  const created = await owner.post('/api/groups').send({ name: `API test task group ${suffix}` });
  assert.equal(created.status, 201);
  const joined = await member.post('/api/groups/join').send({ inviteCode: created.body.group.inviteCode });
  assert.equal(joined.status, 200);
  return { owner, member, outsider, groupId: created.body.group._id };
}

test('validates registration input and creates a cookie-backed session', async () => {
  const invalid = await request(app).post('/api/auth/register').send({ name: '', email: 'bad', password: 'short' });
  assert.equal(invalid.status, 400);
  const response = await agent.post('/api/auth/register').send({ name: 'Test Student', email: 'one@receipts-test.local', password: 'long-password' });
  assert.equal(response.status, 201);
  assert.equal(response.body.user.email, 'one@receipts-test.local');
  assert.match(response.headers['set-cookie'][0], /HttpOnly/i);
  assert.equal(Object.hasOwn(response.body.user, 'passwordHash'), false);
});

test('logs in and logs out with a session cookie', async () => {
  const login = await agent.post('/api/auth/login').send({ email: 'one@receipts-test.local', password: 'long-password' });
  assert.equal(login.status, 200);
  const logout = await agent.post('/api/auth/logout');
  assert.equal(logout.status, 200);
  assert.match(logout.headers['set-cookie'][0], /token=;/);
});

test('restores the current user from a valid session and rejects missing sessions', async () => {
  const unauthenticated = await request(app).get('/api/auth/me');
  assert.equal(unauthenticated.status, 401);
  const session = request.agent(app);
  await session.post('/api/auth/login').send({ email: 'one@receipts-test.local', password: 'long-password' });
  const response = await session.get('/api/auth/me');
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.user, { id: response.body.user.id, name: 'Test Student', email: 'one@receipts-test.local' });
  assert.equal(Object.hasOwn(response.body.user, 'passwordHash'), false);
});

test('requires authentication to create and join groups', async () => {
  const unauthenticated = await request(app).post('/api/groups').send({ name: 'API test group' });
  assert.equal(unauthenticated.status, 401);
  const owner = request.agent(app);
  await owner.post('/api/auth/login').send({ email: 'one@receipts-test.local', password: 'long-password' });
  const created = await owner.post('/api/groups').send({ name: 'API test group' });
  assert.equal(created.status, 201);
  assert.match(created.body.group.inviteCode, /^[A-F0-9]{8}$/);

  const joiner = request.agent(app);
  await joiner.post('/api/auth/register').send({ name: 'Second Student', email: 'two@receipts-test.local', password: 'long-password' });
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
