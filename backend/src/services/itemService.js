const Item = require('../models/Item');
const User = require('../models/User');
const swapService = require('./swapService');
const ratingService = require('./ratingService');
const { calculateItemPoints, generatePagination, escapeRegex } = require('../utils/helpers');
const { PAGINATION, STATUS_CODES } = require('../utils/constants');
const Notification = require('../models/Notification');

// Fields the owner may write through the API. Everything else on the Item schema
// (status, userId, pointsValue, adminNotes, swapHistory, ...) is server-owned, so a
// client payload must never assign it directly.
const OWNER_EDITABLE_ITEM_FIELDS = [
  'title',
  'description',
  'category',
  'subcategory',
  'brand',
  'colour',
  'material',
  'size',
  'fit',
  'condition',
  'gender',
  'ageGroup',
  'season',
  'style',
  'tags',
  'measurements',
  'location'
];

// Create supports image uploads (POST has the upload middleware), so uploaded
// images are the one extra field the create path may write.
const CREATE_ITEM_FIELDS = [...OWNER_EDITABLE_ITEM_FIELDS, 'images'];

/**
 * Return a copy of `payload` containing only the allowlisted fields.
 * Unknown and server-owned keys are dropped silently; validation has already
 * checked the types of the keys that survive.
 */
const pickAllowedFields = (payload, allowedFields) => {
  const picked = {};
  if (!payload || typeof payload !== 'object') return picked;
  for (const field of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(payload, field)) {
      picked[field] = payload[field];
    }
  }
  return picked;
};

/** Build an error that carries the HTTP status the controller should answer with. */
const httpError = (statusCode, message) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

// Condition and category both feed the points formula, so a change to either
// must refresh the server-computed value.
const POINTS_DRIVING_FIELDS = ['condition', 'category'];

const attachOwnerTrustSummaries = async (records) => {
  const isSingle = !Array.isArray(records);
  const list = isSingle ? (records ? [records] : []) : records;
  if (list.length === 0) return records;

  const ownerIds = list
    .map((item) => (item.userId && item.userId._id ? item.userId._id : item.userId))
    .filter(Boolean);
  const summaryMap = await ratingService.getTrustSummariesForUsers(ownerIds);

  const enriched = list.map((item) => {
    const plain = typeof item.toObject === 'function' ? item.toObject() : { ...item };
    if (plain.userId && typeof plain.userId === 'object' && plain.userId._id) {
      const summary = summaryMap.get(String(plain.userId._id)) || {
        averageStars: 0,
        ratingCount: 0
      };
      plain.userId = {
        ...plain.userId,
        trustSummary: {
          averageStars: summary.averageStars,
          ratingCount: summary.ratingCount
        }
      };
    }
    return plain;
  });

  return isSingle ? enriched[0] : enriched;
};

const SORT_PRESETS = {
  newest: { createdAt: -1 },
  points_asc: { pointsValue: 1, createdAt: -1 },
  points_desc: { pointsValue: -1, createdAt: -1 }
};

const ALLOWED_LEGACY_SORT_FIELDS = new Set(['createdAt', 'pointsValue', 'title']);

const parseFilterTokens = (raw) => {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(',')
    .map((token) => token.trim())
    .filter(Boolean);
};

const buildExactOrInFilter = (raw, caseInsensitive = false) => {
  const tokens = parseFilterTokens(raw);
  if (tokens.length === 0) return null;
  const normalized = caseInsensitive
    ? tokens.map((token) => new RegExp(`^${escapeRegex(token)}$`, 'i'))
    : tokens;
  return normalized.length === 1 ? normalized[0] : { $in: normalized };
};

const resolveSortSpec = (sortOptions = {}) => {
  if (typeof sortOptions === 'string' && SORT_PRESETS[sortOptions]) {
    return SORT_PRESETS[sortOptions];
  }
  if (sortOptions && typeof sortOptions === 'object') {
    if (sortOptions.sort && SORT_PRESETS[sortOptions.sort]) {
      return SORT_PRESETS[sortOptions.sort];
    }
    if (sortOptions.sortBy && ALLOWED_LEGACY_SORT_FIELDS.has(sortOptions.sortBy)) {
      const dir = sortOptions.sortOrder === 'asc' ? 1 : -1;
      return { [sortOptions.sortBy]: dir };
    }
  }
  return SORT_PRESETS.newest;
};

class ItemService {
  // Create new item
  async createItem(userId, itemData) {
    try {
      // The server owns pointsValue: compute it from the validated condition and
      // category and ignore any client value, so a listing cannot inflate its worth.
      const item = new Item({
        ...pickAllowedFields(itemData, CREATE_ITEM_FIELDS),
        pointsValue: calculateItemPoints(itemData.condition, itemData.category),
        userId
      });

      await item.save();

      // Update user stats
      await User.findByIdAndUpdate(userId, {
        $inc: { 'stats.itemsUploaded': 1 }
      });

      return item;
    } catch (error) {
      throw error;
    }
  }

  // Get items with filtering and pagination
  async getItems(filters = {}, page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, sortOptions = 'newest') {
    try {
      await swapService.expirePendingSwaps();

      const safePage = Math.max(1, Number.isFinite(Number(page)) ? Math.floor(Number(page)) : PAGINATION.DEFAULT_PAGE);
      const safeLimit = Math.min(
        Math.max(1, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : PAGINATION.DEFAULT_LIMIT),
        PAGINATION.MAX_LIMIT
      );

      const query = { status: 'available' };

      const categoryFilter = buildExactOrInFilter(filters.category);
      if (categoryFilter) query.category = categoryFilter;

      const conditionFilter = buildExactOrInFilter(filters.condition);
      if (conditionFilter) query.condition = conditionFilter;

      const genderFilter = buildExactOrInFilter(filters.gender);
      if (genderFilter) query.gender = genderFilter;

      const sizeFilter = buildExactOrInFilter(filters.size);
      if (sizeFilter) query.size = sizeFilter;

      const colourFilter = buildExactOrInFilter(filters.colour, true);
      if (colourFilter) query.colour = colourFilter;

      const materialFilter = buildExactOrInFilter(filters.material, true);
      if (materialFilter) query.material = materialFilter;

      if (typeof filters.brand === 'string' && filters.brand.trim()) {
        query.brand = new RegExp(escapeRegex(filters.brand.trim()), 'i');
      }

      if (Number.isFinite(filters.minPoints)) {
        query.pointsValue = { $gte: filters.minPoints };
      }
      if (Number.isFinite(filters.maxPoints)) {
        query.pointsValue = { ...(query.pointsValue || {}), $lte: filters.maxPoints };
      }

      if (typeof filters.search === 'string' && filters.search.trim()) {
        const searchRegex = new RegExp(escapeRegex(filters.search.trim()), 'i');
        query.$or = [
          { title: searchRegex },
          { description: searchRegex },
          { brand: searchRegex },
          { material: searchRegex },
          { colour: searchRegex },
          { tags: searchRegex }
        ];
      }

      const sortSpec = resolveSortSpec(sortOptions);
      const skip = (safePage - 1) * safeLimit;

      const items = await Item.find(query)
        .populate('userId', 'firstName lastName username')
        .sort(sortSpec)
        .skip(skip)
        .limit(safeLimit);

      const total = await Item.countDocuments(query);
      const pagination = generatePagination(safePage, safeLimit, total);

      const enrichedItems = await attachOwnerTrustSummaries(items);
      return { items: enrichedItems, pagination };
    } catch (error) {
      throw error;
    }
  }

  // Get item by ID
  async getItemById(itemId) {
    try {
      await swapService.expirePendingSwaps();

      const item = await Item.findById(itemId)
        .populate('userId', 'firstName lastName username profile createdAt');

      if (!item) {
        throw httpError(STATUS_CODES.NOT_FOUND, 'Item not found');
      }

      return await attachOwnerTrustSummaries(item);
    } catch (error) {
      throw error;
    }
  }

  // Update item
  async updateItem(itemId, userId, updateData) {
    try {
      const item = await Item.findById(itemId);
      if (!item) {
        throw httpError(STATUS_CODES.NOT_FOUND, 'Item not found');
      }

      // Check ownership
      if (item.userId.toString() !== String(userId)) {
        throw httpError(STATUS_CODES.FORBIDDEN, 'Not authorized to update this item');
      }

      // Only owner-editable fields are copied; status, userId, pointsValue,
      // adminNotes, swapHistory and the rest stay server-owned. Editing does not
      // re-enter moderation today, so an approved item keeps its current status.
      const updates = pickAllowedFields(updateData, OWNER_EDITABLE_ITEM_FIELDS);
      Object.assign(item, updates);

      if (POINTS_DRIVING_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(updates, field))) {
        item.pointsValue = calculateItemPoints(item.condition, item.category);
      }

      await item.save();

      return item;
    } catch (error) {
      throw error;
    }
  }

  // Delete item
  async deleteItem(itemId, userId) {
    try {
      const item = await Item.findById(itemId);
      if (!item) {
        throw httpError(STATUS_CODES.NOT_FOUND, 'Item not found');
      }

      // Check ownership
      if (item.userId.toString() !== userId) {
        throw httpError(STATUS_CODES.FORBIDDEN, 'Not authorized to delete this item');
      }

      await Item.findByIdAndDelete(itemId);

      // Update user stats
      await User.findByIdAndUpdate(userId, {
        $inc: { 'stats.itemsUploaded': -1 }
      });

      return { message: 'Item deleted successfully' };
    } catch (error) {
      throw error;
    }
  }

  // Get user's items
  async getUserItems(userId, page = 1, limit = 10) {
    try {
      await swapService.expirePendingSwaps();

      const skip = (page - 1) * limit;

      const items = await Item.find({ userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const total = await Item.countDocuments({ userId });
      const pagination = generatePagination(page, limit, total);

      return { items, pagination };
    } catch (error) {
      throw error;
    }
  }

  // Approve item (admin function)
  async approveItem(itemId, adminId) {
    try {
      const item = await Item.findById(itemId);
      if (!item) {
        throw httpError(STATUS_CODES.NOT_FOUND, 'Item not found');
      }

      // Update item status
      item.status = 'available';
      await item.save();

      // Create notification for user
      await Notification.createNotification(
        item.userId,
        'item_approved',
        'Item Approved',
        `Your item "${item.title}" has been approved and is now available for swapping!`,
        { itemId: item._id }
      );

      return item;
    } catch (error) {
      throw error;
    }
  }

  // Reject item (admin function)
  async rejectItem(itemId, adminId, reason) {
    try {
      const item = await Item.findById(itemId);
      if (!item) {
        throw httpError(STATUS_CODES.NOT_FOUND, 'Item not found');
      }

      // Update item status
      item.status = 'rejected';
      item.adminNotes = reason;
      await item.save();

      // Create notification for user
      await Notification.createNotification(
        item.userId,
        'item_rejected',
        'Item Rejected',
        `Your item "${item.title}" has been rejected. Reason: ${reason}`,
        { itemId: item._id }
      );

      return item;
    } catch (error) {
      throw error;
    }
  }

  // Get featured items
  async getFeaturedItems(limit = 8) {
    try {
      const items = await Item.find({ status: 'available' })
        .populate('userId', 'firstName lastName username')
        .sort({ createdAt: -1 })
        .limit(limit);

      return await attachOwnerTrustSummaries(items);
    } catch (error) {
      throw error;
    }
  }

  // Search items
  async searchItems(searchTerm, filters = {}, page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT) {
    try {
      const safePage = Math.max(1, Number.isFinite(Number(page)) ? Math.floor(Number(page)) : PAGINATION.DEFAULT_PAGE);
      const safeLimit = Math.min(
        Math.max(1, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : PAGINATION.DEFAULT_LIMIT),
        PAGINATION.MAX_LIMIT
      );
      const query = { status: 'available' };
      const searchRegex = new RegExp(escapeRegex(String(searchTerm).trim()), 'i');

      query.$or = [
        { title: searchRegex },
        { description: searchRegex },
        { brand: searchRegex },
        { material: searchRegex },
        { colour: searchRegex },
        { tags: searchRegex }
      ];

      // Apply additional filters
      const categoryFilter = buildExactOrInFilter(filters.category);
      if (categoryFilter) query.category = categoryFilter;
      const conditionFilter = buildExactOrInFilter(filters.condition);
      if (conditionFilter) query.condition = conditionFilter;
      const genderFilter = buildExactOrInFilter(filters.gender);
      if (genderFilter) query.gender = genderFilter;

      const skip = (safePage - 1) * safeLimit;

      const items = await Item.find(query)
        .populate('userId', 'firstName lastName username')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(safeLimit);

      const total = await Item.countDocuments(query);
      const pagination = generatePagination(safePage, safeLimit, total);

      const enrichedItems = await attachOwnerTrustSummaries(items);
      return { items: enrichedItems, pagination };
    } catch (error) {
      throw error;
    }
  }
}

module.exports = new ItemService(); 