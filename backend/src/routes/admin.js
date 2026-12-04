const express = require('express');
const router = express.Router();
const adminController = require('../controllers/adminController');
const admin = require('../middleware/admin');
const validate = require('../middleware/validation');
const { param, body } = require('express-validator');

// Largest bonus or penalty an admin can give in one go. Big enough for any
// real correction, small enough that a typo cannot wreck the points economy.
const MAX_ADMIN_POINTS_CHANGE = 1000;
const MAX_REASON_LENGTH = 200;

// Admin bonus/penalty: a whole number of points in range, and a reason.
// toInt() also turns "100" into 100, so it is added, never glued on as text.
const pointsChangeValidator = [
  param('id').isMongoId().withMessage('Invalid user ID'),
  body('amount')
    // isInt() reads [10] as "10" and passes it, so refuse arrays/objects first.
    .custom((value) => typeof value === 'number' || typeof value === 'string')
    .withMessage('Amount must be a single number')
    .bail()
    .isInt({ min: 1, max: MAX_ADMIN_POINTS_CHANGE })
    .withMessage(`Amount must be a whole number from 1 to ${MAX_ADMIN_POINTS_CHANGE}`)
    .toInt(),
  body('reason')
    .isString()
    .trim()
    .notEmpty()
    .isLength({ max: MAX_REASON_LENGTH })
    .withMessage(`Give a reason of up to ${MAX_REASON_LENGTH} characters`)
];

// Get admin dashboard stats
router.get('/dashboard', admin, adminController.getDashboard);

// Get pending items for moderation
router.get('/items/pending', admin, adminController.getPendingItems);

// Get all items (admin view)
router.get('/items', admin, adminController.getAllItems);

// Get all users (admin view)
router.get('/users', admin, adminController.getUsers);

// Get all swaps (admin view)
router.get('/swaps', admin, adminController.getSwaps);

// Get admin actions log
router.get('/actions', admin, adminController.getAdminActions);

// Approve item
router.put('/items/:id/approve', admin, adminController.approveItem);

// Reject item
router.put('/items/:id/reject', admin, adminController.rejectItem);

// Delete item
router.delete('/items/:id', admin, adminController.deleteItem);

// Suspend user
router.put('/users/:id/suspend', admin, adminController.suspendUser);

// Activate user
router.put('/users/:id/activate', admin, adminController.activateUser);

// Ban user
router.put('/users/:id/ban', admin, adminController.banUser);

// Award bonus points
router.post('/users/:id/points/bonus', admin, pointsChangeValidator, validate, adminController.awardBonusPoints);

// Apply penalty points
router.post('/users/:id/points/penalty', admin, pointsChangeValidator, validate, adminController.applyPenalty);

// Get system statistics
router.get('/stats', admin, adminController.getSystemStats);

// Mismatch report moderation
router.get('/mismatch-reports', admin, adminController.getMismatchReports);
router.put(
  '/mismatch-reports/:id/resolve',
  admin,
  [
    param('id').isMongoId().withMessage('Invalid mismatch report ID'),
    body('action').isIn(['refund', 'dismiss']).withMessage('Action must be refund or dismiss'),
    body('adminNotes').optional().isString().trim().isLength({ max: 500 }).withMessage('Notes must be 500 characters or fewer')
  ],
  validate,
  adminController.resolveMismatchReport
);

module.exports = router; 