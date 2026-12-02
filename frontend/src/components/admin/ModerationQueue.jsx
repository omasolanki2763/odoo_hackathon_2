import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { memberHandle } from '../../utils/memberHandle';

const getItemImageUrl = (item) => {
  if (!item?.images || item.images.length === 0) return item?.image || null;
  const primary = item.images.find((img) => img && img.isPrimary && img.url);
  if (primary?.url) return primary.url;
  const first = item.images[0];
  if (typeof first === 'string') return first;
  return first?.url || item?.image || null;
};

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

const formatCondition = (condition) => {
  if (!condition) return 'Not specified';
  const c = String(condition).toLowerCase().trim();
  switch (c) {
    case 'brand-new':
    case 'new':
      return 'New';
    case 'like-new':
    case 'like new':
      return 'Like new';
    case 'good':
      return 'Good';
    case 'fair':
      return 'Fair';
    case 'worn':
    case 'poor':
      return 'Worn';
    default:
      return c.charAt(0).toUpperCase() + c.slice(1).replace(/-/g, ' ');
  }
};

const ItemThumbnail = ({ src }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (!src || hasError) {
    return (
      <div className="admin-item-thumb-placeholder" aria-hidden="true">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z" />
        </svg>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt=""
      className="admin-item-thumb"
      onError={() => setHasError(true)}
    />
  );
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
                const user = item.userId || item.user || {};
                const userHandle = memberHandle(user.username);
                const hasRating = typeof user.rating === 'number' && user.rating > 0;
                const rating = hasRating ? user.rating : null;
                const isLowRating = hasRating && rating < 3.5;
                const photoUrl = getItemImageUrl(item);

                return (
                  <React.Fragment key={item._id}>
                    <tr className="admin-queue-row">
                      <td className="admin-cell-item">
                        <div className="admin-item-cell">
                          <ItemThumbnail src={photoUrl} title={item.title} />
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

                      <td className="admin-cell-owner" data-label="Listed by">
                        <div className="admin-listed-by">
                          {userHandle.href ? (
                            <Link to={userHandle.href} className="admin-member-name">
                              {userHandle.label}
                            </Link>
                          ) : (
                            <span className="admin-member-name">{userHandle.label}</span>
                          )}
                          {hasRating ? (
                            <div className="admin-rating-stars" aria-label={`Rating ${rating.toFixed(1)} out of 5`}>
                              <span>{'★'.repeat(Math.round(rating))}</span>
                              <span>{'☆'.repeat(Math.max(0, 5 - Math.round(rating)))}</span>
                              <span className="admin-rating-num font-number">{rating.toFixed(1)}</span>
                            </div>
                          ) : (
                            <span className="admin-no-rating font-label">No ratings yet</span>
                          )}
                        </div>
                      </td>

                      <td data-label="Condition">
                        <span>{formatCondition(item.condition)}</span>
                      </td>

                      <td data-label="Points">
                        <span className="font-number" style={{ fontWeight: 600 }}>
                          {item.pointsValue || item.points || 0}
                        </span>
                      </td>

                      <td data-label="Submitted">
                        <time className="font-label" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-muted)' }} dateTime={item.createdAt}>
                          {formatDate(item.createdAt)}
                        </time>
                      </td>

                      <td className="admin-cell-actions">
                        <div className="admin-actions-cell">
                          <button
                            type="button"
                            className="admin-btn admin-btn-primary"
                            onClick={() => onApprove(item._id)}
                            disabled={isItemActionRunning || isThisRejecting}
                            aria-label={`Approve ${item.title}`}
                          >
                            {isItemActionRunning && !isThisRejecting ? 'Approving...' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-outline"
                            onClick={() => handleStartReject(item._id)}
                            disabled={isItemActionRunning || isThisRejecting}
                            aria-label={`Reject ${item.title}`}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>

                    {/* Low rating warning if member rating < 3.5 */}
                    {isLowRating && !isThisRejecting && (
                      <tr className="admin-warning-row">
                        <td colSpan="6">
                          <div className="admin-warning-banner" role="status">
                            <span className="admin-warning-icon" aria-hidden="true">&#9888;</span>
                            <span>
                              Member has a low trust rating ({rating.toFixed(1)} / 5.0). Please inspect description and measurements closely before approving.
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}

                    {/* In-Page Inline Rejection Confirmation Prompt */}
                    {isThisRejecting && (
                      <tr className="admin-confirm-row">
                        <td colSpan="6">
                          <div className="admin-confirm-box" role="region" aria-label={`Reject confirmation for ${item.title}`}>
                            <div className="admin-confirm-header">
                              <span className="font-label" style={{ fontWeight: 600, color: 'var(--color-clay)' }}>
                                REJECT LISTING
                              </span>
                              <p className="admin-confirm-prompt">
                                Give a reason for rejecting "{item.title}". The seller will see this note in their notifications.
                              </p>
                            </div>

                            <div className="admin-confirm-input-wrap">
                              <label htmlFor={`reject-reason-${item._id}`} className="admin-field-label">
                                REJECTION REASON *
                              </label>
                              <input
                                id={`reject-reason-${item._id}`}
                                type="text"
                                className="admin-input"
                                placeholder="e.g. Blurry tags, prohibited synthetic blend, or inaccurate condition"
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                autoFocus
                              />
                              {rejectError && (
                                <span className="admin-field-error font-label" role="alert">
                                  {rejectError}
                                </span>
                              )}
                            </div>

                            <div className="admin-confirm-actions">
                              <button
                                type="button"
                                className="admin-btn admin-btn-danger"
                                onClick={() => handleConfirmReject(item._id)}
                                disabled={isItemActionRunning}
                              >
                                {isItemActionRunning ? 'Rejecting...' : 'Confirm rejection'}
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
