import React, { useState } from 'react';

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
  const [activeAction, setActiveAction] = useState(null); // { userId, type: 'suspend' | 'ban' }
  const [actionReason, setActionReason] = useState('');

  const handleStartAction = (userId, type) => {
    setActiveAction({ userId, type });
    setActionReason('');
  };

  const handleCancelAction = () => {
    setActiveAction(null);
    setActionReason('');
  };

  const handleConfirmAction = async (userId, type) => {
    if (type === 'suspend') {
      await onSuspendUser(userId, actionReason.trim());
    } else if (type === 'ban') {
      await onBanUser(userId, actionReason.trim());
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
        <div className="admin-loading" role="status" aria-label="Loading members">
          <div className="admin-spinner" />
          <span>Loading member roster...</span>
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
            const username = user.username || 'member';
            const initial = username.charAt(0).toUpperCase();
            const rating = typeof user.rating === 'number' ? user.rating : (user.ratingAverage || 5.0);
            const status = user.status || 'active';

            return (
              <div key={user._id} className="admin-member-row">
                <div className="admin-member-left">
                  <div className="admin-member-avatar" aria-hidden="true">
                    {initial}
                  </div>
                  <div className="admin-listed-by">
                    <span className="admin-member-name">{username}</span>
                    <div className="admin-rating-stars" aria-label={`Rating ${rating.toFixed(1)} out of 5`}>
                      <span>{'★'.repeat(Math.round(rating))}</span>
                      <span className="admin-rating-num font-number">{rating.toFixed(1)}</span>
                    </div>
                  </div>
                </div>

                <div className={`admin-status-pill status-${status}`}>
                  <span className="admin-status-dot" aria-hidden="true" />
                  <span>{status === 'active' ? 'Active' : status === 'suspended' ? 'Suspended' : 'Banned'}</span>
                </div>

                <div className="admin-actions-cell">
                  {status === 'active' && (
                    <>
                      <button
                        type="button"
                        className="admin-btn admin-btn-outline"
                        onClick={() => handleStartAction(user._id, 'suspend')}
                        disabled={isRunning || isThisAction}
                      >
                        Suspend
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-danger-outline"
                        onClick={() => handleStartAction(user._id, 'ban')}
                        disabled={isRunning || isThisAction}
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
                      >
                        {isRunning ? 'Activating...' : 'Activate'}
                      </button>
                      <button
                        type="button"
                        className="admin-btn admin-btn-danger-outline"
                        onClick={() => handleStartAction(user._id, 'ban')}
                        disabled={isRunning || isThisAction}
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
                    >
                      {isRunning ? 'Activating...' : 'Activate'}
                    </button>
                  )}
                </div>

                {/* Inline confirmation for suspend/ban */}
                {isThisAction && (
                  <div className="admin-inline-confirm" style={{ width: '100%', marginTop: 'var(--space-2)' }}>
                    <label htmlFor={`reason-${user._id}`} className="font-label" style={{ fontSize: 'var(--font-size-xs)' }}>
                      Reason for {activeAction.type} (shown to member):
                    </label>
                    <input
                      id={`reason-${user._id}`}
                      type="text"
                      className="admin-inline-input"
                      placeholder={`e.g. Terms violation, multiple report complaints`}
                      value={actionReason}
                      onChange={(e) => setActionReason(e.target.value)}
                      autoFocus
                    />
                    <div className="admin-inline-actions">
                      <button
                        type="button"
                        className={`admin-btn ${activeAction.type === 'ban' ? 'admin-btn-danger-outline' : 'admin-btn-primary'}`}
                        onClick={() => handleConfirmAction(user._id, activeAction.type)}
                        disabled={isRunning}
                      >
                        {isRunning ? 'Processing...' : `Confirm ${activeAction.type.charAt(0).toUpperCase() + activeAction.type.slice(1)}`}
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
