const fs = require('fs');
const path = require('path');
const { connect, disconnect } = require('./setup');
const User = require('../src/models/User');
const Item = require('../src/models/Item');
const Swap = require('../src/models/Swap');
const Rating = require('../src/models/Rating');
const Notification = require('../src/models/Notification');
const PointsTransaction = require('../src/models/PointsTransaction');
const MismatchReport = require('../src/models/MismatchReport');
const AdminAction = require('../src/models/AdminAction');
const { ITEM_CATEGORIES } = require('../src/utils/constants');
// The same calculation the points page and dashboard use.
const { computePointsTotals } = require('../src/utils/pointsTotals');
const { runSeed } = require('../scripts/seed');

beforeAll(connect);
afterAll(disconnect);

describe('Demo database seed script', () => {
  test('seeds clothing-only listings, service-backed flows, and balanced ledgers', async () => {
    const adminPassword = 'DemoAdminSecretPassword_2026';
    await runSeed({ adminPassword });

    const [users, items, swaps, ratings] = await Promise.all([
      User.find({}).lean(),
      Item.find({}).lean(),
      Swap.find({}).lean(),
      Rating.find({}).lean()
    ]);

    const members = users.filter((u) => !u.isAdmin);
    // The admin's password is private, so it is not a shared demo account.
    expect(users.filter((u) => u.isAdmin).map((u) => u.isDemo)).toEqual([false]);
    const admins = users.filter((u) => u.isAdmin);
    expect(members).toHaveLength(3);
    expect(admins).toHaveLength(1);

    const availableItems = items.filter((item) => item.status === 'available');
    expect(availableItems.length).toBeGreaterThanOrEqual(10);

    const pendingItems = items.filter((item) => item.status === 'pending');
    expect(pendingItems).toHaveLength(2);

    const demoPhotosDir = path.resolve(__dirname, '../../frontend/public/demo-photos');
    const creditsPath = path.join(demoPhotosDir, 'CREDITS.md');
    const creditsText = fs.readFileSync(creditsPath, 'utf8');
    const creditedFiles = new Set(
      Array.from(creditsText.matchAll(/`([^`]+\.jpg)`/g), (match) => match[1])
    );
    expect(creditedFiles.has('trench-coat.jpg')).toBe(false);

    const allowedCategories = Object.values(ITEM_CATEGORIES);
    for (const item of items) {
      expect(allowedCategories).toContain(item.category);
      expect(Array.isArray(item.images)).toBe(true);
      expect(item.images.length).toBeGreaterThan(0);
      const imageUrl = item.images[0].url;
      expect(imageUrl).toMatch(/^\/demo-photos\/.+\.jpg$/);
      const filename = path.basename(imageUrl);
      expect(filename).not.toBe('trench-coat.jpg');
      expect(fs.existsSync(path.join(demoPhotosDir, filename))).toBe(true);
      expect(creditedFiles.has(filename)).toBe(true);
    }

    // Available items span all 3 demo members and all 6 categories
    const availableOwners = new Set(availableItems.map((i) => i.userId.toString()));
    expect(availableOwners.size).toBe(3);
    const availableCategories = new Set(availableItems.map((i) => i.category));
    expect(availableCategories.size).toBe(allowedCategories.length);

    // 1 completed & rated redemption + 1 open swap request
    expect(swaps).toHaveLength(2);
    expect(swaps.filter((s) => s.status === 'completed' && s.type === 'redeem')).toHaveLength(1);
    expect(swaps.filter((s) => s.status === 'pending' && s.type === 'swap')).toHaveLength(1);
    expect(ratings).toHaveLength(2);

    // Every member's balance equals earned - spent - heldNow from their ledger
    for (const member of members) {
      const { earned, spent, heldNow } = await computePointsTotals(member._id);
      expect(member.points).toBe(earned - spent - heldNow);
      // Their password is public, so they must be locked against takeover.
      expect(member.isDemo).toBe(true);
    }

    // Running again clears old rows (including notifications, mismatch reports, admin actions) cleanly
    await MismatchReport.deleteMany({});
    await AdminAction.deleteMany({});
    const notifCount = await Notification.countDocuments();
    expect(notifCount).toBeGreaterThan(0);
  });
});
