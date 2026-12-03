/**
 * Recognises real image files by their first bytes ("magic numbers").
 *
 * A file's name and its Content-Type are chosen by whoever uploads it, so a
 * script renamed to photo.jpg passes both. The first bytes are part of the
 * file itself: every PNG, JPEG and WebP begins with a fixed signature.
 */

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);
// WebP = "RIFF" + 4 bytes of file size + "WEBP".
const RIFF_TAG = Buffer.from('RIFF');
const WEBP_TAG = Buffer.from('WEBP');
const WEBP_TAG_OFFSET = 8;

/**
 * Says whether `buffer` starts with `signature` at byte `offset`.
 * @param {Buffer} buffer file contents
 * @param {Buffer} signature expected bytes
 * @param {number} offset where the bytes should start
 * @returns {boolean} true when they match
 */
const startsWithAt = (buffer, signature, offset = 0) =>
  buffer.length >= offset + signature.length
  && buffer.subarray(offset, offset + signature.length).equals(signature);

/**
 * Says whether the bytes are a PNG, JPEG or WebP image (the types listings accept).
 * @param {Buffer} buffer the uploaded file's contents
 * @returns {boolean} true for a real image of an accepted type
 */
const isAcceptedImage = (buffer) => {
  if (!Buffer.isBuffer(buffer)) return false;
  return startsWithAt(buffer, PNG_SIGNATURE)
    || startsWithAt(buffer, JPEG_SIGNATURE)
    || (startsWithAt(buffer, RIFF_TAG) && startsWithAt(buffer, WEBP_TAG, WEBP_TAG_OFFSET));
};

module.exports = { isAcceptedImage };
