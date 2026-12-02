/**
 * Points totals, driven through the real swap routes.
 *
 * Whatever happens to a request, the totals must add up:
 * balance = earned - spent - heldNow. The dashboard and the points page must
 * also report the same figures.
 */
const request = require('supertest');
const { connect, disconnect } = require('./setup');
const { generateToken } = require('../src/config/jwt');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const Swap = require('../src/models/Swap');
const PointsTransaction = require('../src/models/PointsTransaction');
const ratingService = require('../src/services/ratingService');
const swapService = require('../src/services/swapService');
const MismatchReport = require('../src/models/MismatchReport');
const app = require('../src/app');

jest.setTimeout(120000);

const PRICE = 45;
const WELCOME_POINTS = 100;
let memberCounter = 0;

beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-points-totals';
  await connect();
});
afterAll(disconnect);

/**
 * Creates a member holding the welcome points, with the ledger row behind them.
 * @returns {Promise<{user: object, token: string}>} the member and their login
 */
const createMember = async () => {
  memberCounter += 1;
  const user = await User.create({
    username: `totals_${memberCounter}`,
    email: `totals_${memberCounter}@rewear.community`,
    password: 'Password1',
    points: WELCOME_POINTS
  });
  await PointsTransaction.create({
    userId: user._id, type: 'bonus', amount: WELCOME_POINTS, balance: WELCOME_POINTS, description: 'Welcome points'
  });
  return { user, token: generateToken(user._id) };
};

const send = (method, path, token, body) =>
  request(app)[method](path).set('Authorization', `Bearer ${token}`).send(body);

/** Creates a requester, an owner, and the requester's redeem request. */
const requestRedemption = async () => {
  const requester = await createMember();
  const owner = await createMember();
  const item = await Item.create({
    userId: owner.user._id, title: 'Wool Knit', description: 'Warm wool knit, worn twice.', category: 'tops',
    size: 'M', condition: 'like-new', gender: 'unisex', pointsValue: PRICE, status: 'available'
  });
  const created = await send('post', '/api/swaps', requester.token, { itemId: item._id, type: 'redeem' });
  expect(created.status).toBe(201);
  const swap = await Swap.findOne({ itemId: item._id });
  return { requester, owner, item, swapId: String(swap._id) };
};

/** Reads both pages' figures, checks they agree and add up, and returns them. */
const readTotals = async (member) => {
  const history = await send('get', '/api/users/me/points', member.token);
  const dashboard = await send('get', '/api/auth/dashboard', member.token);
  const { totals } = history.body.data;

  expect(totals.earned - totals.spent - totals.heldNow).toBe(totals.balance);
  expect(JSON.stringify(dashboard.body.data)).toContain(`"earnedPoints":${totals.earned},"spentPoints":${totals.spent}`);
  return totals;
};

describe('points totals add up', () => {
  test('while a request is pending the points are held, not spent', async () => {
    const { requester } = await requestRedemption();
    expect(await readTotals(requester)).toEqual({ balance: 55, earned: 100, spent: 0, heldNow: PRICE });
  });

  test('an accepted request turns held points into spent points', async () => {
    const { requester, owner, swapId } = await requestRedemption();
    await send('put', `/api/swaps/${swapId}/accept`, owner.token);

    expect(await readTotals(requester)).toEqual({ balance: 55, earned: 100, spent: PRICE, heldNow: 0 });
    expect(await readTotals(owner)).toEqual({ balance: 145, earned: 145, spent: 0, heldNow: 0 });
  });

  test('a completed request stays spent', async () => {
    const { requester, owner, swapId } = await requestRedemption();
    await send('put', `/api/swaps/${swapId}/accept`, owner.token);
    await send('put', `/api/swaps/${swapId}/complete`, requester.token);

    expect(await readTotals(requester)).toEqual({ balance: 55, earned: 100, spent: PRICE, heldNow: 0 });
  });

  test.each([['reject', 'owner'], ['cancel', 'requester']])('after %s, getting held points back is not earning', async (action, who) => {
    const parties = await requestRedemption();
    await send('put', `/api/swaps/${parties.swapId}/${action}`, parties[who].token);

    expect(await readTotals(parties.requester)).toEqual({ balance: 100, earned: 100, spent: 0, heldNow: 0 });
  });

  test('after a request expires, getting held points back is not earning', async () => {
    const { requester, swapId } = await requestRedemption();
    await Swap.updateOne({ _id: swapId }, { expiresAt: new Date(Date.now() - 1000) });
    await swapService.expirePendingSwaps();

    expect(await readTotals(requester)).toEqual({ balance: 100, earned: 100, spent: 0, heldNow: 0 });
  });

  test('a direct redemption counts as spent once', async () => {
    const requester = await createMember();
    const owner = await createMember();
    const item = await Item.create({
      userId: owner.user._id, title: 'Oxford Shirt', description: 'Crisp oxford shirt, two buttons.', category: 'tops',
      size: 'M', condition: 'like-new', gender: 'unisex', pointsValue: PRICE, status: 'available'
    });
    const res = await send('post', '/api/swaps/redeem/direct', requester.token, { itemId: item._id, pointsOffered: PRICE });

    expect(res.status).toBeLessThan(300);
    expect(await readTotals(requester)).toEqual({ balance: 55, earned: 100, spent: PRICE, heldNow: 0 });
  });

  test('a mismatch refund lowers what was spent', async () => {
    const { requester, owner, swapId } = await requestRedemption();
    const admin = await User.create({ username: 'totals_admin', email: 'totals_admin@rewear.community', password: 'Password1', isAdmin: true });
    await send('put', `/api/swaps/${swapId}/accept`, owner.token);
    await send('put', `/api/swaps/${swapId}/complete`, requester.token);
    const rated = await send('post', `/api/swaps/${swapId}/rate`, requester.token, {
      stars: 1, matchStatus: 'no', reason: 'Torn hem that was not in the listing.'
    });
    expect(rated.status).toBe(201);
    const report = await MismatchReport.findOne({ swapId });
    const resolved = await send('put', `/api/admin/mismatch-reports/${report._id}/resolve`, generateToken(admin._id), { action: 'refund' });

    expect(ratingService).toBeDefined();
    expect(resolved.status).toBe(200);
    expect(await readTotals(requester)).toEqual({ balance: 100, earned: 100, spent: 0, heldNow: 0 });
    await readTotals(owner);
  });
});
