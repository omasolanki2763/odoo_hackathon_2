const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const Swap = require('../src/models/Swap');
const Rating = require('../src/models/Rating');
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

  test('admin pending items and users return real rating from Rating documents', async () => {
    const admin = await createUser({ isAdmin: true });
    const mia = await createUser({ isAdmin: false, username: 'mia_rewears' });
    const clara = await createUser({ isAdmin: false, username: 'clara_mends' });

    const swapItem = await Item.create({
      title: 'Mended Linen Shirt',
      description: 'Hand-mended collar linen shirt',
      category: 'tops',
      size: 'S',
      gender: 'women',
      condition: 'good',
      pointsValue: 30,
      status: 'swapped',
      userId: mia.user._id
    });

    await Item.create({
      title: 'Pending Wool Vest',
      description: 'Warm knitted vest waiting for review',
      category: 'tops',
      size: 'M',
      gender: 'women',
      condition: 'like-new',
      pointsValue: 40,
      status: 'pending',
      userId: mia.user._id
    });

    const completedSwap = await Swap.create({
      requesterId: clara.user._id,
      itemOwnerId: mia.user._id,
      itemId: swapItem._id,
      type: 'swap',
      status: 'completed',
      completedAt: new Date()
    });

    // Both participants rate each other 5 stars so the anti-retaliation rule reveals both ratings immediately
    await Rating.create([
      {
        swapId: completedSwap._id,
        raterId: clara.user._id,
        rateeId: mia.user._id,
        stars: 5,
        matchStatus: 'yes',
        comment: 'Exactly as described'
      },
      {
        swapId: completedSwap._id,
        raterId: mia.user._id,
        rateeId: clara.user._id,
        stars: 5,
        matchStatus: 'yes',
        comment: 'Lovely exchange'
      }
    ]);

    const pendingRes = await request(app)
      .get('/api/admin/items/pending')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(pendingRes.status).toBe(200);
    const pendingItem = pendingRes.body.data.items.find((it) => it.title === 'Pending Wool Vest');
    expect(pendingItem).toBeDefined();
    expect(pendingItem.userId.rating).toBe(5);
    expect(pendingItem.userId.totalRatings).toBe(1);

    const usersRes = await request(app)
      .get('/api/admin/users?limit=50')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(usersRes.status).toBe(200);
    const miaRow = usersRes.body.data.users.find((u) => u.username === 'mia_rewears');
    const claraRow = usersRes.body.data.users.find((u) => u.username === 'clara_mends');
    expect(miaRow).toBeDefined();
    expect(miaRow.rating).toBe(5);
    expect(miaRow.totalRatings).toBe(1);
    expect(claraRow).toBeDefined();
    expect(claraRow.rating).toBe(5);
    expect(claraRow.totalRatings).toBe(1);
  });

  test('refuses with 400 when an admin tries to suspend or ban themselves or another admin', async () => {
    const admin = await createUser({ isAdmin: true, username: 'primary_admin' });
    const otherAdmin = await createUser({ isAdmin: true, username: 'secondary_admin' });

    const selfSuspendRes = await request(app)
      .put(`/api/admin/users/${admin.user._id}/suspend`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Self test' });
    expect(selfSuspendRes.status).toBe(400);

    const selfBanRes = await request(app)
      .put(`/api/admin/users/${admin.user._id}/ban`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Self ban test' });
    expect(selfBanRes.status).toBe(400);

    const otherSuspendRes = await request(app)
      .put(`/api/admin/users/${otherAdmin.user._id}/suspend`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Other admin suspend test' });
    expect(otherSuspendRes.status).toBe(400);

    const otherBanRes = await request(app)
      .put(`/api/admin/users/${otherAdmin.user._id}/ban`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ reason: 'Other admin ban test' });
    expect(otherBanRes.status).toBe(400);

    const refreshedAdmin = await User.findById(admin.user._id);
    const refreshedOtherAdmin = await User.findById(otherAdmin.user._id);
    expect(refreshedAdmin.status).toBe('active');
    expect(refreshedOtherAdmin.status).toBe('active');
  });
});
