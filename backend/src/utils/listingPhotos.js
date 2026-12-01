/**
 * Rules for which photos a member may attach to a listing.
 *
 * Uploads are stored in a folder named after the uploader, so the photo's own
 * URL proves who uploaded it. Any other address is refused: it could track
 * viewers, change after review, or point at another member's photo.
 */

const MAX_LISTING_PHOTOS = 5;
// Local-only stand-in used when no photo storage is configured.
const DEVELOPMENT_PLACEHOLDER_PREFIX = 'https://dummyimage.com/400x400/7dd3fc/181a1b&text=Item+Image';

/**
 * The storage folder for one member's listing photos.
 * @param {string|object} userId the uploader's id
 * @returns {string} folder path
 */
const listingPhotoFolder = (userId) => `rewear/items/${userId}`;

/**
 * Reads the storage id out of a photo URL, if this member uploaded it.
 * @param {*} url value sent by the browser
 * @param {string|object} userId the member creating the listing
 * @returns {string|null} the storage id, or null when the photo is not theirs
 */
const getOwnPhotoId = (url, userId) => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  // Cloud names are letters, digits, - and _, so they are safe inside a pattern.
  if (typeof url !== 'string' || !/^[\w-]+$/.test(cloudName || '')) {
    return null;
  }
  const pattern = new RegExp(
    `^https://res\\.cloudinary\\.com/${cloudName}/image/upload/v\\d+/(${listingPhotoFolder(userId)}/[\\w-]+)\\.(?:jpe?g|png|webp)$`
  );
  const match = pattern.exec(url);
  return match ? match[1] : null;
};

/**
 * Says whether a URL is the local stand-in photo. Never true in production.
 * @param {*} url value sent by the browser
 * @returns {boolean} true only for the development placeholder
 */
const isDevelopmentPlaceholder = (url) =>
  process.env.NODE_ENV !== 'production' &&
  typeof url === 'string' &&
  url.startsWith(DEVELOPMENT_PLACEHOLDER_PREFIX);

/**
 * Turns the photos in a request into the ones that are stored.
 * @param {*} images value sent by the browser
 * @param {string|object} userId the member creating the listing
 * @returns {{url: string, publicId?: string, isPrimary: boolean}[]} safe photos
 * @throws {Error} statusCode 400 when any photo was not uploaded by this member
 */
const toOwnListingPhotos = (images, userId) => {
  const refuse = (message) => Object.assign(new Error(message), { statusCode: 400 });

  if (!Array.isArray(images) || images.length > MAX_LISTING_PHOTOS) {
    throw refuse(`Photos must be a list of at most ${MAX_LISTING_PHOTOS}`);
  }

  return images.map((image, index) => {
    const url = image && image.url;
    const publicId = getOwnPhotoId(url, userId);
    if (!publicId && !isDevelopmentPlaceholder(url)) {
      throw refuse('Photos must be uploaded through ReWear');
    }
    // The id comes from the URL, never from the browser, so it cannot name someone else's photo.
    return { url, ...(publicId ? { publicId } : {}), isPrimary: index === 0 };
  });
};

module.exports = { listingPhotoFolder, toOwnListingPhotos };
