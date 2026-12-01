/**
 * Checks that must hold before the API is reachable by the public.
 *
 * - A request without a valid login can never crash the process.
 * - Production refuses to start with a missing or guessable JWT secret.
 * - Members cannot choose their item's points value or moderation status.
 * - Members cannot delete stored photos through the upload route.
 * - The sample-data script only runs against a demo database.
 */
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-production-hardening';

const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const imageService = require('../src/services/imageService');
const { assertSafeSeedTarget } = require('../scripts/seedGuard');
const adminMiddleware = require('../src/middleware/admin');
const app = require('../src/app');

jest.setTimeout(120000);

beforeAll(connect);
afterAll(disconnect);

let memberCounter = 0;

/**
 * Creates a member and a JWT that acts as them.
 * @param {object} overrides User fields to override (isAdmin, status...)
 * @returns {Promise<{user: object, token: string}>} the stored user and its token
 */
const createMember = async (overrides = {}) => {
  memberCounter += 1;
  const user = await User.create({
    username: `hardening_${memberCounter}`,
    email: `hardening_${memberCounter}@rewear.community`,
    password: 'Password1',
    ...overrides
  });
  return { user, token: generateToken(user._id) };
};

// outerwear (100) x good (0.7) = 70 points when the server does the maths.
const validItem = {
  title: 'Chore Coat',
  description: 'Heavy cotton chore coat, worn for one season.',
  category: 'outerwear',
  condition: 'good',
  size: 'M',
  gender: 'unisex',
  pointsValue: 9999
};
const EXPECTED_POINTS = 70;

/**
 * Stores a listing that is waiting for an admin's decision.
 * @param {object} userId owner id
 * @returns {Promise<object>} the stored item
 */
const createPendingItem = (userId) =>
  Item.create({ ...validItem, userId, pointsValue: EXPECTED_POINTS, status: 'pending' });

describe('admin routes without a valid admin login', () => {
  test('a request with no token resolves with exactly one 401 answer', async () => {
    const json = jest.fn();
    const res = { headersSent: false };
    res.status = jest.fn(() => {
      // Express throws when a second response is written, so the fake does too.
      if (res.headersSent) throw new Error('Cannot set headers after they are sent');
      return { json: (body) => { res.headersSent = true; json(body); } };
    });
    const next = jest.fn();

    await adminMiddleware({ header: () => undefined }, res, next);

    expect(res.status).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  test('a member gets 403 and an admin gets through', async () => {
    const member = await createMember();
    const admin = await createMember({ isAdmin: true });

    const asMember = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${member.token}`);
    const asAdmin = await request(app).get('/api/admin/stats').set('Authorization', `Bearer ${admin.token}`);

    expect(asMember.status).toBe(403);
    expect(asAdmin.status).toBe(200);
  });
});

describe('JWT secret in production', () => {
  const originalEnv = { NODE_ENV: process.env.NODE_ENV, JWT_SECRET: process.env.JWT_SECRET };

  afterEach(() => {
    Object.assign(process.env, originalEnv);
  });

  /**
   * Loads the JWT config from scratch with the given secret, as a server start would.
   * @param {string} secret value for JWT_SECRET; an empty string means "not set"
   */
  const loadInProduction = (secret) => {
    process.env.NODE_ENV = 'production';
    process.env.JWT_SECRET = secret;
    jest.isolateModules(() => { require('../src/config/jwt'); });
  };

  test.each([
    ['missing', ''],
    ['the public fallback', 'your-secret-key'],
    ['too short to resist guessing', 'short-secret']
  ])('refuses to load when the secret is %s', (_label, secret) => {
    expect(() => loadInProduction(secret)).toThrow(/JWT_SECRET/);
  });

  test('loads with a long random secret', () => {
    expect(() => loadInProduction('a'.repeat(64))).not.toThrow();
  });
});

describe('item fields a member cannot choose', () => {
  test('creating: points come from the server and the item waits for review', async () => {
    const member = await createMember();

    const res = await request(app).post('/api/items')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ ...validItem, status: 'available', adminNotes: 'approved by me' });

    expect(res.status).toBe(201);
    const stored = await Item.findById(res.body.data._id);
    expect(stored.pointsValue).toBe(EXPECTED_POINTS);
    expect(stored.status).toBe('pending');
    expect(stored.adminNotes).toBeUndefined();
    expect(String(stored.userId)).toBe(String(member.user._id));
  });

  test('creating works without any points value in the request', async () => {
    const member = await createMember();
    const { pointsValue, ...withoutPoints } = validItem;

    const res = await request(app).post('/api/items')
      .set('Authorization', `Bearer ${member.token}`).send(withoutPoints);

    expect(pointsValue).toBeDefined();
    expect(res.status).toBe(201);
    expect(res.body.data.pointsValue).toBe(EXPECTED_POINTS);
  });

  test('editing: status, points, owner and admin notes are ignored', async () => {
    const owner = await createMember();
    const other = await createMember();
    const item = await createPendingItem(owner.user._id);

    const res = await request(app).put(`/api/items/${item._id}`)
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        title: 'Navy Chore Coat',
        status: 'available',
        pointsValue: 9999,
        userId: String(other.user._id),
        adminNotes: 'approved by me'
      });

    expect(res.status).toBe(200);
    const stored = await Item.findById(item._id);
    expect(stored.title).toBe('Navy Chore Coat');
    expect(stored.status).toBe('pending');
    expect(stored.pointsValue).toBe(EXPECTED_POINTS);
    expect(String(stored.userId)).toBe(String(owner.user._id));
    expect(stored.adminNotes).toBeUndefined();
  });

  test('editing the condition recomputes the points', async () => {
    const owner = await createMember();
    const item = await createPendingItem(owner.user._id);

    await request(app).put(`/api/items/${item._id}`)
      .set('Authorization', `Bearer ${owner.token}`).send({ condition: 'fair' });

    expect((await Item.findById(item._id)).pointsValue).toBe(50);
  });

  test('another member gets 403 when editing', async () => {
    const owner = await createMember();
    const stranger = await createMember();
    const item = await createPendingItem(owner.user._id);

    const res = await request(app).put(`/api/items/${item._id}`)
      .set('Authorization', `Bearer ${stranger.token}`).send({ title: 'Mine now' });

    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/upload/:publicId', () => {
  test('a member cannot delete stored photos', async () => {
    const deleteSpy = jest.spyOn(imageService, 'deleteImage').mockResolvedValue({ result: 'ok' });
    const member = await createMember();

    const res = await request(app).delete('/api/upload/someone-elses-photo')
      .set('Authorization', `Bearer ${member.token}`);

    expect(res.status).toBe(403);
    expect(deleteSpy).not.toHaveBeenCalled();
    deleteSpy.mockRestore();
  });
});

describe('sample data guard', () => {
  const STRONG_PASSWORD = 'a-long-private-password';

  test.each([
    ['the original database', 'mongodb+srv://u:p@cluster.mongodb.net/rewear?retryWrites=true'],
    ['no database name', 'mongodb+srv://u:p@cluster.mongodb.net/?retryWrites=true'],
    ['a name that only starts like the demo one', 'mongodb://localhost:27017/rewear_demo_backup'],
    ['a missing address', undefined]
  ])('refuses %s', (_label, uri) => {
    expect(() => assertSafeSeedTarget(uri, STRONG_PASSWORD)).toThrow(/rewear_demo/);
  });

  test.each([undefined, '', 'Password123'])('refuses the admin password %p', (password) => {
    expect(() => assertSafeSeedTarget('mongodb://localhost:27017/rewear_demo', password)).toThrow(/SEED_ADMIN_PASSWORD/);
  });

  test('accepts the demo database with a private admin password', () => {
    expect(() =>
      assertSafeSeedTarget('mongodb+srv://u:p@c.mongodb.net/rewear_demo?w=majority', STRONG_PASSWORD)
    ).not.toThrow();
  });
});
