const { serviceErrorResponse } = require('../utils/serviceError');
const User = require('../models/User');
const Item = require('../models/Item');
const Swap = require('../models/Swap');
const AdminAction = require('../models/AdminAction');
const pointsService = require('../services/pointsService');
const itemService = require('../services/itemService');
const ratingService = require('../services/ratingService');
const { successResponse, errorResponse, notFoundResponse } = require('../utils/response');
const { MESSAGES } = require('../utils/constants');

const handleAdminError = (res, error) => {
  const statusCode = error.statusCode || 500;
  const message = statusCode >= 500 ? MESSAGES.SERVER_ERROR : error.message;
  return errorResponse(res, message, statusCode);
};

const DELETED_STATUS = 'deleted';

/**
 * Answers when a status change matched no user: 404 if there is no such user,
 * 409 if the account was deleted by its owner (that cannot be undone).
 * @param {object} res Express response
 * @param {string} id the user the admin acted on
 * @returns {Promise<object>} the sent response
 */
const answerUnchangeableUser = async (res, id) => {
  const isPresent = await User.exists({ _id: id });
  return isPresent
    ? errorResponse(res, 'This account was deleted by its owner and cannot be changed', 409)
    : notFoundResponse(res, 'User not found');
};

class AdminController {
  // Get admin dashboard stats
  async getDashboard(req, res) {
    try {
      const [
        totalUsers,
        totalItems,
        totalSwaps,
        pendingItems,
        activeUsers,
        completedSwaps
      ] = await Promise.all([
        User.countDocuments(),
        Item.countDocuments(),
        Swap.countDocuments(),
        Item.countDocuments({ status: 'pending' }),
        User.countDocuments({ status: 'active' }),
        Swap.countDocuments({ status: 'completed' })
      ]);

      const stats = {
        totalUsers,
        totalItems,
        totalSwaps,
        pendingItems,
        activeUsers,
        completedSwaps
      };

      return successResponse(res, stats);
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Get pending items for moderation
  async getPendingItems(req, res) {
    try {
      const { page = 1, limit = 10 } = req.query;
      const skip = (page - 1) * limit;

      const items = await Item.find({ status: 'pending' })
        .populate('userId', 'firstName lastName username email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();

      const userIds = items.map((it) => it.userId?._id).filter(Boolean);
      const trustMap = await ratingService.getTrustSummariesForUsers(userIds);

      const enrichedItems = items.map((it) => {
        const trust = it.userId ? trustMap.get(String(it.userId._id)) : null;
        return {
          ...it,
          userId: it.userId
            ? {
                ...it.userId,
                rating: trust && trust.ratingCount > 0 ? trust.averageStars : null,
                totalRatings: trust ? trust.ratingCount : 0
              }
            : null
        };
      });

      const total = await Item.countDocuments({ status: 'pending' });
      const pagination = {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: parseInt(limit)
      };

      return successResponse(res, { items: enrichedItems, pagination });
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Get all items (admin view)
  async getAllItems(req, res) {
    try {
      const { page = 1, limit = 10, status, category } = req.query;
      const skip = (page - 1) * limit;

      const query = {};
      if (status) query.status = status;
      if (category) query.category = category;

      const items = await Item.find(query)
        .populate('userId', 'firstName lastName username email')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const total = await Item.countDocuments(query);
      const pagination = {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: parseInt(limit)
      };

      return successResponse(res, { items, pagination });
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Get all users (admin view)
  async getUsers(req, res) {
    try {
      const { page = 1, limit = 10, search, status } = req.query;
      const skip = (page - 1) * limit;

      const query = {};
      if (search) {
        query.$or = [
          { firstName: { $regex: search, $options: 'i' } },
          { lastName: { $regex: search, $options: 'i' } },
          { email: { $regex: search, $options: 'i' } }
        ];
      }
      if (status) query.status = status;

      const users = await User.find(query)
        .select('-password')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean();

      const userIds = users.map((u) => u._id).filter(Boolean);
      const trustMap = await ratingService.getTrustSummariesForUsers(userIds);

      const enrichedUsers = users.map((u) => {
        const trust = trustMap.get(String(u._id));
        return {
          ...u,
          rating: trust && trust.ratingCount > 0 ? trust.averageStars : null,
          totalRatings: trust ? trust.ratingCount : 0
        };
      });

      const total = await User.countDocuments(query);
      const pagination = {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: parseInt(limit)
      };

      return successResponse(res, { users: enrichedUsers, pagination });
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Get all swaps (admin view)
  async getSwaps(req, res) {
    try {
      const { page = 1, limit = 10, status, type } = req.query;
      const skip = (page - 1) * limit;

      const query = {};
      if (status) query.status = status;
      if (type) query.type = type;

      const swaps = await Swap.find(query)
        .populate('itemId', 'title images')
        .populate('requesterId', 'firstName lastName username')
        .populate('itemOwnerId', 'firstName lastName username')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const total = await Swap.countDocuments(query);
      const pagination = {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: parseInt(limit)
      };

      return successResponse(res, { swaps, pagination });
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Get admin actions log
  async getAdminActions(req, res) {
    try {
      const { page = 1, limit = 10 } = req.query;
      const skip = (page - 1) * limit;

      const actions = await AdminAction.find()
        .populate('adminId', 'firstName lastName username')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit);

      const total = await AdminAction.countDocuments();
      const pagination = {
        currentPage: parseInt(page),
        totalPages: Math.ceil(total / limit),
        totalItems: total,
        itemsPerPage: parseInt(limit)
      };

      return successResponse(res, { actions, pagination });
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Approve item
  async approveItem(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;

      const item = await itemService.approveItem(id, adminId, req.body.reviewedAt);
      const populatedItem = await Item.findById(id).populate('userId', 'username').lean();
      const ownerUsername = populatedItem?.userId?.username || 'member';

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'item',
        targetId: id,
        action: 'approve',
        reason: `Approved ${item.title} (${ownerUsername})`,
        details: {
          targetTitle: item.title,
          targetUsername: ownerUsername,
          notes: 'Item approved by admin'
        }
      });

      return successResponse(res, item, 'Item approved successfully');
    } catch (error) {
      return serviceErrorResponse(res, error);
    }
  }

  // Reject item
  async rejectItem(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { reason } = req.body;

      const item = await itemService.rejectItem(id, adminId, reason);
      const populatedItem = await Item.findById(id).populate('userId', 'username').lean();
      const ownerUsername = populatedItem?.userId?.username || 'member';

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'item',
        targetId: id,
        action: 'reject',
        reason: `Rejected ${item.title} (${ownerUsername}): ${reason}`,
        details: {
          targetTitle: item.title,
          targetUsername: ownerUsername,
          notes: reason
        }
      });

      return successResponse(res, item, 'Item rejected successfully');
    } catch (error) {
      return serviceErrorResponse(res, error);
    }
  }

  // Delete item
  async deleteItem(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;

      const item = await Item.findById(id);
      if (!item) {
        return notFoundResponse(res, 'Item not found');
      }

      // Delete the item
      await Item.findByIdAndDelete(id);

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'item',
        targetId: id,
        action: 'delete',
        reason: 'Item deleted by admin'
      });

      return successResponse(res, { message: 'Item deleted successfully' });
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Suspend user
  async suspendUser(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { reason } = req.body;

      const targetUser = await User.findById(id).select('-password');
      if (!targetUser) {
        return notFoundResponse(res, 'User not found');
      }

      if (String(targetUser._id) === String(adminId) || targetUser.isAdmin) {
        return errorResponse(res, 'Admin accounts cannot be suspended', 400);
      }

      const user = await User.findOneAndUpdate(
        { _id: id, status: { $ne: DELETED_STATUS } },
        { status: 'suspended' },
        { new: true }
      ).select('-password');
      if (!user) {
        return await answerUnchangeableUser(res, id);
      }

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'user',
        targetId: id,
        action: 'suspend',
        reason: reason ? `Suspended member @${user.username}: ${reason}` : `Suspended member @${user.username}`,
        details: {
          targetUsername: user.username,
          notes: reason || 'User suspended by admin'
        }
      });

      return successResponse(res, user, 'User suspended successfully');
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Activate user
  async activateUser(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { reason } = req.body;

      const user = await User.findOneAndUpdate(
        { _id: id, status: { $ne: DELETED_STATUS } },
        { status: 'active' },
        { new: true }
      ).select('-password');
      if (!user) {
        return await answerUnchangeableUser(res, id);
      }

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'user',
        targetId: id,
        action: 'activate',
        reason: reason ? `Activated member @${user.username}: ${reason}` : `Activated member @${user.username}`,
        details: {
          targetUsername: user.username,
          notes: reason || 'User activated by admin'
        }
      });

      return successResponse(res, user, 'User activated successfully');
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Ban user
  async banUser(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { reason } = req.body;

      const targetUser = await User.findById(id).select('-password');
      if (!targetUser) {
        return notFoundResponse(res, 'User not found');
      }

      if (String(targetUser._id) === String(adminId) || targetUser.isAdmin) {
        return errorResponse(res, 'Admin accounts cannot be banned', 400);
      }

      const user = await User.findOneAndUpdate(
        { _id: id, status: { $ne: DELETED_STATUS } },
        { status: 'banned' },
        { new: true }
      ).select('-password');
      if (!user) {
        return await answerUnchangeableUser(res, id);
      }

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'user',
        targetId: id,
        action: 'ban',
        reason: reason ? `Banned member @${user.username}: ${reason}` : `Banned member @${user.username}`,
        details: {
          targetUsername: user.username,
          notes: reason || 'User banned by admin'
        }
      });

      return successResponse(res, user, 'User banned successfully');
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Award bonus points
  async awardBonusPoints(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { amount, reason } = req.body;

      const result = await pointsService.awardBonusPoints(id, amount, reason, { adminId });
      const user = await User.findById(id);

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'user',
        targetId: id,
        action: 'bonus',
        reason: `Awarded ${amount} bonus points to @${user?.username || 'member'}: ${reason}`,
        details: {
          targetUsername: user?.username || 'member',
          amount,
          notes: reason
        }
      });

      return successResponse(res, result, 'Bonus points awarded successfully');
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Apply penalty points
  async applyPenalty(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { amount, reason } = req.body;

      const result = await pointsService.applyPenalty(id, amount, reason, { adminId });
      const user = await User.findById(id);

      // Log admin action
      await AdminAction.create({
        adminId,
        targetType: 'user',
        targetId: id,
        action: 'penalty',
        reason: `Applied ${amount} penalty points to @${user?.username || 'member'}: ${reason}`,
        details: {
          targetUsername: user?.username || 'member',
          amount,
          notes: reason
        }
      });

      return successResponse(res, result, 'Penalty applied successfully');
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Get system statistics
  async getSystemStats(req, res) {
    try {
      const [
        totalUsers,
        activeUsers,
        suspendedUsers,
        bannedUsers,
        totalItems,
        availableItems,
        pendingItems,
        totalSwaps,
        completedSwaps,
        pendingSwaps
      ] = await Promise.all([
        User.countDocuments(),
        User.countDocuments({ status: 'active' }),
        User.countDocuments({ status: 'suspended' }),
        User.countDocuments({ status: 'banned' }),
        Item.countDocuments(),
        Item.countDocuments({ status: 'available' }),
        Item.countDocuments({ status: 'pending' }),
        Swap.countDocuments(),
        Swap.countDocuments({ status: 'completed' }),
        Swap.countDocuments({ status: 'pending' })
      ]);

      const stats = {
        users: {
          total: totalUsers,
          active: activeUsers,
          suspended: suspendedUsers,
          banned: bannedUsers
        },
        items: {
          total: totalItems,
          available: availableItems,
          pending: pendingItems
        },
        swaps: {
          total: totalSwaps,
          completed: completedSwaps,
          pending: pendingSwaps
        }
      };

      return successResponse(res, stats);
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // List mismatch reports for admin triage
  async getMismatchReports(req, res) {
    try {
      const { status, page = 1, limit = 20 } = req.query;
      const result = await ratingService.listMismatchReports({ status, page, limit });
      return successResponse(res, result);
    } catch (error) {
      return handleAdminError(res, error);
    }
  }

  // Resolve an open mismatch report as refund or dismiss
  async resolveMismatchReport(req, res) {
    try {
      const { id } = req.params;
      const adminId = req.user._id;
      const { action, adminNotes } = req.body;
      const resolved = await ratingService.resolveMismatchReport(id, adminId, { action, adminNotes });
      return successResponse(res, resolved, `Mismatch report ${action}ed successfully`);
    } catch (error) {
      return handleAdminError(res, error);
    }
  }
}

module.exports = new AdminController(); 