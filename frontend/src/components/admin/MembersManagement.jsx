import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { memberHandle } from '../../utils/memberHandle';

const MembersManagement = ({
  users = [],
  loading = false,
  error = null,
  onSuspendUser,
  onActivateUser,
  onBanUser,
  actionLoadingId = null,
  onRetry
}) => {
  const [activeAction, setActiveAction] = useState(null); // { userId, type: 'suspend' | 'ban', label }
  const [actionReason, setActionReason] = useState('');
  const [actionError, setActionError] = useState('');

  const handleStartAction = (userId, type, label) => {
    setActiveAction({ userId, type, label });
    setActionReason('');
    setActionError('');
  };

  const handleCancelAction = () => {
    setActiveAction(null);
    setActionReason('');
    setActionError('');
  };

  const handleConfirmAction = async () => {
    if (!activeAction) return;

    if (activeAction.type === 'ban' && !actionReason.trim()) {
      setActionError('A reason is required to ban a member.');
      return;
    }

    if (activeAction.type === 'suspend') {
      await onSuspendUser(activeAction.userId, actionReason.trim());
    } else if (activeAction.type === 'ban') {
      await onBanUser(activeAction.userId, actionReason.trim());
    }

    setActiveAction(null);
    setActionReason('');
  };

  if (loading) {
    return (
      <section className="admin-section" aria-label="Members management">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">MEMBERS</h2>
        </div>
        <div className="admin-loading" role="status" aria-label="Loading members list">
          <div className="admin-spinner" />
          <span>Loading members...</span>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="admin-section" aria-label="Members management">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">MEMBERS</h2>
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
    <section className="admin-section" aria-label="Members management">
      <div className="admin-section-header">
        <h2 className="admin-section-title font-label">MEMBERS</h2>
        <span className="font-label" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-muted)' }}>
          {users.length} registered
        </span>
      </div>

      {users.length === 0 ? (
        <div className="admin-empty" role="status">
          No members found.
        </div>
      ) : (
        <div className="admin-members-list">
          {users.map((user) => {
            const isRunning = actionLoadingId === user._id;
            const isThisAction = activeAction?.userId === user._id;
            const handle = memberHandle(user.username);
            const rawUsername = user.username || 'member';
            const actionName = handle.href ? rawUsername : handle.label;
            const initial = handle.href ? rawUsername.charAt(0).toUpperCase() : 'F';
            const hasRating = typeof user.rating === 'number' && user.rating > 0;
            const rating = hasRating ? user.rating : null;
            const status = user.status || 'active';

            return (
              <div key={user._id} className="admin-member-row">
                <div className="admin-member-left">
                  <div className="admin-member-avatar" aria-hidden="true">
                    {initial}
                  </div>
                  <div className="admin-listed-by">
                    {handle.href ? (
                      <Link to={handle.href} className="admin-member-name">
                        {handle.label}
                      </Link>
                    ) : (
                      <span className="admin-member-name">{handle.label}</span>
                    )}
                    {hasRating ? (
                      <div className="admin-rating-stars" aria-label={`Rating ${rating.toFixed(1)} out of 5`}>
                        <span>{'★'.repeat(Math.round(rating))}</span>
                        <span className="admin-rating-num font-number">{rating.toFixed(1)}</span>
                      </div>
                    ) : (
                      <span className="admin-no-rating font-label">No ratings yet</span>
                    )}
                  </div>
                </div>

                <div className={`admin-status-pill status-${status}`}>
                  <span className="admin-status-dot" aria-hidden="true" />
                  <span>{status === 'active' ? 'Active' : status === 'suspended' ? 'Suspended' : 'Banned'}</span>
                </div>

                <div className="admin-actions-cell">
                  {user.isAdmin ? (
                    <span className="admin-no-rating font-label">Admin</span>
                  ) : (
                    <>
                      {status === 'active' && (
                        <>
                          <button
                            type="button"
                            className="admin-btn admin-btn-outline"
                            onClick={() => handleStartAction(user._id, 'suspend', handle.label)}
                            disabled={isRunning || isThisAction}
                            aria-label={`Suspend member ${actionName}`}
                          >
                            Suspend
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-danger-outline"
                            onClick={() => handleStartAction(user._id, 'ban', handle.label)}
                            disabled={isRunning || isThisAction}
                            aria-label={`Ban member ${actionName}`}
                          >
                            Ban
                          </button>
                        </>
                      )}

                      {status === 'suspended' && (
                        <>
                          <button
                            type="button"
                            className="admin-btn admin-btn-primary"
                            onClick={() => onActivateUser(user._id)}
                            disabled={isRunning || isThisAction}
                            aria-label={`Activate member ${actionName}`}
                          >
                            {isRunning ? 'Activating...' : 'Activate'}
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-danger-outline"
                            onClick={() => handleStartAction(user._id, 'ban', handle.label)}
                            disabled={isRunning || isThisAction}
                            aria-label={`Ban member ${actionName}`}
                          >
                            Ban
                          </button>
                        </>
                      )}

                      {status === 'banned' && (
                        <button
                          type="button"
                          className="admin-btn admin-btn-primary"
                          onClick={() => onActivateUser(user._id)}
                          disabled={isRunning || isThisAction}
                          aria-label={`Re-activate banned member ${actionName}`}
                        >
                          {isRunning ? 'Activating...' : 'Activate'}
                        </button>
                      )}
                    </>
                  )}
                </div>

                {/* In-Page Inline Destructive Action Confirmation */}
                {isThisAction && (
                  <div className="admin-member-action-prompt" role="region" aria-label={`Confirm ${activeAction.type} for ${actionName}`}>
                    <div className="admin-confirm-box" style={{ marginTop: 'var(--space-2)' }}>
                      <div className="admin-confirm-header">
                        <span className="font-label" style={{ fontWeight: 600, color: 'var(--color-clay)' }}>
                          CONFIRM {activeAction.type.toUpperCase()}
                        </span>
                        <p className="admin-confirm-prompt">
                          {activeAction.type === 'ban'
                            ? `Are you sure you want to permanently ban ${activeAction.label}? A reason is required.`
                            : `Suspend account for ${activeAction.label}? The user will not be able to propose or accept swaps.`}
                        </p>
                      </div>

                      <div className="admin-confirm-input-wrap">
                        <label htmlFor={`member-action-reason-${user._id}`} className="admin-field-label">
                          REASON {activeAction.type === 'ban' ? '*' : '(OPTIONAL)'}
                        </label>
                        <input
                          id={`member-action-reason-${user._id}`}
                          type="text"
                          className="admin-input"
                          placeholder={activeAction.type === 'ban' ? 'e.g. Counterfeit goods, harassment, or non-delivery' : 'e.g. Temporary dispute review'}
                          value={actionReason}
                          onChange={(e) => setActionReason(e.target.value)}
                          autoFocus
                        />
                        {actionError && (
                          <span className="admin-field-error font-label" role="alert">
                            {actionError}
                          </span>
                        )}
                      </div>

                      <div className="admin-confirm-actions">
                        <button
                          type="button"
                          className="admin-btn admin-btn-danger"
                          onClick={handleConfirmAction}
                          disabled={isRunning}
                        >
                          {isRunning ? 'Processing...' : `Confirm ${activeAction.type}`}
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-outline"
                          onClick={handleCancelAction}
                          disabled={isRunning}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};

export default MembersManagement;
