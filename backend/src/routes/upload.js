const express = require('express');
const router = express.Router();
const uploadController = require('../controllers/uploadController');
const auth = require('../middleware/auth');
const admin = require('../middleware/admin');
const { uploadSingle, uploadMultiple } = require('../middleware/upload');
const { uploadLimiter } = require('../middleware/rateLimiter');

// Upload single image
router.post('/single', auth, uploadLimiter, uploadSingle, uploadController.uploadSingle);

// Upload multiple images
router.post('/multiple', auth, uploadLimiter, uploadMultiple, uploadController.uploadMultiple);

// Delete image. Admin only: photos carry no owner, so a member could delete anyone's.
router.delete('/:publicId', admin, uploadController.deleteImage);

module.exports = router; 