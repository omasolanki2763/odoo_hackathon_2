/**
 * Which fields of a listing its owner may set.
 *
 * Everything else (points value, moderation status, owner, admin notes, swap
 * history...) belongs to the server, so it is dropped from request bodies.
 */

const OWNER_EDITABLE_FIELDS = [
  'title',
  'description',
  'category',
  'subcategory',
  'brand',
  'colour',
  'material',
  'size',
  'fit',
  'condition',
  'gender',
  'ageGroup',
  'season',
  'style',
  'tags',
  'measurements',
  'location'
];

// Photos are attached when listing. The edit route has no upload step, so an
// edit cannot swap reviewed photos for different ones.
const OWNER_CREATABLE_FIELDS = [...OWNER_EDITABLE_FIELDS, 'images'];

/**
 * Copies only the listed fields from a request body.
 * @param {object} body raw request body
 * @param {string[]} fields names that may be copied
 * @returns {object} a new object holding only those fields
 */
const pickFields = (body, fields) => {
  const source = body || {};
  return Object.fromEntries(
    fields.filter((field) => source[field] !== undefined).map((field) => [field, source[field]])
  );
};

const pickCreatableItemFields = (body) => pickFields(body, OWNER_CREATABLE_FIELDS);
const pickEditableItemFields = (body) => pickFields(body, OWNER_EDITABLE_FIELDS);

module.exports = { pickCreatableItemFields, pickEditableItemFields };
