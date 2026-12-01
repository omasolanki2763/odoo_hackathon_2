const jwt = require('jsonwebtoken');

// Local-only convenience. It is public in this repository, so production must never use it.
const DEVELOPMENT_SECRET = 'your-secret-key';
const MIN_PRODUCTION_SECRET_LENGTH = 32;
// Sample values published in this repository's documentation start like this.
const SAMPLE_SECRET_PREFIX = 'your-';

if (
  process.env.NODE_ENV === 'production' &&
  ((process.env.JWT_SECRET || '').length < MIN_PRODUCTION_SECRET_LENGTH ||
    process.env.JWT_SECRET.startsWith(SAMPLE_SECRET_PREFIX))
) {
  // Refuse to start: with a guessable secret anyone could sign an admin login.
  throw new Error(`JWT_SECRET must be set to at least ${MIN_PRODUCTION_SECRET_LENGTH} random characters in production`);
}

const JWT_SECRET = process.env.JWT_SECRET || DEVELOPMENT_SECRET;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '7d';

const generateToken = (userId) => {
  return jwt.sign({ userId }, JWT_SECRET, {
    expiresIn: JWT_EXPIRES_IN
  });
};

const verifyToken = (token) => {
  try {
    return jwt.verify(token, JWT_SECRET);
  } catch (error) {
    throw new Error('Invalid token');
  }
};

module.exports = {
  generateToken,
  verifyToken,
  JWT_SECRET,
  JWT_EXPIRES_IN
}; 