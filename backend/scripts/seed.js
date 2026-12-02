require('dotenv').config();
const mongoose = require('mongoose');

const User = require('../src/models/User');
const Item = require('../src/models/Item');
const Category = require('../src/models/Category');
const Swap = require('../src/models/Swap');
const Rating = require('../src/models/Rating');
const Notification = require('../src/models/Notification');
const PointsTransaction = require('../src/models/PointsTransaction');
const MismatchReport = require('../src/models/MismatchReport');
const AdminAction = require('../src/models/AdminAction');

const authService = require('../src/services/authService');
const itemService = require('../src/services/itemService');
const swapService = require('../src/services/swapService');
const ratingService = require('../src/services/ratingService');

const connectDB = require('../src/config/database');
const { assertSafeSeedTarget } = require('./seedGuard');

// Shared public demo password for sample member accounts only (admin uses SEED_ADMIN_PASSWORD).
const DEMO_MEMBER_PASSWORD = 'DemoSwap2026!';

const MEMBERS = [
  {
    username: 'clara_mends',
    firstName: 'Clara',
    lastName: 'Mendes',
    location: 'Bengaluru',
    bio: 'Keeping good clothes in use.'
  },
  {
    username: 'mia_rewears',
    firstName: 'Mia',
    lastName: 'Rao',
    location: 'Bengaluru',
    bio: 'Keeping good clothes in use.'
  },
  {
    username: 'noor_vintage',
    firstName: 'Noor',
    lastName: 'Vaid',
    location: 'Bengaluru',
    bio: 'Keeping good clothes in use.'
  }
];

// Each title reflects what its verified Pexels photo actually depicts.
const LISTINGS = [
  {
    owner: 'mia_rewears',
    photo: 'wool-knit-sweater',
    title: 'Navy Striped Waffle Knit',
    category: 'tops',
    condition: 'like-new',
    size: 'M',
    gender: 'unisex',
    description: 'Navy and grey waffle knit, worn twice. No pulls or marks.',
    approved: true
  },
  {
    owner: 'mia_rewears',
    photo: 'taupe-trench-coat',
    title: 'Belted Taupe Wool-Blend Trench Coat',
    category: 'outerwear',
    condition: 'like-new',
    size: 'S',
    gender: 'women',
    description: 'Double-lapel taupe trench coat with matching fabric waist tie and storm flaps.',
    approved: true
  },
  {
    owner: 'noor_vintage',
    photo: 'vintage-denim-jacket',
    title: 'Vintage Denim Chore Jacket',
    category: 'outerwear',
    condition: 'good',
    size: 'L',
    gender: 'unisex',
    description: 'Heavy denim jacket with honest fading at the elbows.',
    approved: true
  },
  {
    owner: 'noor_vintage',
    photo: 'corduroy-trousers',
    title: 'Dark Wash Straight Jeans',
    category: 'bottoms',
    condition: 'good',
    size: '32',
    gender: 'men',
    description: 'Straight leg jeans, broken in and washed cold.',
    approved: true
  },
  {
    owner: 'clara_mends',
    photo: 'linen-overshirt',
    title: 'Checked Button-Down Shirt',
    category: 'tops',
    condition: 'good',
    size: 'M',
    gender: 'men',
    description: 'Small check shirt, collar still crisp. Two spare buttons included.',
    approved: true
  },
  {
    owner: 'clara_mends',
    photo: 'cream-knit-cardigan',
    title: 'Cream Belted Cable-Knit Cardigan',
    category: 'tops',
    condition: 'like-new',
    size: 'M',
    gender: 'women',
    description: 'Chunky cream cotton-blend cardigan with ribbed cuffs and tie belt.',
    approved: true
  },
  {
    owner: 'mia_rewears',
    photo: 'indigo-utility-shirt',
    title: 'Indigo Collar-Detail Utility Shirt',
    category: 'tops',
    condition: 'good',
    size: 'L',
    gender: 'men',
    description: 'Dark indigo button overshirt with twin chest pockets and rolled-cuff sleeves.',
    approved: true
  },
  {
    owner: 'clara_mends',
    photo: 'umber-linen-trousers',
    title: 'Umber Wide-Leg Linen Trousers',
    category: 'bottoms',
    condition: 'like-new',
    size: 'M',
    gender: 'women',
    description: 'High-waisted relaxed earth-brown linen trousers with deep side pleats.',
    approved: true
  },
  {
    owner: 'noor_vintage',
    photo: 'cream-corduroy-pants',
    title: 'Ecru Wide-Wale Corduroy Trousers',
    category: 'bottoms',
    condition: 'good',
    size: '30',
    gender: 'unisex',
    description: 'Soft ivory corduroy trousers with relaxed straight leg.',
    approved: true
  },
  {
    owner: 'mia_rewears',
    photo: 'flax-linen-dress',
    title: 'Oat Linen Gathered Midi Dress',
    category: 'dresses',
    condition: 'like-new',
    size: 'S',
    gender: 'women',
    description: 'Undyed flax linen midi dress with gathered waist and flared sleeves.',
    approved: true
  },
  {
    owner: 'clara_mends',
    photo: 'black-moto-jacket',
    title: 'Black Leather Moto Jacket',
    category: 'outerwear',
    condition: 'good',
    size: 'L',
    gender: 'unisex',
    description: 'Asymmetric-zip pebble leather biker jacket with silver hardware.',
    approved: true
  },
  {
    owner: 'noor_vintage',
    photo: 'slate-lug-boots',
    title: 'Slate Nubuck Lace-Up Lug Boots',
    category: 'shoes',
    condition: 'like-new',
    size: 'EU 41',
    gender: 'unisex',
    description: 'Sturdy slate suede ankle boots with metal eyelets and thick beige lug soles.',
    approved: true
  },
  {
    owner: 'mia_rewears',
    photo: 'emerald-knit-scarf',
    title: 'Forest Chunky-Knit Wool Scarf',
    category: 'accessories',
    condition: 'new',
    size: 'One Size',
    gender: 'unisex',
    description: 'Warm deep-green wool rib scarf with clean selvedge edges.',
    approved: true
  },
  {
    owner: 'clara_mends',
    photo: 'khaki-trench-coat',
    title: 'Khaki Double-Breasted Trench Coat',
    category: 'outerwear',
    condition: 'fair',
    size: 'XL',
    gender: 'unisex',
    description: 'Classic stone-khaki double-breasted raincoat. Light wear at cuffs.',
    approved: false
  },
  {
    owner: 'noor_vintage',
    photo: 'cotton-midi-dress',
    title: 'Light Wash Jeans',
    category: 'bottoms',
    condition: 'fair',
    size: '30',
    gender: 'unisex',
    description: 'Light wash jeans with a faded knee.',
    approved: false
  }
];

/**
 * Populates an already-connected database with demo members, clothing listings,
 * approvals, a completed & rated redemption, and an open swap request.
 * All state and points changes go through the application's services.
 * @param {object} options
 * @param {string} options.adminPassword password for the demo admin account
 * @param {string} [options.memberPassword] shared password for the demo members
 * @returns {Promise<object>} summary counts and member password
 */
async function runSeed({ adminPassword, memberPassword = DEMO_MEMBER_PASSWORD } = {}) {
  if (!adminPassword) {
    throw new Error('adminPassword is required to seed the admin account.');
  }

  // Clear all collections so every ledger, swap, and notification starts fresh.
  await Promise.all([
    User.deleteMany({}),
    Item.deleteMany({}),
    Category.deleteMany({}),
    Swap.deleteMany({}),
    Rating.deleteMany({}),
    Notification.deleteMany({}),
    PointsTransaction.deleteMany({}),
    MismatchReport.deleteMany({}),
    AdminAction.deleteMany({})
  ]);

  const usersByUsername = {};
  for (const member of MEMBERS) {
    const email = `${member.username}@example.com`;
    const registered = await authService.register({
      username: member.username,
      email,
      password: memberPassword
    });
    const updated = await authService.updateProfile(registered.user._id, {
      firstName: member.firstName,
      lastName: member.lastName,
      profile: {
        location: member.location,
        bio: member.bio
      }
    });
    await User.updateOne({ _id: registered.user._id }, { $set: { isDemo: true } });
    usersByUsername[member.username] = updated;
  }

  const admin = await User.create({
    username: 'rewear_admin',
    email: 'admin@example.com',
    firstName: 'Site',
    lastName: 'Admin',
    password: adminPassword,
    isAdmin: true,
    points: 0
  });

  const itemsByTitle = {};
  for (const listing of LISTINGS) {
    const owner = usersByUsername[listing.owner];
    const created = await itemService.createItem(owner._id, {
      title: listing.title,
      description: listing.description,
      category: listing.category,
      condition: listing.condition,
      size: listing.size,
      gender: listing.gender
    });

    // Demo photos live under frontend/public/demo-photos/; uploads use Cloudinary.
    await Item.updateOne(
      { _id: created._id },
      { $set: { images: [{ url: `/demo-photos/${listing.photo}.jpg`, isPrimary: true }] } }
    );

    if (listing.approved) {
      const fresh = await Item.findById(created._id).lean();
      const approved = await itemService.approveItem(
        created._id,
        admin._id,
        fresh.updatedAt.toISOString()
      );
      itemsByTitle[listing.title] = approved;
    } else {
      itemsByTitle[listing.title] = created;
    }
  }

  const clara = usersByUsername.clara_mends;
  const mia = usersByUsername.mia_rewears;
  const noor = usersByUsername.noor_vintage;

  // Completed and mutually rated redemption (gives real points ledger + trust ratings).
  const redeem = await swapService.createSwap(clara._id, {
    itemId: itemsByTitle['Navy Striped Waffle Knit']._id,
    type: 'redeem'
  });
  await swapService.acceptSwap(redeem._id, mia._id);
  await swapService.completeSwap(redeem._id, clara._id);
  await ratingService.submitRating(redeem._id, clara._id, {
    stars: 5,
    matchStatus: 'yes',
    comment: 'Exactly as described.'
  });
  await ratingService.submitRating(redeem._id, mia._id, {
    stars: 5,
    matchStatus: 'yes'
  });

  // One open swap request waiting for Clara.
  await swapService.createSwap(noor._id, {
    itemId: itemsByTitle['Checked Button-Down Shirt']._id,
    requestedItemId: itemsByTitle['Dark Wash Straight Jeans']._id,
    type: 'swap',
    handoverMethod: 'in_person',
    message: 'Would you swap your shirt for these?'
  });

  return {
    usersCount: MEMBERS.length + 1,
    itemsCount: LISTINGS.length,
    approvedCount: LISTINGS.filter((l) => l.approved).length,
    pendingCount: LISTINGS.filter((l) => !l.approved).length,
    swapsCount: 2,
    ratingsCount: 2,
    memberPassword
  };
}

async function main() {
  // Must run before any database connection so non-demo databases are never touched.
  assertSafeSeedTarget(process.env.MONGODB_URI, process.env.SEED_ADMIN_PASSWORD);

  await connectDB();
  const summary = await runSeed({ adminPassword: process.env.SEED_ADMIN_PASSWORD });

  console.log('Seeded rewear_demo successfully:');
  console.log(`- Users: ${summary.usersCount} (3 members, 1 admin)`);
  console.log(`- Items: ${summary.itemsCount} (${summary.approvedCount} approved, ${summary.pendingCount} pending)`);
  console.log(`- Swaps: ${summary.swapsCount} (1 completed redemption, 1 pending swap)`);
  console.log(`- Ratings: ${summary.ratingsCount}`);
  console.log(`Demo member logins (shared password: ${summary.memberPassword}):`);
  for (const m of MEMBERS) {
    console.log(`  - ${m.username}@example.com`);
  }
  console.log('Admin login: admin@example.com / (password from SEED_ADMIN_PASSWORD)');

  await mongoose.disconnect();
  process.exit(0);
}

if (require.main === module) {
  main().catch((error) => {
    console.error('Error seeding demo database:', error);
    process.exit(1);
  });
}

module.exports = {
  runSeed,
  DEMO_MEMBER_PASSWORD,
  MEMBERS,
  LISTINGS
};
