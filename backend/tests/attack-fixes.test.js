/**
 * Fixes for problems found by attacking the running site.
 *
 * - Admin bonus/penalty amounts must be whole positive numbers in range
 *   (a string "100" used to be glued onto the balance: 33 -> "33100").
 * - Members can delete their own unswapped listings, nobody else's.
 * - Malformed ids, oversized bodies and operator objects in the login
 *   password get a clear 4xx, never a 500 or database internals.
 * Runs against the in-memory Mongo harness in tests/setup.js.
 */
const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const PointsTransaction = require('../src/models/PointsTransaction');
const app = require('../src/app');

jest.setTimeout(120000);

const PASSWORD = 'Password1';
const STARTING_POINTS = 20;
// Comfortably over the 10 MB JSON body limit set in app.js.
const OVERSIZED_BODY_BYTES = 11 * 1024 * 1024;

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-attack-fixes';
  await connect();
});

afterAll(disconnect);

afterEach(async () => {
  await Promise.all([Item.deleteMany({}), User.deleteMany({}), PointsTransaction.deleteMany({})]);
});

let accountCounter = 0;

/**
 * Creates an account and a JWT that acts as it.
 * @param {object} fields extra user fields (isAdmin, points...)
 * @returns {Promise<{user: object, token: string}>} the stored user and its token
 */
const createAccount = async (fields = {}) => {
  accountCounter += 1;
  const user = await User.create({
    username: `attack_member_${accountCounter}`,
    email: `attack_member_${accountCounter}@rewear.community`,
    password: PASSWORD,
    points: STARTING_POINTS,
    ...fields
  });
  return { user, token: generateToken(user._id) };
};

/**
 * Creates a listing owned by `userId`.
 * @param {object} userId owner id
 * @param {object} overrides item fields to override
 * @returns {Promise<object>} the stored item
 */
const createItem = (userId, overrides = {}) =>
  Item.create({
    userId,
    title: 'Linen Shirt',
    description: 'Light linen shirt, worn a few times.',
    category: 'tops',
    size: 'M',
    condition: 'good',
    gender: 'unisex',
    pointsValue: 30,
    status: 'available',
    ...overrides
  });

/**
 * Sends an admin points change.
 * @param {string} token admin JWT
 * @param {object} userId the member whose points change
 * @param {string} kind 'bonus' or 'penalty'
 * @param {*} amount the amount exactly as a client would send it
 * @returns {Promise<object>} the supertest response
 */
const changePoints = (token, userId, kind, amount) =>
  request(app).post(`/api/admin/users/${userId}/points/${kind}`)
    .set('Authorization', `Bearer ${token}`)
    .send({ amount, reason: 'Community help' });

describe('admin bonus and penalty amounts', () => {
  test.each([
    ['bonus', -50], ['bonus', 2.5], ['bonus', 1000000000], ['bonus', 'abc'], ['bonus', null],
    ['penalty', -50], ['penalty', 0], ['bonus', [10]], ['penalty', [10]]
  ])('%s of %p is refused and the balance stays put', async (kind, amount) => {
    const admin = await createAccount({ isAdmin: true });
    const member = await createAccount();

    const res = await changePoints(admin.token, member.user._id, kind, amount);

    expect(res.status).toBe(400);
    expect((await User.findById(member.user._id)).points).toBe(STARTING_POINTS);
  });

  test('a number sent as text is added, not glued onto the balance', async () => {
    const admin = await createAccount({ isAdmin: true });
    const member = await createAccount();

    const res = await changePoints(admin.token, member.user._id, 'bonus', '100');

    expect(res.status).toBe(200);
    expect((await User.findById(member.user._id)).points).toBe(STARTING_POINTS + 100);
    // The answer shows the balance after the change, not before it.
    expect(res.body.data.user.points).toBe(STARTING_POINTS + 100);
  });

  test('a penalty larger than the balance stops at zero and records what was taken', async () => {
    const admin = await createAccount({ isAdmin: true });
    const member = await createAccount();

    const res = await changePoints(admin.token, member.user._id, 'penalty', 50);

    expect(res.status).toBe(200);
    expect((await User.findById(member.user._id)).points).toBe(0);
    const recorded = await PointsTransaction.findOne({ userId: member.user._id, type: 'penalty' });
    expect(recorded.amount).toBe(STARTING_POINTS);
  });

  test('an unknown member is a 404', async () => {
    const admin = await createAccount({ isAdmin: true });
    const res = await changePoints(admin.token, '64b000000000000000000000', 'bonus', 10);
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/items/:id', () => {
  test('the owner can delete their own unswapped listing', async () => {
    const owner = await createAccount();
    const item = await createItem(owner.user._id);

    const res = await request(app).delete(`/api/items/${item._id}`).set('Authorization', `Bearer ${owner.token}`);

    expect(res.status).toBe(200);
    expect(await Item.findById(item._id)).toBeNull();
  });

  test("another member gets 403 and the listing stays", async () => {
    const owner = await createAccount();
    const other = await createAccount();
    const item = await createItem(owner.user._id);

    const res = await request(app).delete(`/api/items/${item._id}`).set('Authorization', `Bearer ${other.token}`);

    expect(res.status).toBe(403);
    expect(await Item.findById(item._id)).not.toBeNull();
  });

  test('a listing in an open swap cannot be deleted', async () => {
    const owner = await createAccount();
    const item = await createItem(owner.user._id, { status: 'reserved' });

    const res = await request(app).delete(`/api/items/${item._id}`).set('Authorization', `Bearer ${owner.token}`);

    expect(res.status).toBe(409);
    expect(await Item.findById(item._id)).not.toBeNull();
  });

  test('a malformed id is a 400', async () => {
    const owner = await createAccount();
    const res = await request(app).delete('/api/items/not-an-id').set('Authorization', `Bearer ${owner.token}`);
    expect(res.status).toBe(400);
  });
});

describe('clear answers instead of 500s or internals', () => {
  test('a malformed notification id is a 400 without database details', async () => {
    const member = await createAccount();

    const res = await request(app).get('/api/notifications/not-an-id').set('Authorization', `Bearer ${member.token}`);

    expect(res.status).toBe(400);
    expect(JSON.stringify(res.body)).not.toMatch(/Cast to ObjectId|model/);
  });

  test('an oversized body is a 413 without a stack trace', async () => {
    const member = await createAccount();
    const huge = JSON.stringify({ profile: { bio: 'x'.repeat(OVERSIZED_BODY_BYTES) } });

    const res = await request(app).put('/api/auth/profile')
      .set('Authorization', `Bearer ${member.token}`)
      .set('Content-Type', 'application/json')
      .send(huge);

    expect(res.status).toBe(413);
    expect(res.body.stack).toBeUndefined();
  });

  test('an operator object as the login password is a 400', async () => {
    const member = await createAccount();

    const res = await request(app).post('/api/auth/login')
      .send({ email: member.user.email, password: { $ne: null } });

    expect(res.status).toBe(400);
  });
});
