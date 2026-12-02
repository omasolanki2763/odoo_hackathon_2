/**
 * Lifetime points totals for one member, worked out from their ledger.
 *
 * A request first *holds* points. What happens next decides how they count:
 * - still pending            -> held now (they may come back)
 * - accepted or completed    -> spent
 * - declined, cancelled or expired -> a matching refund row gives them back,
 *   so the hold and the refund cancel out and count as neither.
 * A refund on a swap that went through (a mismatch refund) lowers spent.
 *
 * Built so that, for any ledger, balance = earned - spent - heldNow.
 */
const PointsTransaction = require('../models/PointsTransaction');
const Swap = require('../models/Swap');
const { POINTS_TRANSACTION_TYPES: TYPES, SWAP_STATUSES } = require('./constants');

const EARNED_TYPES = [TYPES.EARNED, TYPES.RECEIVED, TYPES.BONUS];
const DEBIT_TYPES = [TYPES.SPENT, TYPES.SENT, TYPES.PENALTY];
const SETTLED_STATUSES = [SWAP_STATUSES.ACCEPTED, SWAP_STATUSES.COMPLETED];

/**
 * Says what a hold or refund row means, given its swap's status.
 * @param {string|undefined} swapStatus status of the related swap, if it still exists
 * @returns {'held'|'settled'|'returned'|'unlinked'} the row's outcome
 */
const outcomeOf = (swapStatus) => {
  if (!swapStatus) return 'unlinked';
  if (swapStatus === SWAP_STATUSES.PENDING) return 'held';
  return SETTLED_STATUSES.includes(swapStatus) ? 'settled' : 'returned';
};

/**
 * Adds up one member's lifetime earned, spent and currently held points.
 * @param {string|object} userId the member
 * @returns {Promise<{earned: number, spent: number, heldNow: number}>} the totals
 */
const computePointsTotals = async (userId) => {
  const rows = await PointsTransaction.find({ userId }).select('type amount relatedSwapId').lean();
  const swapIds = rows.filter((row) => row.relatedSwapId).map((row) => row.relatedSwapId);
  const swaps = swapIds.length > 0 ? await Swap.find({ _id: { $in: swapIds } }).select('status').lean() : [];
  const statusBySwap = new Map(swaps.map((swap) => [String(swap._id), swap.status]));

  const totals = { earned: 0, spent: 0, heldNow: 0 };
  for (const row of rows) {
    const amount = Math.max(0, Number(row.amount) || 0);
    const outcome = outcomeOf(statusBySwap.get(String(row.relatedSwapId)));

    if (EARNED_TYPES.includes(row.type)) {
      totals.earned += amount;
    } else if (DEBIT_TYPES.includes(row.type)) {
      totals.spent += amount;
    } else if (row.type === TYPES.HOLD) {
      // A hold whose swap no longer exists was never given back: it is spent.
      if (outcome === 'held') totals.heldNow += amount;
      else if (outcome === 'settled' || outcome === 'unlinked') totals.spent += amount;
    } else if (row.type === TYPES.REFUND) {
      if (outcome === 'settled') totals.spent -= amount;
      else if (outcome === 'unlinked') totals.earned += amount;
      // 'returned' cancels its hold; a refund on a still-pending swap is not expected.
    }
  }
  return totals;
};

module.exports = { computePointsTotals };
