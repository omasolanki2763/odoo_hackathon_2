import React from 'react';

const formatTime = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  const day = d.getDate();
  const month = d.toLocaleDateString('en-US', { month: 'short' });
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${hours}:${minutes}`;
};

const formatActionText = (action) => {
  // If specific human-readable reason already built (e.g. "Approved Fisherman Wool Knit (mia_rewears)")
  if (action.reason && !action.reason.includes('by admin')) {
    return action.reason;
  }

  const targetTitle = action.details?.targetTitle;
  const targetUsername = action.details?.targetUsername;

  const actionVerb = (() => {
    switch (action.action || action.actionType) {
      case 'approve':
      case 'item_approve':
        return 'Approved listing';
      case 'reject':
      case 'item_reject':
        return 'Rejected listing';
      case 'delete':
      case 'item_delete':
        return 'Deleted listing';
      case 'suspend':
      case 'user_suspend':
        return 'Suspended member';
      case 'activate':
      case 'user_activate':
        return 'Activated member';
      case 'ban':
      case 'user_ban':
        return 'Banned member';
      case 'bonus':
      case 'points_bonus':
        return 'Awarded bonus points to';
      case 'penalty':
      case 'points_penalty':
        return 'Applied points penalty to';
      case 'refund':
      case 'mismatch_resolve':
        return 'Resolved mismatch report as refund for';
      case 'dismiss':
        return 'Dismissed mismatch report for';
      default:
        return action.action ? `${action.action.charAt(0).toUpperCase() + action.action.slice(1)} on` : 'Updated';
    }
  })();

  if (targetTitle && targetUsername) {
    return `${actionVerb} ${targetTitle} (@${targetUsername})`;
  }

  if (targetTitle) {
    return `${actionVerb} ${targetTitle}`;
  }

  if (targetUsername) {
    return `${actionVerb} @${targetUsername}`;
  }

  if (action.targetType && action.targetId) {
    return `${actionVerb} ${action.targetType} #${String(action.targetId).slice(-6)}`;
  }

  if (action.details?.notes) {
    return `${actionVerb}: ${action.details.notes}`;
  }

  return `${actionVerb} ${action.targetType || 'record'}`;
};

const AdminActivityLog = ({ actions = [], loading = false, error = null, onRetry }) => {
  if (loading) {
    return (
      <section className="admin-section" aria-label="Recent admin actions">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">RECENT ADMIN ACTIONS</h2>
        </div>
        <div className="admin-loading" role="status" aria-label="Loading activity log">
          <div className="admin-spinner" />
          <span>Loading activity log...</span>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="admin-section" aria-label="Recent admin actions">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">RECENT ADMIN ACTIONS</h2>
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
    <section className="admin-section" aria-label="Recent admin actions">
      <div className="admin-section-header">
        <h2 className="admin-section-title font-label">RECENT ADMIN ACTIONS</h2>
        <span className="font-label" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-muted)' }}>
          {actions.length} recorded
        </span>
      </div>

      {actions.length === 0 ? (
        <div className="admin-empty" role="status">
          No admin actions recorded yet.
        </div>
      ) : (
        <div className="admin-actions-list">
          {actions.map((act) => (
            <div key={act._id} className="admin-action-entry">
              <time className="admin-action-time font-label" dateTime={act.createdAt}>
                {formatTime(act.createdAt)}
              </time>
              <span className="admin-action-desc">{formatActionText(act)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};

export default AdminActivityLog;
