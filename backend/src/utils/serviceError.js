const { errorResponse } = require('./response');
const { MESSAGES, STATUS_CODES } = require('./constants');

/**
 * Answers with the caller's own mistake (4xx) as written, and with a generic
 * message for anything unexpected so internals never reach the browser.
 * @param {object} res Express response
 * @param {Error} error error thrown by a service or Mongoose
 * @returns {object} the sent response
 */
const serviceErrorResponse = (res, error) => {
  const statusCode = error.statusCode
    || (error.name === 'ValidationError' ? STATUS_CODES.BAD_REQUEST : STATUS_CODES.INTERNAL_SERVER_ERROR);
  const message = statusCode >= STATUS_CODES.INTERNAL_SERVER_ERROR ? MESSAGES.SERVER_ERROR : error.message;
  return errorResponse(res, message, statusCode);
};

module.exports = { serviceErrorResponse };
