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
    ['too short to resist guessing', 'short-secret'],
    ['the sample from env.example', 'your-super-secret-jwt-key-change-this-in-production']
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

// First bytes of real image files: what an upload must start with to count as one.
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46]);
const WEBP_BYTES = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);

describe('POST /api/upload checks the file is really an image', () => {
  test('a script renamed to .jpg is refused before it is stored', async () => {
    const uploadSpy = jest.spyOn(imageService, 'uploadMultipleImages').mockResolvedValue([]);
    const member = await createMember();

    const res = await request(app).post('/api/upload/multiple').set('Authorization', `Bearer ${member.token}`)
      .attach('images', Buffer.from('<html><script>alert(1)</script></html>'), { filename: 'evil.jpg', contentType: 'image/jpeg' });

    expect(res.status).toBe(400);
    expect(uploadSpy).not.toHaveBeenCalled();
    uploadSpy.mockRestore();
  });

  test.each([['png', PNG_BYTES, 'image/png'], ['jpg', JPEG_BYTES, 'image/jpeg'], ['webp', WEBP_BYTES, 'image/webp']])(
    'a real %s still uploads',
    async (extension, bytes, contentType) => {
      const uploadSpy = jest.spyOn(imageService, 'uploadMultipleImages').mockResolvedValue([]);
      const member = await createMember();

      const res = await request(app).post('/api/upload/multiple').set('Authorization', `Bearer ${member.token}`)
        .attach('images', bytes, { filename: `photo.${extension}`, contentType });

      expect(res.status).not.toBe(400);
      expect(uploadSpy).toHaveBeenCalled();
      uploadSpy.mockRestore();
    }
  );

  test('the old unauthenticated test endpoint is gone', async () => {
    const res = await request(app).post('/api/upload/test');
    expect(res.status).toBe(404);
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

describe('editing a listing that was already reviewed', () => {
  test.each(['available', 'approved', 'rejected'])('a change to a listing that is %s sends it back to review', async (status) => {
    const owner = await createMember();
    const item = await createPendingItem(owner.user._id);
    await Item.updateOne({ _id: item._id }, { status });

    const res = await request(app).put(`/api/items/${item._id}`)
      .set('Authorization', `Bearer ${owner.token}`).send({ condition: 'new' });

    expect(res.status).toBe(200);
    const stored = await Item.findById(item._id);
    expect(stored.status).toBe('pending');
    expect(stored.pointsValue).toBe(100);
  });

  test.each(['reserved', 'swapped', 'redeemed'])('a listing that is %s cannot be edited', async (status) => {
    const owner = await createMember();
    const item = await createPendingItem(owner.user._id);
    await Item.updateOne({ _id: item._id }, { status });

    const res = await request(app).put(`/api/items/${item._id}`)
      .set('Authorization', `Bearer ${owner.token}`).send({ condition: 'new' });

    expect(res.status).toBe(409);
    const stored = await Item.findById(item._id);
    expect(stored.status).toBe(status);
    expect(stored.pointsValue).toBe(EXPECTED_POINTS);
  });

  test('a request that reserves the item mid-edit wins', async () => {
    const owner = await createMember();
    const item = await createPendingItem(owner.user._id);
    await Item.updateOne({ _id: item._id }, { status: 'available' });
    const realSave = Item.prototype.save;
    const saveSpy = jest.spyOn(Item.prototype, 'save').mockImplementationOnce(async function reserveFirst() {
      // Another member's request lands between this edit's read and its write.
      await Item.updateOne({ _id: this._id }, { status: 'reserved' });
      return realSave.call(this);
    });

    const res = await request(app).put(`/api/items/${item._id}`)
      .set('Authorization', `Bearer ${owner.token}`).send({ condition: 'new' });
    saveSpy.mockRestore();

    expect(res.status).toBe(409);
    expect((await Item.findById(item._id)).status).toBe('reserved');
  });
});

describe('listing photos', () => {
  const originalEnv = { NODE_ENV: process.env.NODE_ENV, CLOUDINARY_CLOUD_NAME: process.env.CLOUDINARY_CLOUD_NAME || '' };

  beforeEach(() => { process.env.CLOUDINARY_CLOUD_NAME = 'rewear-test'; });
  afterEach(() => { Object.assign(process.env, originalEnv); });

  const photoUrl = (userId, name = 'abc123.jpg') =>
    `https://res.cloudinary.com/rewear-test/image/upload/v1700000000/rewear/items/${userId}/${name}`;

  const createWithImages = (token, images) =>
    request(app).post('/api/items').set('Authorization', `Bearer ${token}`).send({ ...validItem, images });

  test('a photo this member uploaded is accepted, with its id taken from the URL', async () => {
    const member = await createMember();
    const url = photoUrl(member.user._id);

    const res = await createWithImages(member.token, [{ url, publicId: 'rewear/items/victim/photo' }]);

    expect(res.status).toBe(201);
    expect(res.body.data.images[0]).toMatchObject({
      url, publicId: `rewear/items/${member.user._id}/abc123`, isPrimary: true
    });
  });

  test('photos from elsewhere, or from another member, are refused', async () => {
    const member = await createMember();
    const other = await createMember();
    const refused = [
      'https://evil.example/tracker.png',
      'javascript:alert(1)',
      photoUrl(other.user._id),
      `${photoUrl(member.user._id)}?next=https://evil.example`,
      photoUrl(member.user._id).replace('rewear-test', 'someone-else'),
      photoUrl(member.user._id, '../photo.jpg'),
      { $gt: '' }
    ];

    for (const url of refused) {
      const res = await createWithImages(member.token, [{ url }]);
      expect({ url, status: res.status }).toEqual({ url, status: 400 });
    }
  });

  test('more than five photos, or photos that are not a list, are refused', async () => {
    const member = await createMember();
    const url = photoUrl(member.user._id);

    expect((await createWithImages(member.token, Array(6).fill({ url }))).status).toBe(400);
    expect((await createWithImages(member.token, { url })).status).toBe(400);
  });

  test('uploads are stored in the uploader\'s own folder', async () => {
    const member = await createMember();
    const uploadSpy = jest.spyOn(imageService, 'uploadMultipleImages').mockResolvedValue([]);

    await request(app).post('/api/upload/multiple').set('Authorization', `Bearer ${member.token}`)
      .attach('images', PNG_BYTES, { filename: 'a.png', contentType: 'image/png' });

    expect(uploadSpy).toHaveBeenCalledWith(expect.anything(), `rewear/items/${member.user._id}`);
    uploadSpy.mockRestore();
  });

  test('production reports a failed upload instead of showing a stand-in photo', async () => {
    const member = await createMember();
    const uploadSpy = jest.spyOn(imageService, 'uploadMultipleImages').mockRejectedValue(new Error('bad api key'));
    process.env.NODE_ENV = 'production';

    const res = await request(app).post('/api/upload/multiple').set('Authorization', `Bearer ${member.token}`)
      .attach('images', PNG_BYTES, { filename: 'a.png', contentType: 'image/png' });

    expect(res.status).toBe(500);
    expect(JSON.stringify(res.body)).not.toMatch(/bad api key|dummyimage/);
    uploadSpy.mockRestore();
  });
});

describe('admin decisions on a listing', () => {
  const decide = (token, item, action, body, base = '/api/admin/items') =>
    request(app).put(`${base}/${item._id}/${action}`).set('Authorization', `Bearer ${token}`).send(body);

  // Both routes do the same job, so both must hold the same line.
  describe.each(['/api/admin/items', '/api/items'])('through %s', (base) => {
    test('approves the version the admin looked at', async () => {
      const owner = await createMember();
      const admin = await createMember({ isAdmin: true });
      const item = await createPendingItem(owner.user._id);

      const res = await decide(admin.token, item, 'approve', { reviewedAt: item.updatedAt }, base);

      expect(res.status).toBe(200);
      expect((await Item.findById(item._id)).status).toBe('available');
    });

    test('refuses when the owner edited it after the admin looked', async () => {
      const owner = await createMember();
      const admin = await createMember({ isAdmin: true });
      const item = await createPendingItem(owner.user._id);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      await request(app).put(`/api/items/${item._id}`)
        .set('Authorization', `Bearer ${owner.token}`).send({ title: 'Not what you reviewed' });

      const res = await decide(admin.token, item, 'approve', { reviewedAt: item.updatedAt }, base);

      expect(res.status).toBe(409);
      expect((await Item.findById(item._id)).status).toBe('pending');
    });

    test.each([undefined, 'not a date', { $gt: '' }])('refuses an approval with reviewedAt %p', async (reviewedAt) => {
      const owner = await createMember();
      const admin = await createMember({ isAdmin: true });
      const item = await createPendingItem(owner.user._id);

      const res = await decide(admin.token, item, 'approve', { reviewedAt }, base);

      expect(res.status).toBe(400);
      expect((await Item.findById(item._id)).status).toBe('pending');
    });

    test.each(['reserved', 'swapped', 'redeemed'])('cannot approve or reject an item that is %s', async (status) => {
      const owner = await createMember();
      const admin = await createMember({ isAdmin: true });
      const created = await createPendingItem(owner.user._id);
      await Item.updateOne({ _id: created._id }, { status });
      const item = await Item.findById(created._id);

      const approve = await decide(admin.token, item, 'approve', { reviewedAt: item.updatedAt }, base);
      const reject = await decide(admin.token, item, 'reject', { reason: 'late' }, base);

      expect([approve.status, reject.status]).toEqual([409, 409]);
      expect((await Item.findById(item._id)).status).toBe(status);
    });
  });
});

describe('photos sent with the listing form itself', () => {
  test('are stored in the member\'s own folder', async () => {
    const member = await createMember();
    const uploadSpy = jest.spyOn(imageService, 'uploadMultipleImages').mockResolvedValue([
      { url: 'https://res.cloudinary.com/x/image/upload/v1/a.jpg', publicId: 'a' }
    ]);

    const res = await request(app).post('/api/items').set('Authorization', `Bearer ${member.token}`)
      .field('title', validItem.title).field('description', validItem.description)
      .field('category', validItem.category).field('condition', validItem.condition)
      .field('size', validItem.size).field('gender', validItem.gender)
      .attach('images', PNG_BYTES, { filename: 'a.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    expect(uploadSpy).toHaveBeenCalledWith(expect.anything(), `rewear/items/${member.user._id}`);
    uploadSpy.mockRestore();
  });

  test('an edit does not upload photos it would then throw away', async () => {
    const owner = await createMember();
    const item = await createPendingItem(owner.user._id);
    const uploadSpy = jest.spyOn(imageService, 'uploadMultipleImages').mockResolvedValue([]);

    await request(app).put(`/api/items/${item._id}`).set('Authorization', `Bearer ${owner.token}`)
      .send({ title: 'Renamed coat', images: [{ url: 'https://evil.example/x.png' }] });

    expect(uploadSpy).not.toHaveBeenCalled();
    expect((await Item.findById(item._id)).images).toHaveLength(0);
    uploadSpy.mockRestore();
  });
});
