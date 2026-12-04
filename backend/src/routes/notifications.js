const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const auth = require('../middleware/auth');
const validate = require('../middleware/validation');
const { param } = require('express-validator');

// A malformed id gets a plain 400 here, before the database can answer with
// its own internal error text.
const notificationIdValidator = [param('id').isMongoId().withMessage('Invalid notification ID')];

// Get user's notifications
router.get('/', auth, notificationController.getNotifications);

// Get unread count (defined before /:id)
router.get('/unread/count', auth, notificationController.getUnreadCount);

// Mark all notifications as read (defined before /:id)
router.put('/read-all', auth, notificationController.markAllAsRead);

// Get notification by ID
router.get('/:id', auth, notificationIdValidator, validate, notificationController.getNotificationById);

// Mark notification as read
router.put('/:id/read', auth, notificationIdValidator, validate, notificationController.markAsRead);

// Delete notification
router.delete('/:id', auth, notificationIdValidator, validate, notificationController.deleteNotification);

// Delete all notifications
router.delete('/', auth, notificationController.deleteAllNotifications);

module.exports = router; 