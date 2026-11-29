const express = require('express');
const router = express.Router();
const notificationController = require('../controllers/notificationController');
const auth = require('../middleware/auth');

// Get user's notifications
router.get('/', auth, notificationController.getNotifications);

// Get unread count (defined before /:id)
router.get('/unread/count', auth, notificationController.getUnreadCount);

// Mark all notifications as read (defined before /:id)
router.put('/read-all', auth, notificationController.markAllAsRead);

// Get notification by ID
router.get('/:id', auth, notificationController.getNotificationById);

// Mark notification as read
router.put('/:id/read', auth, notificationController.markAsRead);

// Delete notification
router.delete('/:id', auth, notificationController.deleteNotification);

// Delete all notifications
router.delete('/', auth, notificationController.deleteAllNotifications);

module.exports = router; 