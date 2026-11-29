import React, { useState } from 'react';
import { Link } from 'react-router-dom';

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

const formatCondition = (condition) => {
  switch (condition) {
    case 'new': return 'Brand New (10/10)';
    case 'like-new': return 'Like New (9.5/10)';
    case 'good': return 'Good (8/10)';
    case 'fair': return 'Fair (6/10)';
    case 'worn': return 'Worn (4/10)';
    default: return condition || 'Not specified';
  }
};

const ModerationQueue = ({
  items = [],
  loading = false,
  error = null,
  onApprove,
  onReject,
  actionLoadingId = null,
  onRetry
}) => {
  const [rejectingId, setRejectingId] = useState(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState('');

  const handleStartReject = (id) => {
    setRejectingId(id);
    setRejectReason('');
    setRejectError('');
  };

  const handleCancelReject = () => {
    setRejectingId(null);
    setRejectReason('');
    setRejectError('');
  };

  const handleConfirmReject = async (id) => {
    if (!rejectReason.trim()) {
      setRejectError('A rejection reason is required.');
      return;
    }
    await onReject(id, rejectReason.trim());
    setRejectingId(null);
    setRejectReason('');
  };

  if (loading) {
    return (
      <section className="admin-section" aria-label="Moderation queue">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">LISTINGS WAITING FOR REVIEW</h2>
        </div>
        <div className="admin-loading" role="status" aria-label="Loading pending items">
          <div className="admin-spinner" />
          <span>Loading moderation items...</span>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="admin-section" aria-label="Moderation queue">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">LISTINGS WAITING FOR REVIEW</h2>
        </div>
        <div className="admin-alert" role="alert">
          <span>{error}</span>
          {onRetry && (
            <button type="button" className="admin-alert-btn" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="admin-section" aria-label="Moderation queue">
      <div className="admin-section-header">
        <h2 className="admin-section-title font-label">LISTINGS WAITING FOR REVIEW</h2>
        <span className="font-label" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-muted)' }}>
          {items.length} pending
        </span>
      </div>

      {items.length === 0 ? (
        <div className="admin-empty" role="status">
          No listings waiting for review. All submissions are processed.
        </div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">ITEM</th>
                <th scope="col">LISTED BY</th>
                <th scope="col">CLAIMED CONDITION</th>
                <th scope="col">POINTS</th>
                <th scope="col">SUBMITTED</th>
                <th scope="col">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isItemActionRunning = actionLoadingId === item._id;
                const isThisRejecting = rejectingId === item._id;
                const user = item.userId || {};
                const username = user.username || 'member';
                const rating = typeof user.rating === 'number' ? user.rating : (user.ratingAverage || 5.0);
                const isLowRating = rating > 0 && rating < 3.5;
                const photoUrl = item.images?.[0] || item.image || null;

                return (
                  <React.Fragment key={item._id}>
                    <tr>
                      <td>
                        <div className="admin-item-cell">
                          {photoUrl ? (
                            <img
                              src={photoUrl}
                              alt={item.title}
                              className="admin-item-thumb"
                            />
                          ) : (
                            <div className="admin-item-thumb-placeholder" aria-hidden="true">
                              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                                <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
                              </svg>
                            </div>
                          )}
                          <div className="admin-item-info">
                            <Link to={`/items/${item._id}`} className="admin-item-title">
                              {item.title}
                            </Link>
                            <span className="admin-item-meta">
                              {item.category ? item.category.toUpperCase() : 'GARMENT'} &bull; Size {item.size || 'M'}
                            </span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <div className="admin-listed-by">
                          <span className="admin-member-name">{username}</span>
                          <div className="admin-rating-stars" aria-label={`Rating ${rating.toFixed(1)} out of 5`}>
                            <span>{'★'.repeat(Math.round(rating))}</span>
                            <span>{'☆'.repeat(5 - Math.round(rating))}</span>
                            <span className="admin-rating-num font-number">{rating.toFixed(1)}</span>
                          </div>
                        </div>
                      </td>

                      <td>
                        <span>{formatCondition(item.condition)}</span>
                      </td>

                      <td>
                        <span className="font-number" style={{ fontWeight: 600 }}>
                          {item.pointsValue || item.points || 0}
                        </span>
                      </td>

                      <td>
                        <span className="font-label" style={{ fontSize: 'var(--font-size-xs)' }}>
                          {formatDate(item.createdAt)}
                        </span>
                      </td>

                      <td>
                        <div className="admin-actions-cell">
                          <button
                            type="button"
                            className="admin-btn admin-btn-primary"
                            onClick={() => onApprove(item._id)}
                            disabled={isItemActionRunning || isThisRejecting}
                            aria-label={`Approve ${item.title}`}
                          >
                            {isItemActionRunning ? 'Processing...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-danger-outline"
                            onClick={() => handleStartReject(item._id)}
                            disabled={isItemActionRunning || isThisRejecting}
                            aria-label={`Reject ${item.title}`}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Low rating warning if applicable */}
                    {isLowRating && !isThisRejecting && (
                      <tr>
                        <td colSpan="6" style={{ padding: '0 var(--space-4) var(--space-3)' }}>
                          <div className="admin-rating-warning" role="note">
                            {username} is rated {rating.toFixed(1)}: check the photos and condition details closely before approving.
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* In-line reject confirmation prompt */}
                    {isThisRejecting && (
                      <tr>
                        <td colSpan="6" style={{ padding: '0 var(--space-4) var(--space-4)' }}>
                          <div className="admin-inline-confirm" role="region" aria-label={`Reject reason for ${item.title}`}>
                            <label htmlFor={`reject-reason-${item._id}`} className="font-label" style={{ fontSize: 'var(--font-size-xs)' }}>
                              Rejection reason (shown to member):
                            </label>
                            <input
                              id={`reject-reason-${item._id}`}
                              type="text"
                              className="admin-inline-input"
                              placeholder="e.g. Unclear photos, brand label missing, condition mismatch"
                              value={rejectReason}
                              onChange={(e) => {
                                setRejectReason(e.target.value);
                                if (rejectError) setRejectError('');
                              }}
                              autoFocus
                            />
                            {rejectError && (
                              <span style={{ color: 'var(--color-red)', fontSize: 'var(--font-size-xs)' }} role="alert">
                                {rejectError}
                              </span>
                            )}
                            <div className="admin-inline-actions">
                              <button
                                type="button"
                                className="admin-btn admin-btn-danger-outline"
                                onClick={() => handleConfirmReject(item._id)}
                                disabled={isItemActionRunning}
                              >
                                {isItemActionRunning ? 'Rejecting...' : 'Confirm Rejection'}
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                onClick={handleCancelReject}
                                disabled={isItemActionRunning}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

export default ModerationQueue;
