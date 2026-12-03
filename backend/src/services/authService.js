const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const Item = require('../models/Item');
const Swap = require('../models/Swap');
const Rating = require('../models/Rating');
const { generateToken } = require('../config/jwt');
const Notification = require('../models/Notification');
const PointsTransaction = require('../models/PointsTransaction');
const swapService = require('./swapService');
const ratingService = require('./ratingService');
const {
  POINTS_TRANSACTION_TYPES,
  STARTER_POINTS,
  STATUS_CODES,
  SWAP_STATUSES,
  ITEM_STATUSES
} = require('../utils/constants');
const {
  pickEditableProfileFields,
  toProfileUpdateError,
  applyProfileUpdate,
  demoAccountError
} = require('../utils/editableProfile');
const { computePointsTotals } = require('../utils/pointsTotals');

// A swap in one of these states still needs both members, so it blocks deletion.
const OPEN_SWAP_STATUSES = [SWAP_STATUSES.PENDING, SWAP_STATUSES.ACCEPTED];
// Listings that never changed hands are removed with the account. Swapped and
// redeemed ones stay because other members' swap history points at them.
const REMOVABLE_ITEM_STATUSES = [
  ITEM_STATUSES.PENDING,
  ITEM_STATUSES.APPROVED,
  ITEM_STATUSES.REJECTED,
  ITEM_STATUSES.AVAILABLE
];
const DELETED_STATUS = 'deleted';
// Decline-then-remove passes during deletion (see deleteAccount).
const CLEANUP_ROUNDS = 2;
// 32 random bytes = a password nobody knows, so the old account can never sign in.
const UNUSABLE_PASSWORD_BYTES = 32;

/**
 * Builds an error the controller turns into a 4xx answer with this message.
 * @param {string} message text shown to the member
 * @param {number} statusCode HTTP status to answer with
 * @returns {Error} the error, carrying statusCode
 */
const clientError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

class AuthService {
  // Register new user and record starter points in a single rollback-safe flow
  async register(userData) {
    const normalizedEmail = String(userData.email || '').trim().toLowerCase();
    const normalizedUsername = String(userData.username || '').trim();

    const existingUser = await User.findOne({
      $or: [
        { email: normalizedEmail },
        { username: normalizedUsername }
      ]
    });
    if (existingUser) {
      const dupError = new Error(
        existingUser.email === normalizedEmail
          ? 'User with this email already exists'
          : 'Username already taken'
      );
      dupError.statusCode = 400;
      throw dupError;
    }

    const firstName = normalizedUsername.charAt(0).toUpperCase() + normalizedUsername.slice(1);
    const lastName = 'User';

    // Start new user at 0 points, record ledger entry, then credit balance
    const user = new User({
      username: normalizedUsername,
      email: normalizedEmail,
      password: userData.password,
      firstName,
      lastName,
      points: 0
    });

    try {
      await user.save();
    } catch (saveError) {
      if (saveError.code === 11000) {
        const dupError = new Error('User with this email or username already exists');
        dupError.statusCode = 400;
        throw dupError;
      }
      throw saveError;
    }

    let welcomeTransaction = null;
    try {
      welcomeTransaction = await PointsTransaction.createTransaction(
        user._id,
        POINTS_TRANSACTION_TYPES.BONUS,
        STARTER_POINTS,
        'Welcome points',
        {
          balance: STARTER_POINTS,
          metadata: {
            source: 'welcome_bonus',
            reason: 'Starter points on account creation'
          }
        }
      );

      user.points = STARTER_POINTS;
      await user.save();
    } catch (creditError) {
      if (welcomeTransaction && welcomeTransaction._id) {
        await PointsTransaction.deleteOne({ _id: welcomeTransaction._id }).catch(() => {});
      }
      await User.findByIdAndDelete(user._id).catch(() => {});
      throw creditError;
    }

    // Create welcome notification without blocking account creation
    try {
      await Notification.createNotification(
        user._id,
        'welcome',
        'Welcome to ReWear!',
        'Thank you for joining our sustainable fashion community. Start by uploading your first item!'
      );
    } catch (_) {
      // Non-fatal notification failure
    }

    const token = generateToken(user._id);

    return {
      user: user.toJSON(),
      token
    };
  }

  // Login user without leaking whether an email exists
  async login(email, password) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = await User.findOne({ email: normalizedEmail }).select('+password');

    const isPasswordValid = user ? await user.comparePassword(password) : false;
    if (!user || !isPasswordValid) {
      const authError = new Error('Invalid email or password');
      authError.statusCode = 401;
      throw authError;
    }

    if (user.status !== 'active') {
      const statusError = new Error('Account is not active');
      statusError.statusCode = 403;
      throw statusError;
    }

    const token = generateToken(user._id);

    return {
      user: user.toJSON(),
      token
    };
  }

  // Get user profile
  async getProfile(userId) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      return user.toJSON();
    } catch (error) {
      throw error;
    }
  }

  // Update user profile
  async updateProfile(userId, updateData) {
    try {
      // Only the member-editable fields are applied; anything else in the body
      // (isAdmin, points, status, email, password...) is dropped here.
      const allowedUpdate = pickEditableProfileFields(updateData);
      const user = await applyProfileUpdate(User, userId, allowedUpdate);
      return user.toJSON();
    } catch (error) {
      throw toProfileUpdateError(error);
    }
  }

  // Change password
  async changePassword(userId, currentPassword, newPassword) {
    try {
      const user = await User.findById(userId).select('+password');
      if (!user) {
        throw new Error('User not found');
      }
      if (user.isDemo) {
        throw demoAccountError();
      }

      // Verify current password
      const isCurrentPasswordValid = await user.comparePassword(currentPassword);
      if (!isCurrentPasswordValid) {
        throw clientError('Current password is incorrect', STATUS_CODES.BAD_REQUEST);
      }

      // Update password
      user.password = newPassword;
      await user.save();

      return { message: 'Password updated successfully' };
    } catch (error) {
      throw error;
    }
  }

  /**
   * Closes the member's own account.
   *
   * The user document is kept (past swaps and ratings reference it) but its
   * personal data is replaced, the email and username are freed for re-use,
   * the password becomes unknowable and the status becomes 'deleted', which
   * the auth middleware and login already refuse.
   *
   * @param {string} userId the signed-in member
   * @param {string} password their current password, to confirm it is really them
   * @returns {Promise<{message: string}>} confirmation text
   * @throws 400 wrong password, 404 no such account, 409 a swap is still open
   */
  async deleteAccount(userId, password) {
    const user = await User.findById(userId).select('+password');
    if (!user || user.status === DELETED_STATUS) {
      throw clientError('User not found', STATUS_CODES.NOT_FOUND);
    }
    if (user.isDemo) {
      throw demoAccountError();
    }

    const isPasswordValid = await user.comparePassword(password);
    if (!isPasswordValid) {
      throw clientError('Password is incorrect', STATUS_CODES.BAD_REQUEST);
    }

    // 1. Claim the account first. From here its logins fail and nobody can
    //    send it a new request, so the check below cannot go stale.
    const claimed = await User.findOneAndUpdate(
      { _id: user._id, status: user.status },
      { $set: { status: DELETED_STATUS } }
    );
    if (!claimed) {
      throw clientError('Your account changed while deleting. Please try again.', STATUS_CODES.CONFLICT);
    }

    const hasOpenSwap = await Swap.exists({
      status: { $in: OPEN_SWAP_STATUSES },
      $or: [{ requesterId: user._id }, { itemOwnerId: user._id }]
    });
    if (hasOpenSwap) {
      // Give the account back exactly as it was.
      await User.updateOne({ _id: user._id }, { $set: { status: user.status } });
      throw clientError(
        'Finish or cancel your open swaps before deleting your account.',
        STATUS_CODES.CONFLICT
      );
    }

    // 2. Scrub personal data straight away, so nothing later in the clean-up
    //    can leave a locked account still holding it.
    const idText = String(user._id);
    // "del_" + 24 hex characters: unique, matches the username rules, and the
    // prefix is reserved so no member can register it.
    user.username = `del_${idText}`;
    // .invalid is a reserved top-level domain, so this address can never receive mail.
    user.email = `deleted-${idText}@deleted.invalid`;
    user.firstName = 'Former';
    user.lastName = 'member';
    user.profile = {};
    // Saved clothing categories and sizes describe the person too.
    user.preferences = { categories: [], sizes: [] };
    user.password = crypto.randomBytes(UNUSABLE_PASSWORD_BYTES).toString('hex');
    user.status = DELETED_STATUS;
    await user.save();
    await Notification.deleteMany({ userId: user._id });

    // 3. Decline any request that was already on its way when the account was
    //    claimed, then remove the listings that never changed hands. Declining
    //    frees a reserved item, so removal must come after it. Two rounds,
    //    because a request already past its checks can still reserve an item
    //    during the first removal; after the claim no new request can start.
    for (let round = 0; round < CLEANUP_ROUNDS; round += 1) {
      await this.declineRequestsLeftBehind(user._id);
      await Item.deleteMany({ userId: user._id, status: { $in: REMOVABLE_ITEM_STATUSES } });
    }

    return { message: 'Your account has been deleted' };
  }

  /**
   * Closes pending requests involving a deleted member: declined when they own
   * the item, cancelled when they asked. Either way held points go back.
   * @param {object} userId the deleted member
   * @returns {Promise<void>}
   */
  async declineRequestsLeftBehind(userId) {
    const leftBehind = await Swap.find({
      status: SWAP_STATUSES.PENDING,
      $or: [{ requesterId: userId }, { itemOwnerId: userId }]
    }).select('itemOwnerId');

    for (const swap of leftBehind) {
      try {
        if (String(swap.itemOwnerId) === String(userId)) {
          await swapService.rejectSwap(swap._id, userId, 'This member deleted their account');
        } else {
          await swapService.cancelSwap(swap._id, userId);
        }
      } catch (error) {
        // Usually the other member closed it at the same moment. One request
        // must not stop the rest; an unclosed one still expires and refunds.
        console.error('Could not close a request left by a deleted account:', swap._id.toString(), error.message);
      }
    }
  }

  // Get user dashboard data (strictly scoped to caller)
  async getDashboard(userId) {
    try {
      const user = await User.findById(userId);
      if (!user) {
        throw new Error('User not found');
      }

      if (mongoose.connection.readyState === 1) {
        await swapService.expirePendingSwaps();
      }

      const swapPopulates = [
        { path: 'itemId', select: 'title images pointsValue status size category condition' },
        { path: 'requestedItemId', select: 'title images pointsValue status size category condition' },
        { path: 'requesterId', select: 'firstName lastName username' },
        { path: 'itemOwnerId', select: 'firstName lastName username' }
      ];

      const [
        listedItems,
        totalItemsCount,
        purchasedSwaps,
        recentSwaps,
        swapsNeedingAction,
        openRequests,
        acceptedSwaps,
        completedRaw,
        swapsCompleted,
        itemsReceived,
        totalSwapsCount,
        notifications,
        transactions,
        allTransactions,
        trust
      ] = await Promise.all([
        Item.find({ userId }).sort({ createdAt: -1 }).limit(30),
        Item.countDocuments({ userId }),
        Swap.find({
          requesterId: userId,
          type: 'redeem',
          status: 'accepted'
        })
          .populate('itemId', 'title images status')
          .sort({ createdAt: -1 })
          .limit(5),
        Swap.find({
          $or: [{ requesterId: userId }, { itemOwnerId: userId }]
        })
          .populate(swapPopulates)
          .sort({ createdAt: -1 })
          .limit(5),
        Swap.find({
          itemOwnerId: userId,
          status: 'pending'
        })
          .populate(swapPopulates)
          .sort({ expiresAt: 1, createdAt: -1 })
          .limit(20),
        Swap.find({
          requesterId: userId,
          status: 'pending'
        })
          .populate(swapPopulates)
          .sort({ expiresAt: 1, createdAt: -1 })
          .limit(20),
        Swap.find({
          status: 'accepted',
          $or: [{ requesterId: userId }, { itemOwnerId: userId }]
        })
          .populate(swapPopulates)
          .sort({ updatedAt: -1 })
          .limit(10),
        Swap.find({
          status: 'completed',
          $or: [{ requesterId: userId }, { itemOwnerId: userId }]
        })
          .populate(swapPopulates)
          .sort({ completedAt: -1, updatedAt: -1 })
          .limit(10),
        Swap.countDocuments({
          status: 'completed',
          $or: [{ requesterId: userId }, { itemOwnerId: userId }]
        }),
        Swap.countDocuments({
          status: 'completed',
          $or: [
            { requesterId: userId },
            { itemOwnerId: userId, type: 'swap' }
          ]
        }),
        Swap.countDocuments({
          $or: [{ requesterId: userId }, { itemOwnerId: userId }]
        }),
        Notification.find({ userId }).sort({ createdAt: -1 }).limit(5),
        PointsTransaction.find({ userId }).sort({ createdAt: -1 }).limit(5),
        PointsTransaction.find({ userId }).select('type amount').lean(),
        ratingService.getUserTrustSummary(userId)
      ]);

      const completedIds = completedRaw.map((s) => s._id);
      const callerRatings = completedIds.length > 0
        ? await Rating.find({ swapId: { $in: completedIds }, raterId: userId }).select('swapId').lean()
        : [];
      const ratedSwapIds = new Set(callerRatings.map((r) => String(r.swapId)));

      const completedSwaps = completedRaw.map((swapDoc) => ({
        ...swapDoc.toObject(),
        hasRated: ratedSwapIds.has(String(swapDoc._id))
      }));

      // Same figures as the points history page, so the two never disagree.
      const { earned: earnedPoints, spent: spentPoints } = await computePointsTotals(userId);

      return {
        user: user.toJSON(),
        stats: {
          itemsCount: totalItemsCount,
          purchasedItemsCount: purchasedSwaps.length,
          activeSwaps: swapsNeedingAction.length + openRequests.length + acceptedSwaps.length,
          swapsCompleted,
          itemsReceived,
          totalSwapsCount,
          unreadNotifications: notifications.filter((n) => !n.isRead).length,
          totalPoints: user.points,
          earnedPoints,
          spentPoints
        },
        trust,
        myItems: listedItems,
        recentItems: listedItems.slice(0, 5),
        purchasedItems: purchasedSwaps
          .filter((swap) => swap.itemId)
          .map((swap) => ({
            ...swap.itemId.toJSON(),
            purchasedAt: swap.createdAt,
            pointsSpent: swap.pointsOffered
          })),
        swapsNeedingAction,
        openRequests,
        acceptedSwaps,
        completedSwaps,
        recentSwaps,
        recentNotifications: notifications,
        recentTransactions: transactions
      };
    } catch (error) {
      throw error;
    }
  }

  // Verify token
  async verifyToken(token) {
    try {
      const { verifyToken } = require('../config/jwt');
      const decoded = verifyToken(token);
      
      const user = await User.findById(decoded.userId).select('-password');
      if (!user) {
        throw new Error('User not found');
      }
      // Same rule as the auth middleware: only active accounts hold a valid login.
      if (user.status !== 'active') {
        throw new Error('Account is not active');
      }

      return user.toJSON();
    } catch (error) {
      throw error;
    }
  }
}

module.exports = new AuthService(); 