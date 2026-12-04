const User = require('../models/User');
const PointsTransaction = require('../models/PointsTransaction');
const { generatePagination } = require('../utils/helpers');
const { PAGINATION } = require('../utils/constants');
const { computePointsTotals } = require('../utils/pointsTotals');

/**
 * The error for an admin points change aimed at a member who does not exist.
 * @returns {Error & {statusCode: number}} a 404 error
 */
const userNotFoundError = () => Object.assign(new Error('User not found'), { statusCode: 404 });

class PointsService {
  // Add points to user
  async addPoints(userId, amount, description, options = {}) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      // Update user points
      const newBalance = user.points + amount;
      await User.findByIdAndUpdate(userId, { points: newBalance });

      // Create transaction record
      const transaction = await PointsTransaction.createTransaction(
        userId,
        'earned',
        amount,
        description,
        {
          balance: newBalance,
          relatedItemId: options.relatedItemId,
          relatedSwapId: options.relatedSwapId,
          metadata: options.metadata
        }
      );

      return { user, transaction };
    } catch (error) {
      throw error;
    }
  }

  // Deduct points from user
  async deductPoints(userId, amount, description, options = {}) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      // Check if user has enough points
      if (user.points < amount) {
        throw new Error('Insufficient points');
      }

      // Update user points
      const newBalance = user.points - amount;
      await User.findByIdAndUpdate(userId, { points: newBalance });

      // Create transaction record
      const transaction = await PointsTransaction.createTransaction(
        userId,
        'spent',
        amount,
        description,
        {
          balance: newBalance,
          relatedItemId: options.relatedItemId,
          relatedSwapId: options.relatedSwapId,
          metadata: options.metadata
        }
      );

      return { user, transaction };
    } catch (error) {
      throw error;
    }
  }

  // Transfer points between users
  async transferPoints(fromUserId, toUserId, amount, description, options = {}) {
    try {
      const fromUser = await User.findById(fromUserId);
      const toUser = await User.findById(toUserId);

      if (!fromUser || !toUser) {
        throw new Error('User not found');
      }

      // Check if sender has enough points
      if (fromUser.points < amount) {
        throw new Error('Insufficient points');
      }

      // Update both users' points
      const fromUserNewBalance = fromUser.points - amount;
      const toUserNewBalance = toUser.points + amount;

      await User.findByIdAndUpdate(fromUserId, { points: fromUserNewBalance });
      await User.findByIdAndUpdate(toUserId, { points: toUserNewBalance });

      // Create transaction records
      const fromTransaction = await PointsTransaction.createTransaction(
        fromUserId,
        'sent',
        amount,
        `Sent: ${description}`,
        {
          balance: fromUserNewBalance,
          relatedItemId: options.relatedItemId,
          relatedSwapId: options.relatedSwapId,
          metadata: options.metadata
        }
      );

      const toTransaction = await PointsTransaction.createTransaction(
        toUserId,
        'received',
        amount,
        `Received: ${description}`,
        {
          balance: toUserNewBalance,
          relatedItemId: options.relatedItemId,
          relatedSwapId: options.relatedSwapId,
          metadata: options.metadata
        }
      );

      return { fromTransaction, toTransaction };
    } catch (error) {
      throw error;
    }
  }

  // Get user's points history
  async getPointsHistory(userId, page = 1, limit = 10) {
    try {
      const skip = (page - 1) * limit;

      const transactions = await PointsTransaction.find({ userId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const total = await PointsTransaction.countDocuments({ userId });
      const pagination = generatePagination(page, limit, total);

      return { transactions, pagination };
    } catch (error) {
      throw error;
    }
  }

  /**
   * The signed-in member's own points ledger for the points history page.
   *
   * Entries are newest first and paginated; totals are lifetime figures that do
   * not change with the type filter, so the summary stays stable while the
   * member narrows the list.
   *
   * @param {string} userId the member whose ledger is read (always the caller)
   * @param {object} options page, limit (clamped to PAGINATION.MAX_LIMIT) and
   *   types (array of transaction types to list; empty means all)
   * @returns {Promise<{entries: object[], totals: object, pagination: object}>}
   */
  async getMyHistory(userId, { page = PAGINATION.DEFAULT_PAGE, limit = PAGINATION.DEFAULT_LIMIT, types = [] } = {}) {
    const safePage = Math.max(1, Math.floor(Number(page)) || PAGINATION.DEFAULT_PAGE);
    const safeLimit = Math.min(
      Math.max(1, Math.floor(Number(limit)) || PAGINATION.DEFAULT_LIMIT),
      PAGINATION.MAX_LIMIT
    );

    const listQuery = { userId };
    if (types.length > 0) {
      listQuery.type = { $in: types };
    }

    const [rows, total, user, lifetimeTotals] = await Promise.all([
      PointsTransaction.find(listQuery)
        // _id breaks ties so rows written in the same millisecond keep a stable order.
        .sort({ createdAt: -1, _id: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .populate('relatedItemId', 'title')
        .populate('relatedSwapId', 'status type')
        .lean(),
      PointsTransaction.countDocuments(listQuery),
      User.findById(userId).select('points').lean(),
      computePointsTotals(userId)
    ]);

    const totals = { balance: user ? user.points : 0, ...lifetimeTotals };

    const entries = rows.map((row) => ({
      id: String(row._id),
      type: row.type,
      amount: row.amount,
      balance: row.balance,
      description: row.description,
      createdAt: row.createdAt,
      relatedItem: row.relatedItemId
        ? { id: String(row.relatedItemId._id), title: row.relatedItemId.title }
        : null,
      relatedSwap: row.relatedSwapId
        ? { id: String(row.relatedSwapId._id), status: row.relatedSwapId.status, type: row.relatedSwapId.type }
        : null
    }));

    return {
      entries,
      totals,
      pagination: generatePagination(safePage, safeLimit, total)
    };
  }

  // Get user's current points balance
  async getPointsBalance(userId) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      return {
        points: user.points,
        userId: user._id
      };
    } catch (error) {
      throw error;
    }
  }

  // Calculate points for item upload
  async calculateUploadPoints(itemData) {
    try {
      const { condition, category } = itemData;
      
      // Base points calculation
      let basePoints = 0;
      
      switch (category) {
        case 'tops':
          basePoints = 50;
          break;
        case 'bottoms':
          basePoints = 60;
          break;
        case 'dresses':
          basePoints = 80;
          break;
        case 'outerwear':
          basePoints = 100;
          break;
        case 'shoes':
          basePoints = 70;
          break;
        case 'accessories':
          basePoints = 30;
          break;
        default:
          basePoints = 50;
      }

      // Apply condition multiplier
      let conditionMultiplier = 1;
      switch (condition) {
        case 'new':
          conditionMultiplier = 1.0;
          break;
        case 'like-new':
          conditionMultiplier = 0.9;
          break;
        case 'good':
          conditionMultiplier = 0.7;
          break;
        case 'fair':
          conditionMultiplier = 0.5;
          break;
        case 'worn':
          conditionMultiplier = 0.3;
          break;
        default:
          conditionMultiplier = 0.5;
      }

      return Math.round(basePoints * conditionMultiplier);
    } catch (error) {
      throw error;
    }
  }

  /**
   * Adds bonus points to a member (admin action).
   * @param {string} userId the member
   * @param {number} amount whole number of points, already validated as positive
   * @param {string} reason shown in the member's points history
   * @param {object} options adminId and optional related item/swap ids
   * @returns {Promise<{user: object, transaction: object}>} the updated user and the history entry
   */
  async awardBonusPoints(userId, amount, reason, options = {}) {
    // $inc is atomic, so two admins acting at once cannot overwrite each other.
    const user = await User.findByIdAndUpdate(userId, { $inc: { points: amount } }, { new: true });
    if (!user) {
      throw userNotFoundError();
    }

    const transaction = await PointsTransaction.createTransaction(
      userId,
      'bonus',
      amount,
      `Bonus: ${reason}`,
      {
        balance: user.points,
        relatedItemId: options.relatedItemId,
        relatedSwapId: options.relatedSwapId,
        metadata: { source: 'bonus', reason, adminId: options.adminId }
      }
    );

    return { user, transaction };
  }

  /**
   * Takes points from a member (admin action), never below zero.
   * @param {string} userId the member
   * @param {number} amount whole number of points, already validated as positive
   * @param {string} reason shown in the member's points history
   * @param {object} options adminId and optional related item/swap ids
   * @returns {Promise<{user: object, transaction: object}>} the updated user and the history entry
   */
  async applyPenalty(userId, amount, reason, options = {}) {
    // One atomic update: points = max(0, points - amount). It returns the
    // document from before the change, so we know what was really taken.
    const before = await User.findByIdAndUpdate(
      userId,
      [{ $set: { points: { $max: [0, { $subtract: ['$points', amount] }] } } }],
      { new: false }
    );
    if (!before) {
      throw userNotFoundError();
    }
    const taken = Math.min(amount, before.points);
    const user = await User.findById(userId);

    const transaction = await PointsTransaction.createTransaction(
      userId,
      'penalty',
      taken,
      `Penalty: ${reason}`,
      {
        balance: user.points,
        relatedItemId: options.relatedItemId,
        relatedSwapId: options.relatedSwapId,
        metadata: { source: 'penalty', reason, adminId: options.adminId }
      }
    );

    return { user, transaction };
  }

  // Get points statistics
  async getPointsStats(userId) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      // Get transaction statistics
      const stats = await PointsTransaction.aggregate([
        { $match: { userId: user._id } },
        {
          $group: {
            _id: '$type',
            total: { $sum: '$amount' },
            count: { $sum: 1 }
          }
        }
      ]);

      const statsMap = {};
      stats.forEach(stat => {
        statsMap[stat._id] = {
          total: stat.total,
          count: stat.count
        };
      });

      return {
        currentBalance: user.points,
        stats: statsMap
      };
    } catch (error) {
      throw error;
    }
  }
}

module.exports = new PointsService(); 