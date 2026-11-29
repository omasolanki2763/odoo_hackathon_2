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
  if (action.reason) return action.reason;

  const adminName = action.adminId?.username ? `@${action.adminId.username}` : 'Admin';
  switch (action.action) {
    case 'approve':
      return `${adminName} approved item #${String(action.targetId).slice(-6)}`;
    case 'reject':
      return `${adminName} rejected item #${String(action.targetId).slice(-6)}`;
    case 'suspend':
      return `${adminName} suspended user #${String(action.targetId).slice(-6)}`;
    case 'activate':
      return `${adminName} activated user #${String(action.targetId).slice(-6)}`;
    case 'ban':
      return `${adminName} banned user #${String(action.targetId).slice(-6)}`;
    case 'bonus':
      return `${adminName} awarded bonus points`;
    case 'penalty':
      return `${adminName} applied point penalty`;
    default:
      return `${adminName} performed ${action.action || 'administrative action'}`;
  }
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
