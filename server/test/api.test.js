import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/app.js';
import { config } from '../src/config.js';
import User from '../src/models/User.js';
import Group from '../src/models/Group.js';

const agent = request.agent(app);

before(async () => {
  await mongoose.connect(config.mongoUri);
  await Promise.all([User.deleteMany({ email: /@receipts-test\.local$/ }), Group.deleteMany({ name: /^API test / })]);
});

after(async () => {
  await Promise.all([User.deleteMany({ email: /@receipts-test\.local$/ }), Group.deleteMany({ name: /^API test / })]);
  await mongoose.disconnect();
});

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
