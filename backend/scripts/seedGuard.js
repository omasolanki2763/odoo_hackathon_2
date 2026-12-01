/**
 * Safety checks for the sample-data script.
 *
 * The script deletes every user, item and swap before it inserts samples, and
 * this repository is public, so it must never reach a real database or create
 * an admin whose password anyone can read here.
 */

const DEMO_DATABASE_NAME = 'rewear_demo';
const MIN_ADMIN_PASSWORD_LENGTH = 12;

/**
 * Reads the database name out of a MongoDB connection string.
 * @param {string} uri connection string
 * @returns {string} the database name, or an empty string when there is none
 */
const getDatabaseName = (uri) => {
  // scheme://host-and-login/NAME?options : capture NAME only.
  const match = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^/?]*)/.exec(uri || '');
  return match ? match[1] : '';
};

/**
 * Stops the script unless it points at the demo database and has a private
 * admin password.
 * @param {string} uri MongoDB connection string
 * @param {string} adminPassword password for the sample admin account
 * @throws {Error} when either check fails; the connection string is never printed
 */
const assertSafeSeedTarget = (uri, adminPassword) => {
  if (getDatabaseName(uri) !== DEMO_DATABASE_NAME) {
    throw new Error(
      `Refusing to run: this script erases data, so MONGODB_URI must name the "${DEMO_DATABASE_NAME}" database.`
    );
  }
  if (!adminPassword || adminPassword.length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new Error(
      `Set SEED_ADMIN_PASSWORD to a private password of at least ${MIN_ADMIN_PASSWORD_LENGTH} characters.`
    );
  }
};

module.exports = { assertSafeSeedTarget };
