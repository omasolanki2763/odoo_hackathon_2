/**
 * Settings page backend tests: change password and delete account.
 *
 * Change password must answer 400 (not 500) when the current password is wrong.
 * Delete account must ask for the member's password, refuse while a swap is
 * still open, remove the member's unsold listings, scrub their personal data,
 * and stop the account from signing in or showing a public profile.
 * Runs against the in-memory Mongo harness in tests/setup.js.
 */
const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const Swap = require('../src/models/Swap');
const app = require('../src/app');

jest.setTimeout(120000);

const PASSWORD = 'Password1';
const TWO_DAYS_MS = 2 * 24 * 60 * 60 * 1000;

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-account-settings';
  await connect();
});

afterAll(disconnect);

afterEach(async () => {
  await Promise.all([Swap.deleteMany({}), Item.deleteMany({}), User.deleteMany({})]);
});

let memberCounter = 0;

/**
 * Creates a member and a JWT that acts as them.
 * @returns {Promise<{user: object, token: string}>} the stored user and its token
 */
const createMember = async () => {
  memberCounter += 1;
  const user = await User.create({
    username: `settings_member_${memberCounter}`,
    email: `settings_member_${memberCounter}@rewear.community`,
    password: PASSWORD,
    firstName: 'Clara',
    lastName: 'Mendes',
    profile: { bio: 'Mostly denim and knits.', location: 'Koramangala' }
  });
  return { user, token: generateToken(user._id) };
};

/**
 * Creates a listing owned by `userId`.
 * @param {object} userId owner id
 * @param {object} overrides item fields to override (status, title...)
 * @returns {Promise<object>} the stored item
 */
const createItem = (userId, overrides = {}) =>
  Item.create({
    userId,
    title: 'Wool Knit Jumper',
    description: 'Warm wool knit, worn twice.',
    category: 'tops',
    size: 'M',
    condition: 'like-new',
    gender: 'unisex',
    pointsValue: 45,
    status: 'available',
    ...overrides
  });

/**
 * Sends DELETE /api/auth/account as the given member.
 * @param {string} token the member's JWT
 * @param {object} body request body (password)
 * @returns {Promise<object>} the supertest response
 */
const deleteAccount = (token, body) =>
  request(app).delete('/api/auth/account').set('Authorization', `Bearer ${token}`).send(body);

describe('PUT /api/auth/change-password', () => {
  test('a wrong current password is a 400 with a clear message', async () => {
    const member = await createMember();

    const res = await request(app)
      .put('/api/auth/change-password')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ currentPassword: 'WrongPass1', newPassword: 'NewPass1', confirmPassword: 'NewPass1' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Current password is incorrect');
  });

  test('the right current password changes it, and the new one signs in', async () => {
    const member = await createMember();

    const res = await request(app)
      .put('/api/auth/change-password')
      .set('Authorization', `Bearer ${member.token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'NewPass1', confirmPassword: 'NewPass1' });
    expect(res.status).toBe(200);

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: member.user.email, password: 'NewPass1' });
    expect(login.status).toBe(200);
  });
});

describe('DELETE /api/auth/account', () => {
  test('needs a signed-in member', async () => {
    const res = await request(app).delete('/api/auth/account').send({ password: PASSWORD });
    expect(res.status).toBe(401);
  });

  test('needs the password in the body', async () => {
    const member = await createMember();
    const res = await deleteAccount(member.token, {});
    expect(res.status).toBe(400);
  });

  test('refuses a wrong password and keeps the account', async () => {
    const member = await createMember();

    const res = await deleteAccount(member.token, { password: 'WrongPass1' });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Password is incorrect');
    const stored = await User.findById(member.user._id);
    expect(stored.status).toBe('active');
  });

  test.each(['pending', 'accepted'])('refuses while a %s swap is open', async (status) => {
    const member = await createMember();
    const other = await createMember();
    const item = await createItem(other.user._id, { status: 'reserved' });
    await Swap.create({
      requesterId: member.user._id,
      itemOwnerId: other.user._id,
      itemId: item._id,
      type: 'redeem',
      pointsOffered: 45,
      status,
      expiresAt: new Date(Date.now() + TWO_DAYS_MS)
    });

    const res = await deleteAccount(member.token, { password: PASSWORD });

    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/finish or cancel/i);
    const stored = await User.findById(member.user._id);
    expect(stored.status).toBe('active');
  });

  test('removes unsold listings, keeps swapped ones, scrubs personal data', async () => {
    const member = await createMember();
    const other = await createMember();
    const unsold = await createItem(member.user._id, { status: 'available' });
    const waiting = await createItem(member.user._id, { status: 'pending', title: 'Chore Coat' });
    const swapped = await createItem(member.user._id, { status: 'swapped', title: 'Old Denim' });
    // A finished swap does not block deletion.
    await Swap.create({
      requesterId: other.user._id,
      itemOwnerId: member.user._id,
      itemId: swapped._id,
      type: 'redeem',
      pointsOffered: 45,
      status: 'completed',
      expiresAt: new Date(Date.now() + TWO_DAYS_MS)
    });

    const res = await deleteAccount(member.token, { password: PASSWORD });

    expect(res.status).toBe(200);
    expect(await Item.findById(unsold._id)).toBeNull();
    expect(await Item.findById(waiting._id)).toBeNull();
    expect(await Item.findById(swapped._id)).not.toBeNull();

    const stored = await User.findById(member.user._id).select('+password');
    expect(stored.status).toBe('deleted');
    expect(stored.email).not.toBe(member.user.email);
    expect(stored.username).not.toBe(member.user.username);
    expect(stored.firstName).toBe('Former');
    expect(stored.lastName).toBe('member');
    expect(stored.profile.bio).toBeFalsy();
    expect(stored.profile.location).toBeFalsy();
    expect(await stored.comparePassword(PASSWORD)).toBe(false);
  });

  test('also clears the clothing preferences the member saved', async () => {
    const member = await createMember();
    await User.updateOne(
      { _id: member.user._id },
      { preferences: { categories: ['tops', 'dresses'], sizes: ['M'] } }
    );

    const res = await deleteAccount(member.token, { password: PASSWORD });

    expect(res.status).toBe(200);
    const stored = await User.findById(member.user._id);
    expect(stored.preferences.categories).toHaveLength(0);
    expect(stored.preferences.sizes).toHaveLength(0);
  });

  test('after deletion the old token, the login and the public profile stop working', async () => {
    const member = await createMember();
    await deleteAccount(member.token, { password: PASSWORD });

    const profile = await request(app).get('/api/auth/profile').set('Authorization', `Bearer ${member.token}`);
    expect(profile.status).toBe(401);

    const login = await request(app).post('/api/auth/login').send({ email: member.user.email, password: PASSWORD });
    expect(login.status).not.toBe(200);

    const publicProfile = await request(app).get(`/api/users/${member.user.username}/public`);
    expect(publicProfile.status).toBe(404);
  });

  test('the freed email can register again', async () => {
    const member = await createMember();
    await deleteAccount(member.token, { password: PASSWORD });

    const res = await request(app).post('/api/auth/register').send({
      username: 'clara_again',
      email: member.user.email,
      password: PASSWORD,
      confirmPassword: PASSWORD,
      firstName: 'Clara',
      lastName: 'Mendes'
    });

    expect(res.status).toBe(201);
  });
});

describe('a deleted account stays deleted', () => {
  test.each(['activate', 'suspend', 'ban'])('an admin cannot %s it', async (action) => {
    const member = await createMember();
    const admin = await User.create({
      username: `settings_admin_${action}`, email: `settings_admin_${action}@rewear.community`, password: PASSWORD, isAdmin: true
    });
    await deleteAccount(member.token, { password: PASSWORD });

    const res = await request(app).put(`/api/admin/users/${member.user._id}/${action}`)
      .set('Authorization', `Bearer ${generateToken(admin._id)}`).send({ reason: 'test' });

    expect(res.status).toBe(409);
    expect((await User.findById(member.user._id)).status).toBe('deleted');
    // The old login must stay dead.
    const profile = await request(app).get('/api/auth/profile').set('Authorization', `Bearer ${member.token}`);
    expect(profile.status).toBe(401);
  });
});

describe('requests that race an account deletion', () => {
  test('nobody can request an item whose owner deleted their account', async () => {
    const owner = await createMember();
    const requester = await createMember();
    const item = await createItem(owner.user._id);
    // Simulates the gap: the listing is still visible but its owner is gone.
    await User.updateOne({ _id: owner.user._id }, { status: 'deleted' });
    await User.updateOne({ _id: requester.user._id }, { points: 100 });

    const res = await request(app).post('/api/swaps').set('Authorization', `Bearer ${requester.token}`)
      .send({ itemId: item._id, type: 'redeem' });

    expect(res.status).toBe(400);
    expect((await Item.findById(item._id)).status).toBe('available');
  });

  test('a request that lands during deletion is declined and its points returned', async () => {
    const owner = await createMember();
    const requester = await createMember();
    await User.updateOne({ _id: requester.user._id }, { points: 100 });
    const item = await createItem(owner.user._id, { pointsValue: 45 });
    const realDeleteMany = Item.deleteMany.bind(Item);
    const spy = jest.spyOn(Item, 'deleteMany').mockImplementationOnce(async (...args) => {
      // Another member's request lands after the open-swap check.
      await Item.updateOne({ _id: item._id }, { status: 'reserved' });
      await User.updateOne({ _id: requester.user._id }, { $inc: { points: -45 } });
      await Swap.create({
        requesterId: requester.user._id, itemOwnerId: owner.user._id, itemId: item._id,
        type: 'redeem', pointsOffered: 45, status: 'pending', expiresAt: new Date(Date.now() + TWO_DAYS_MS)
      });
      return realDeleteMany(...args);
    });

    const res = await deleteAccount(owner.token, { password: PASSWORD });
    spy.mockRestore();

    expect(res.status).toBe(200);
    const swap = await Swap.findOne({ itemId: item._id });
    expect(swap.status).toBe('rejected');
    expect((await User.findById(requester.user._id)).points).toBe(100);
    // The declined request must not put the deleted member's item back on sale.
    expect(await Item.findById(item._id)).toBeNull();
  });

  test('a request already past its checks when the whole deletion finishes is withdrawn', async () => {
    const authService = require('../src/services/authService');
    const owner = await createMember();
    const requester = await createMember();
    await User.updateOne({ _id: requester.user._id }, { points: 100 });
    const item = await createItem(owner.user._id, { pointsValue: 45 });
    const realSave = Swap.prototype.save;
    // The owner's whole deletion runs after the request passed its checks and
    // reserved the item, but before the request is stored.
    const spy = jest.spyOn(Swap.prototype, 'save').mockImplementationOnce(async function saveLate(...args) {
      await authService.deleteAccount(owner.user._id, PASSWORD);
      return realSave.apply(this, args);
    });

    const res = await request(app).post('/api/swaps').set('Authorization', `Bearer ${requester.token}`)
      .send({ itemId: item._id, type: 'redeem' });
    spy.mockRestore();

    expect(res.status).toBe(409);
    expect(await Swap.countDocuments({ itemId: item._id, status: 'pending' })).toBe(0);
    expect((await User.findById(requester.user._id)).points).toBe(100);
    // The deleted member's listing must not come back on sale.
    expect(await Item.findById(item._id)).toBeNull();
  });
});

describe('shared demo accounts', () => {
  /** Creates a sample member like the seed does: shared password, marked as a demo account. */
  const createDemoMember = async () => {
    const member = await createMember();
    await User.updateOne({ _id: member.user._id }, { isDemo: true });
    return member;
  };

  test('cannot have their password changed, so nobody locks the others out', async () => {
    const demo = await createDemoMember();

    const res = await request(app).put('/api/auth/change-password').set('Authorization', `Bearer ${demo.token}`)
      .send({ currentPassword: PASSWORD, newPassword: 'NewPass1', confirmPassword: 'NewPass1' });

    expect(res.status).toBe(403);
    const login = await request(app).post('/api/auth/login').send({ email: demo.user.email, password: PASSWORD });
    expect(login.status).toBe(200);
  });

  test('cannot be deleted', async () => {
    const demo = await createDemoMember();

    const res = await deleteAccount(demo.token, { password: PASSWORD });

    expect(res.status).toBe(403);
    expect((await User.findById(demo.user._id)).status).toBe('active');
  });

  test.each(['/api/auth/profile', 'own /api/users/:id'])('cannot be renamed through %s, but other profile fields still save', async (route) => {
    const demo = await createDemoMember();
    const path = route === '/api/auth/profile' ? route : `/api/users/${demo.user._id}`;

    const rename = await request(app).put(path).set('Authorization', `Bearer ${demo.token}`)
      .send({ username: 'taken_over' });
    const bio = await request(app).put(path).set('Authorization', `Bearer ${demo.token}`)
      .send({ profile: { bio: 'Trying the demo.' } });

    expect(rename.status).toBe(403);
    expect(bio.status).toBe(200);
    const stored = await User.findById(demo.user._id);
    expect(stored.username).toBe(demo.user.username);
    expect(stored.profile.bio).toBe('Trying the demo.');
  });

  test('a member cannot mark themselves as a demo account', async () => {
    const member = await createMember();

    await request(app).put('/api/auth/profile').set('Authorization', `Bearer ${member.token}`).send({ isDemo: true });

    expect((await User.findById(member.user._id)).isDemo).toBe(false);
  });
});

describe('loose ends after deletion', () => {
  test('the old login no longer passes /api/auth/verify', async () => {
    const member = await createMember();
    await deleteAccount(member.token, { password: PASSWORD });

    const res = await request(app).get('/api/auth/verify').set('Authorization', `Bearer ${member.token}`);

    expect(res.status).toBe(401);
  });

  test('the del_ prefix is reserved, so no member can pose as a deleted account', async () => {
    const register = await request(app).post('/api/auth/register').send({
      username: 'del_imposter', email: 'imposter@rewear.community', password: PASSWORD, confirmPassword: PASSWORD
    });
    const member = await createMember();
    const rename = await request(app).put('/api/auth/profile').set('Authorization', `Bearer ${member.token}`)
      .send({ username: 'del_imposter' });

    expect(register.status).toBe(400);
    expect(rename.status).toBe(400);
  });

  test('an admin cannot edit the profile of a deleted account', async () => {
    const member = await createMember();
    const admin = await User.create({
      username: 'settings_admin_edit', email: 'settings_admin_edit@rewear.community', password: PASSWORD, isAdmin: true
    });
    await deleteAccount(member.token, { password: PASSWORD });

    const res = await request(app).put(`/api/users/${member.user._id}`)
      .set('Authorization', `Bearer ${generateToken(admin._id)}`).send({ profile: { bio: 'Back again' } });

    expect(res.status).toBe(409);
    expect((await User.findById(member.user._id)).profile.bio).toBeFalsy();
  });

  test('a member who is no longer active cannot send a request', async () => {
    const swapService = require('../src/services/swapService');
    const owner = await createMember();
    const requester = await createMember();
    const item = await createItem(owner.user._id, { pointsValue: 45 });
    await User.updateOne({ _id: requester.user._id }, { points: 100, status: 'deleted' });

    await expect(swapService.createSwap(requester.user._id, { itemId: item._id, type: 'redeem' }))
      .rejects.toMatchObject({ statusCode: 400 });
    expect((await Item.findById(item._id)).status).toBe('available');
  });
});

describe('a cleanup step that fails', () => {
  test('still finishes the deletion and scrubs personal data', async () => {
    const swapService = require('../src/services/swapService');
    const owner = await createMember();
    const requester = await createMember();
    await User.updateOne({ _id: requester.user._id }, { points: 100 });
    const item = await createItem(owner.user._id, { pointsValue: 45 });
    const realDeleteMany = Item.deleteMany.bind(Item);
    const deleteSpy = jest.spyOn(Item, 'deleteMany').mockImplementationOnce(async (...args) => {
      await Item.updateOne({ _id: item._id }, { status: 'reserved' });
      await Swap.create({
        requesterId: requester.user._id, itemOwnerId: owner.user._id, itemId: item._id,
        type: 'redeem', pointsOffered: 45, status: 'pending', expiresAt: new Date(Date.now() + TWO_DAYS_MS)
      });
      return realDeleteMany(...args);
    });
    // The requester cancels at the same moment, so declining fails once.
    const rejectSpy = jest.spyOn(swapService, 'rejectSwap').mockRejectedValueOnce(new Error('Swap is not in pending status'));

    const res = await deleteAccount(owner.token, { password: PASSWORD });
    deleteSpy.mockRestore();
    rejectSpy.mockRestore();

    expect(res.status).toBe(200);
    const stored = await User.findById(owner.user._id);
    expect(stored.status).toBe('deleted');
    expect(stored.email).not.toBe(owner.user.email);
    expect(stored.firstName).toBe('Former');
  });
});
