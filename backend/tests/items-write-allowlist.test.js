/**
 * Item write-allowlist tests (POST/PUT /api/items).
 *
 * These tests pin the two mass-assignment holes in item writes:
 * - create trusted a client-supplied pointsValue (and the validator required it);
 * - update ran Object.assign(item, req.body), so an owner could set status,
 *   userId, pointsValue, adminNotes, swapHistory and other protected fields.
 *
 * They also pin the error contract: expected errors keep their status code and
 * message, unexpected ones return the generic 500 message (authController pattern).
 */

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-key';

const request = require('supertest');
const mongoose = require('mongoose');
const Item = require('../src/models/Item');
const User = require('../src/models/User');
const { generateToken } = require('../src/config/jwt');
const app = require('../src/app');
const { calculateItemPoints } = require('../src/utils/helpers');
const { MESSAGES } = require('../src/utils/constants');

const OWNER_ID = '65f0000000000000000000aa';
const OTHER_USER_ID = '65f0000000000000000000bb';
const ITEM_ID = '65f0000000000000000000cc';

const baseCreatePayload = {
  title: 'Linen summer shirt',
  description: 'Light linen shirt worn twice, no stains or repairs.',
  category: 'tops',
  size: 'M',
  condition: 'good',
  gender: 'unisex'
};

/** Build a fresh token for a user id; the auth middleware looks users up by id. */
const tokenFor = (userId) => generateToken(userId);

/** Mock the auth middleware's user lookup so only the owner token resolves. */
const mockSignedInUser = (userId) => {
  jest.spyOn(User, 'findById').mockImplementation((id) => ({
    select: jest.fn().mockResolvedValue(
      String(id) === userId
        ? { _id: userId, username: 'marcus_b', status: 'active' }
        : null
    )
  }));
};

describe('Item writes: server-owned fields and allowlisted updates', () => {
  beforeEach(() => {
    mockSignedInUser(OWNER_ID);
    jest.spyOn(User, 'findByIdAndUpdate').mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('POST /api/items', () => {
    let savedItems;

    beforeEach(() => {
      savedItems = new Map();
      jest.spyOn(Item.prototype, 'save').mockImplementation(async function mockSave() {
        if (!this._id) {
          this._id = new mongoose.Types.ObjectId(ITEM_ID);
        }
        const err = this.validateSync();
        if (err) throw err;
        savedItems.set(String(this._id), this.toObject());
        return this;
      });
    });

    it('ignores a client pointsValue and stores the computed value', async () => {
      const res = await request(app)
        .post('/api/items')
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ ...baseCreatePayload, pointsValue: 9999 });

      expect(res.status).toBe(201);
      expect(res.body.data.pointsValue).toBe(calculateItemPoints('good', 'tops'));
      expect(savedItems.get(String(res.body.data._id)).pointsValue).toBe(
        calculateItemPoints('good', 'tops')
      );
    });

    it('computes pointsValue when the client omits it', async () => {
      const res = await request(app)
        .post('/api/items')
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ ...baseCreatePayload, condition: 'new', category: 'outerwear' });

      expect(res.status).toBe(201);
      expect(res.body.data.pointsValue).toBe(calculateItemPoints('new', 'outerwear'));
    });

    it('cannot be used to set status, adminNotes or an arbitrary pointsValue', async () => {
      const res = await request(app)
        .post('/api/items')
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({
          ...baseCreatePayload,
          status: 'available',
          adminNotes: 'self-approved',
          pointsValue: 9999
        });

      expect(res.status).toBe(201);
      expect(res.body.data.status).toBe('pending');
      expect(res.body.data.adminNotes).toBeUndefined();
      expect(res.body.data.pointsValue).toBe(calculateItemPoints('good', 'tops'));
    });
  });

  describe('PUT /api/items/:id', () => {
    /** Mock Item.findById with a stored document so updateItem can mutate and save it. */
    const mockStoredItem = (overrides = {}) => {
      const stored = {
        _id: ITEM_ID,
        userId: OWNER_ID,
        title: 'Linen summer shirt',
        description: 'Light linen shirt worn twice, no stains or repairs.',
        category: 'tops',
        size: 'M',
        condition: 'good',
        gender: 'unisex',
        pointsValue: calculateItemPoints('good', 'tops'),
        status: 'pending',
        adminNotes: 'approved note',
        swapHistory: [{ swapId: new mongoose.Types.ObjectId(), type: 'swap' }],
        save: jest.fn().mockImplementation(async function mockSave() {
          return stored;
        }),
        ...overrides
      };
      jest.spyOn(Item, 'findById').mockResolvedValue(stored);
      return stored;
    };

    it('ignores status, userId, pointsValue, adminNotes and swapHistory', async () => {
      const stored = mockStoredItem();
      const swapHistoryLength = stored.swapHistory.length;

      const res = await request(app)
        .put(`/api/items/${ITEM_ID}`)
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({
          title: 'Renamed linen shirt',
          status: 'available',
          userId: OTHER_USER_ID,
          pointsValue: 9999,
          adminNotes: 'self-approved',
          swapHistory: []
        });

      expect(res.status).toBe(200);
      expect(stored.title).toBe('Renamed linen shirt');
      expect(stored.status).toBe('pending');
      expect(String(stored.userId)).toBe(OWNER_ID);
      expect(stored.pointsValue).toBe(calculateItemPoints('good', 'tops'));
      expect(stored.adminNotes).toBe('approved note');
      expect(stored.swapHistory).toHaveLength(swapHistoryLength);
    });

    it('recomputes pointsValue when the condition changes', async () => {
      const stored = mockStoredItem();

      const res = await request(app)
        .put(`/api/items/${ITEM_ID}`)
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ condition: 'new', pointsValue: 9999 });

      expect(res.status).toBe(200);
      expect(stored.pointsValue).toBe(calculateItemPoints('new', 'tops'));
    });

    it('recomputes pointsValue when the category changes', async () => {
      const stored = mockStoredItem();

      const res = await request(app)
        .put(`/api/items/${ITEM_ID}`)
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ category: 'outerwear' });

      expect(res.status).toBe(200);
      expect(stored.pointsValue).toBe(calculateItemPoints('good', 'outerwear'));
    });

    it('keeps the current moderation state when an approved item is edited', async () => {
      const stored = mockStoredItem({ status: 'available' });

      const res = await request(app)
        .put(`/api/items/${ITEM_ID}`)
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ title: 'Edited after approval' });

      expect(res.status).toBe(200);
      expect(stored.status).toBe('available');
    });

    it('answers 403 for a non-owner and does not save', async () => {
      const stored = mockStoredItem({ userId: OTHER_USER_ID });

      const res = await request(app)
        .put(`/api/items/${ITEM_ID}`)
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ title: 'Not my item' });

      expect(res.status).toBe(403);
      expect(stored.title).toBe('Linen summer shirt');
      expect(stored.save).not.toHaveBeenCalled();
    });

    it('returns the generic 500 message for an unexpected error', async () => {
      jest.spyOn(Item, 'findById').mockRejectedValue(new Error('boom: database exploded'));

      const res = await request(app)
        .put(`/api/items/${ITEM_ID}`)
        .set('Authorization', `Bearer ${tokenFor(OWNER_ID)}`)
        .send({ title: 'Anything' });

      expect(res.status).toBe(500);
      expect(res.body.message).toBe(MESSAGES.SERVER_ERROR);
      expect(res.body.message).not.toContain('boom');
    });
  });
});
