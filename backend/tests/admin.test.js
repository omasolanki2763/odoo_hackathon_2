const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const { MESSAGES } = require('../src/utils/constants');
const app = require('../src/app');

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-admin-tests';
  await connect();
});

afterAll(disconnect);

let userCounter = 0;

const createUser = async (overrides = {}) => {
  userCounter += 1;
  const user = await User.create({
    username: `admin_test_user_${userCounter}`,
    email: `admin_test_${userCounter}@rewear.test`,
    password: 'Password1',
    points: 100,
    ...overrides
  });
  return { user, token: generateToken(user._id) };
};

describe('Admin API security and error handling', () => {
  test('rejects non-admin members with 403 on admin endpoints', async () => {
    const member = await createUser({ isAdmin: false });

    const endpoints = [
      '/api/admin/dashboard',
      '/api/admin/items/pending',
      '/api/admin/mismatch-reports',
      '/api/admin/users',
      '/api/admin/actions',
      '/api/admin/stats'
    ];

    for (const url of endpoints) {
      const res = await request(app)
        .get(url)
        .set('Authorization', `Bearer ${member.token}`);
      expect(res.status).toBe(403);
    }
  });

  test('admin controller 500s return generic MESSAGES.SERVER_ERROR without leaking raw error message', async () => {
    const admin = await createUser({ isAdmin: true });

    // Spy on User.countDocuments to simulate an unexpected internal database error
    const spy = jest.spyOn(User, 'countDocuments').mockRejectedValueOnce(
      new Error('MongoServerError: sensitive connection info host 10.0.0.1 failed')
    );

    const res = await request(app)
      .get('/api/admin/dashboard')
      .set('Authorization', `Bearer ${admin.token}`);

    spy.mockRestore();

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);
    expect(res.body.message).toBe(MESSAGES.SERVER_ERROR);
    expect(res.body.message).not.toContain('sensitive connection info');
  });

  test('admin pending items and users responses include real trust average ratings (or null)', async () => {
    const admin = await createUser({ isAdmin: true });
    const seller = await createUser({ isAdmin: false, username: 'seller_trust_test' });

    // Create a pending item for seller
    await Item.create({
      title: 'Trust Test Knit',
      description: 'Cozy wool knit',
      category: 'tops',
      size: 'M',
      gender: 'unisex',
      condition: 'good',
      pointsValue: 25,
      status: 'pending',
      userId: seller.user._id
    });

    const pendingRes = await request(app)
      .get('/api/admin/items/pending')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(pendingRes.status).toBe(200);
    const pendingItem = pendingRes.body.data.items.find((it) => it.title === 'Trust Test Knit');
    expect(pendingItem).toBeDefined();
    expect(pendingItem.userId).toBeDefined();
    expect(pendingItem.userId.username).toBe('seller_trust_test');
    // Seller has no ratings yet, so rating must be null (never default 5.0)
    expect(pendingItem.userId.rating).toBeNull();
    expect(pendingItem.userId.totalRatings).toBe(0);

    const usersRes = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(usersRes.status).toBe(200);
    const foundUser = usersRes.body.data.users.find((u) => u.username === 'seller_trust_test');
    expect(foundUser).toBeDefined();
    expect(foundUser.rating).toBeNull();
    expect(foundUser.totalRatings).toBe(0);
  });
});
