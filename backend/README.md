# ReWear Backend API

Backend service for ReWear, built with Node.js 24, Express 4, and MongoDB (Mongoose 7).

## Features

- **Authentication**: JWT login and registration, profile updates, password changes, and member dashboard aggregation.
- **Items**: Listing creation and editing, search, multi-filter pagination, featured selection, and admin moderation (`pending`, `approved`, `rejected`, `available`, `reserved`, `swapped`, `redeemed`).
- **Swaps & redemptions**: Item-for-item swaps with optional points top-ups, points redemption requests, direct redemptions, quote calculation, and automatic 3-day expiration sweeps.
- **Points ledger**: Starter welcome points (`100`), atomic holds on pending requests, transfers on acceptance, refunds on decline/cancel/expiry, admin adjustments, and filtered history.
- **Ratings & mismatch reports**: Double-blind post-completion swap ratings and admin-resolved mismatch reports with atomic point recovery.
- **Notifications**: In-app notification storage with read state, unread count, and deletion endpoints.
- **Uploads**: Multipart image validation with `multer` and optional Cloudinary storage under per-user folders (uses placeholder URLs outside production when Cloudinary is unconfigured).

## Prerequisites

- Node.js 24 (`engines: 24.x`)
- MongoDB (local or cloud URI)
- Cloudinary account (required in production for listing photo uploads; optional in development)

## Installation

1. **Install dependencies**

   ```bash
   cd backend
   npm ci
   ```

2. **Set up environment variables**

   ```bash
   cp env.example .env
   ```

   Edit `.env` to set `MONGODB_URI`, `JWT_SECRET`, and (if running `npm run seed`) `SEED_ADMIN_PASSWORD`:

   ```env
   NODE_ENV=development
   PORT=3001
   MONGODB_URI=mongodb://localhost:27017/rewear_demo
   SEED_ADMIN_PASSWORD=your-12plus-char-admin-password
   JWT_SECRET=replace-with-random-48-byte-hex-secret
   JWT_EXPIRES_IN=7d
   FRONTEND_URL=http://localhost:5173
   ```

3. **Seed sample data (optional)**

   ```bash
   npm run seed
   ```

4. **Start the server**

   ```bash
   # Development (with nodemon)
   npm run dev

   # Production
   npm start
   ```

## API Endpoints

### Health

- `GET /health` - Root server health payload
- `GET /api/health` - API health payload

### Authentication (`/api/auth`)

- `POST /api/auth/register` - Register new user (credits `100` starter welcome points)
- `POST /api/auth/login` - Login user
- `GET /api/auth/profile` - Get current user profile
- `PUT /api/auth/profile` - Update allowlisted profile fields
- `PUT /api/auth/change-password` - Change password
- `DELETE /api/auth/account` - Delete your own account (needs `password`; refused while a swap is open, and for shared demo accounts)
- `GET /api/auth/dashboard` - Get current user's dashboard data
- `GET /api/auth/verify` - Verify bearer token

### Users (`/api/users`)

- `GET /api/users` - List users (admin)
- `GET /api/users/me/points` - Signed-in member's points ledger and lifetime totals
- `GET /api/users/:username/public` - Public member profile and trust summary
- `GET /api/users/:id` - Get user by ID (`selfOrAdmin`)
- `PUT /api/users/:id` - Update allowlisted user/profile fields (`selfOrAdmin`)
- `DELETE /api/users/:id` - Delete user (admin)
- `GET /api/users/:id/items` - Get user's items (`selfOrAdmin`)
- `GET /api/users/:id/swaps` - Get user's swaps (`selfOrAdmin`)
- `GET /api/users/:id/points` - Get user's points history (`selfOrAdmin`)
- `GET /api/users/:id/notifications` - Get user's notifications (`selfOrAdmin`)

### Items (`/api/items`)

- `GET /api/items` - List approved/available items with filters, search, sorting, and pagination
- `GET /api/items/featured` - Get featured items
- `GET /api/items/search` - Search items
- `GET /api/items/:id` - Get item by ID with owner trust summary
- `POST /api/items` - Create listing (starts `pending` with server-calculated `pointsValue`)
- `PUT /api/items/:id` - Update allowlisted listing fields (owner, before swap reservation)
- `DELETE /api/items/:id` - Delete item
- `GET /api/items/user/me` - Get signed-in user's listings
- `GET /api/items/admin/pending` - Get pending items (admin)
- `PUT /api/items/:id/approve` - Approve item (admin, checks `reviewedAt` conflict guard)
- `PUT /api/items/:id/reject` - Reject item (admin)

### Swaps (`/api/swaps`)

- `GET /api/swaps` - Get user's swaps (supports `direction`, `status`, `type`)
- `GET /api/swaps/quote` - Calculate points quote before requesting a swap or redeem
- `GET /api/swaps/:id` - Get swap detail and related points transactions (participants only)
- `POST /api/swaps` - Create swap or redeem request (holds required points and reserves items)
- `POST /api/swaps/redeem` - Create pending redeem request
- `POST /api/swaps/redeem/direct` - Atomic direct redemption
- `PUT /api/swaps/:id/accept` - Accept pending swap/redeem (item owner)
- `PUT /api/swaps/:id/reject` - Reject pending swap/redeem and refund held points (item owner)
- `PUT /api/swaps/:id/complete` - Mark accepted swap as completed (participant)
- `PUT /api/swaps/:id/cancel` - Cancel pending swap/redeem and refund held points (requester)
- `POST /api/swaps/:id/rate` - Submit post-completion rating and optional mismatch report
- `GET /api/swaps/:id/ratings` - Get swap ratings respecting mutual/7-day reveal rules

### Admin (`/api/admin`)

- `GET /api/admin/dashboard` - Admin overview counts
- `GET /api/admin/stats` - Detailed user, item, and swap statistics
- `GET /api/admin/items/pending` - Pending items queue
- `GET /api/admin/items` - All items (admin view)
- `PUT /api/admin/items/:id/approve` - Approve listing (checks optional `reviewedAt`)
- `PUT /api/admin/items/:id/reject` - Reject listing (checks optional `reviewedAt`)
- `DELETE /api/admin/items/:id` - Delete listing
- `GET /api/admin/users` - List users with trust summaries
- `PUT /api/admin/users/:id/suspend` - Suspend member (refuses self/admin targets)
- `PUT /api/admin/users/:id/activate` - Reactivate member
- `PUT /api/admin/users/:id/ban` - Ban member (refuses self/admin targets)
- `POST /api/admin/users/:id/points/bonus` - Award bonus points
- `POST /api/admin/users/:id/points/penalty` - Apply points penalty
- `GET /api/admin/swaps` - All swaps
- `GET /api/admin/actions` - Admin action log
- `GET /api/admin/mismatch-reports` - List condition mismatch reports
- `PUT /api/admin/mismatch-reports/:id/resolve` - Resolve mismatch report (`refund` or `dismiss`)

### Notifications (`/api/notifications`)

- `GET /api/notifications` - Get user's notifications
- `GET /api/notifications/unread/count` - Get unread notification count
- `GET /api/notifications/:id` - Get notification by ID
- `PUT /api/notifications/:id/read` - Mark notification as read
- `PUT /api/notifications/read-all` - Mark all notifications as read
- `DELETE /api/notifications/:id` - Delete notification
- `DELETE /api/notifications` - Delete all notifications

### Uploads (`/api/upload`)

- `POST /api/upload/single` - Upload a single image (`image` field, max 5 MB)
- `POST /api/upload/multiple` - Upload up to 5 images (`images` field, max 5 MB each)
- `DELETE /api/upload/:publicId` - Delete Cloudinary image by public ID (admin only)

## Database Collections

1. `users` (`User`) - Accounts, hashed passwords, points balance, role, status, and stats
2. `items` (`Item`) - Garment listings, measurements, images, server-set `pointsValue`, moderation state
3. `categories` (`Category`) - Category records (cleared/reset during seed)
4. `swaps` (`Swap`) - Swap and redemption requests, timeline, handover details, and 3-day `expiresAt`
5. `ratings` (`Rating`) - Post-completion swap ratings and condition match feedback
6. `notifications` (`Notification`) - User notifications and read flags
7. `pointstransactions` (`PointsTransaction`) - Ledger entries (`bonus`, `hold`, `refund`, `earned`, `spent`, `received`, `sent`, `penalty`)
8. `mismatchreports` (`MismatchReport`) - Condition mismatch reports and admin resolution status
9. `adminactions` (`AdminAction`) - Logged moderation decisions

## Environment Variables

| Variable | Description | Default / Requirement |
| --- | --- | --- |
| `NODE_ENV` | Runtime environment (`development`, `test`, `production`) | `development` |
| `PORT` | HTTP server port | `3001` |
| `MONGODB_URI` | MongoDB connection string | Required |
| `SEED_ADMIN_PASSWORD` | Password for seeded admin (`12+` characters) | Required for `npm run seed` |
| `JWT_SECRET` | JWT signing key (`32+` chars, non-`your-` in production) | Required in production |
| `JWT_EXPIRES_IN` | JWT expiration window | `7d` |
| `CLOUDINARY_CLOUD_NAME` | Cloudinary cloud name | Optional in dev; required in prod uploads |
| `CLOUDINARY_API_KEY` | Cloudinary API key | Optional in dev; required in prod uploads |
| `CLOUDINARY_API_SECRET` | Cloudinary API secret | Optional in dev; required in prod uploads |
| `FRONTEND_URL` | Comma-separated allowed CORS origins | Allows localhost `3000` and `5173` by default |

## Scripts and Testing

```bash
npm run dev     # Start API with nodemon
npm start       # Start API with node server.js
npm test        # Run the Jest + Supertest suite
npm run seed    # Wipe and seed sample data (rewear_demo database only)
```

`npm run seed` deletes existing collections before seeding, so `scripts/seedGuard.js` blocks execution unless `MONGODB_URI` names `rewear_demo` and `SEED_ADMIN_PASSWORD` is at least 12 characters.

## Security Features

- `helmet` security headers and `cors` origin allowlist (`FRONTEND_URL`)
- `express-rate-limit` (`apiLimiter`, `authLimiter`, `uploadLimiter`)
- Production `JWT_SECRET` strength guard and `bcryptjs` password hashing
- Request validation (`express-validator` / `joi`) and allowlisted write fields on listings and profiles
- `selfOrAdmin` authorization checks on user sub-routes
- Per-user Cloudinary folder enforcement via `toOwnListingPhotos`
- `multer` MIME/extension filtering and 5 MB / 5-file limits
