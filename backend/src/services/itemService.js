const Item = require('../models/Item');
const User = require('../models/User');
const swapService = require('./swapService');
const ratingService = require('./ratingService');
const { calculateItemPoints, generatePagination, escapeRegex } = require('../utils/helpers');
const { PAGINATION, STATUS_CODES, ITEM_STATUSES } = require('../utils/constants');
const { pickCreatableItemFields, pickEditableItemFields } = require('../utils/editableItem');
const Notification = require('../models/Notification');

// Once a listing is part of a swap or redemption its details must not change.
const EDITABLE_ITEM_STATUSES = [
  ITEM_STATUSES.PENDING,
  ITEM_STATUSES.APPROVED,
  ITEM_STATUSES.REJECTED,
  ITEM_STATUSES.AVAILABLE
];
// A listing can be deleted only while it could still be edited: never once
// it is reserved, swapped or redeemed, because a swap points at it.
const DELETABLE_ITEM_STATUSES = EDITABLE_ITEM_STATUSES;
const NOT_EDITABLE_MESSAGE = 'This listing is part of a swap or redemption and cannot be edited';

/**
 * Builds an error the controller answers with its own status and message.
 * @param {string} message text shown to the member
 * @param {number} statusCode HTTP status to answer with
 * @returns {Error} the error, carrying statusCode
 */
const itemError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

/**
 * Explains why an admin decision matched no listing.
 * @param {string} itemId the listing the admin acted on
 * @returns {Promise<Error>} 404 when it is gone, otherwise 409
 */
const undecidableError = async (itemId) => {
  const isPresent = await Item.exists({ _id: itemId });
  return isPresent
    ? itemError('This listing changed since you opened it. Reload and review it again.', STATUS_CODES.CONFLICT)
    : itemError('Item not found', STATUS_CODES.NOT_FOUND);
};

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
      const allowedFields = pickCreatableItemFields(itemData);

      // The server always sets the price, and the model starts every listing as pending.
      const item = new Item({
        ...allowedFields,
        pointsValue: calculateItemPoints(allowedFields.condition, allowedFields.category),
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
        throw new Error('Item not found');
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
        throw itemError('Item not found', STATUS_CODES.NOT_FOUND);
      }

      // Check ownership
      if (item.userId.toString() !== String(userId)) {
        throw itemError('Not authorized to update this item', STATUS_CODES.FORBIDDEN);
      }

      if (!EDITABLE_ITEM_STATUSES.includes(item.status)) {
        throw itemError(NOT_EDITABLE_MESSAGE, STATUS_CODES.CONFLICT);
      }

      const changes = pickEditableItemFields(updateData);
      if (Object.keys(changes).length === 0) {
        return item;
      }

      // Save only if the status is still the one just read, so an edit cannot
      // overwrite a reservation made in between.
      item.$where = { status: item.status };
      Object.assign(item, changes);
      // Edited content has not been reviewed yet.
      item.status = ITEM_STATUSES.PENDING;
      if (changes.condition !== undefined || changes.category !== undefined) {
        item.pointsValue = calculateItemPoints(item.condition, item.category);
      }
      await item.save();

      return item;
    } catch (error) {
      if (error.name === 'DocumentNotFoundError') {
        throw itemError(NOT_EDITABLE_MESSAGE, STATUS_CODES.CONFLICT);
      }
      throw error;
    }
  }

  // Delete item
  async deleteItem(itemId, userId) {
    try {
      const item = await Item.findById(itemId);
      if (!item) {
        throw Object.assign(new Error('Item not found'), { statusCode: 404 });
      }

      // Both sides as text: userId may arrive as an ObjectId, and an ObjectId
      // is never !== -equal to a string, which used to lock owners out too.
      if (String(item.userId) !== String(userId)) {
        throw Object.assign(new Error('Not authorized to delete this item'), { statusCode: 403 });
      }

      // Only listings that never entered a swap can go; the status filter makes
      // the check and the delete one step, so a request landing now cannot slip in.
      const deleted = await Item.findOneAndDelete({
        _id: itemId,
        userId: item.userId,
        status: { $in: DELETABLE_ITEM_STATUSES }
      });
      if (!deleted) {
        throw Object.assign(
          new Error('This item is part of a swap and cannot be deleted'),
          { statusCode: 409 }
        );
      }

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
  async approveItem(itemId, adminId, reviewedAt) {
    try {
      const reviewedDate = typeof reviewedAt === 'string' ? new Date(reviewedAt) : new Date(NaN);
      if (Number.isNaN(reviewedDate.getTime())) {
        throw itemError('Send the updatedAt of the version you reviewed', STATUS_CODES.BAD_REQUEST);
      }

      // Matching updatedAt approves exactly what the admin saw: an edit made
      // after they opened it, or a listing already in a swap, matches nothing.
      const item = await Item.findOneAndUpdate(
        { _id: itemId, status: ITEM_STATUSES.PENDING, updatedAt: reviewedDate },
        { $set: { status: ITEM_STATUSES.AVAILABLE } },
        { new: true }
      );
      if (!item) {
        throw await undecidableError(itemId);
      }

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
      const item = await Item.findOneAndUpdate(
        { _id: itemId, status: { $in: EDITABLE_ITEM_STATUSES } },
        { $set: { status: ITEM_STATUSES.REJECTED, adminNotes: reason } },
        { new: true, runValidators: true }
      );
      if (!item) {
        throw await undecidableError(itemId);
      }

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