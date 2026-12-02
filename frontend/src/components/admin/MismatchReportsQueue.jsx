import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { memberHandle } from '../../utils/memberHandle';

const formatDate = (dateStr) => {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  return d.toLocaleDateString('en-US', { day: 'numeric', month: 'short' });
};

const MismatchReportsQueue = ({
  reports = [],
  loading = false,
  error = null,
  onResolve,
  actionLoadingId = null,
  onRetry
}) => {
  const [resolvingItem, setResolvingItem] = useState(null); // { id, action: 'refund' | 'dismiss' }
  const [adminNotes, setAdminNotes] = useState('');

  const handleStartResolve = (id, action) => {
    setResolvingItem({ id, action });
    setAdminNotes('');
  };

  const handleCancelResolve = () => {
    setResolvingItem(null);
    setAdminNotes('');
  };

  const handleConfirmResolve = async (id, action) => {
    await onResolve(id, action, adminNotes.trim());
    setResolvingItem(null);
    setAdminNotes('');
  };

  if (loading) {
    return (
      <section className="admin-section" aria-label="Mismatch reports triage">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">MISMATCH REPORTS</h2>
        </div>
        <div className="admin-loading" role="status" aria-label="Loading reports">
          <div className="admin-spinner" />
          <span>Loading mismatch reports...</span>
        </div>
      </section>
    );
  }

  if (error) {
    return (
      <section className="admin-section" aria-label="Mismatch reports triage">
        <div className="admin-section-header">
          <h2 className="admin-section-title font-label">MISMATCH REPORTS</h2>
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
    <section className="admin-section" aria-label="Mismatch reports triage">
      <div className="admin-section-header">
        <h2 className="admin-section-title font-label">MISMATCH REPORTS</h2>
        <span className="font-label" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-muted)' }}>
          {reports.length} total
        </span>
      </div>

      {reports.length === 0 ? (
        <div className="admin-empty" role="status">
          No mismatch reports filed. All swaps are operating cleanly.
        </div>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th scope="col">ITEM & SWAP</th>
                <th scope="col">PARTIES</th>
                <th scope="col">REASON / NOTES</th>
                <th scope="col">STATUS</th>
                <th scope="col">DATE</th>
                <th scope="col">ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => {
                const isRunning = actionLoadingId === report._id;
                const isThisResolving = resolvingItem?.id === report._id;
                const item = report.itemId || {};
                const swap = report.swapId || {};
                const reporter = report.reporterId || {};
                const reporterHandle = memberHandle(reporter.username);
                const swapId = swap._id || report.swapId;
                const isOpen = report.status === 'open';

                return (
                  <React.Fragment key={report._id}>
                    <tr className="admin-queue-row">
                      <td className="admin-cell-item">
                        <div className="admin-item-info">
                          <span style={{ fontWeight: 600 }}>{item.title || 'Swapped Item'}</span>
                          {swapId && (
                            <Link to={`/swaps/${swapId}`} className="admin-item-meta" style={{ color: 'var(--color-clay)', textDecoration: 'underline' }}>
                              View Swap #{String(swapId).slice(-6)}
                            </Link>
                          )}
                        </div>
                      </td>

                      <td data-label="Parties">
                        <div className="admin-listed-by">
                          <span className="admin-member-name">
                            Reported by:{' '}
                            {reporterHandle.href ? (
                              <Link to={reporterHandle.href} className="admin-member-name">
                                {reporterHandle.label}
                              </Link>
                            ) : (
                              reporterHandle.label
                            )}
                          </span>
                        </div>
                      </td>

                      <td className="admin-cell-reason" data-label="Reason">
                        <div style={{ maxWidth: '280px', wordBreak: 'break-word', fontSize: 'var(--font-size-xs)' }}>
                          <strong>{report.reason || 'Not as described'}</strong>
                          {report.notes && (
                            <p style={{ margin: '2px 0 0', color: 'var(--color-muted)' }}>{report.notes}</p>
                          )}
                        </div>
                      </td>

                      <td data-label="Status">
                        <span className={`admin-status-pill status-${report.status || 'open'}`}>
                          <span className="admin-status-dot" aria-hidden="true" />
                          <span>{isOpen ? 'Open' : 'Resolved'}</span>
                        </span>
                      </td>

                      <td data-label="Date">
                        <span className="font-label" style={{ fontSize: 'var(--font-size-xs)' }}>
                          {formatDate(report.createdAt)}
                        </span>
                      </td>

                      <td className="admin-cell-actions">
                        {isOpen ? (
                          <div className="admin-actions-cell">
                            <button
                              type="button"
                              className="admin-btn admin-btn-primary"
                              onClick={() => handleStartResolve(report._id, 'refund')}
                              disabled={isRunning || isThisResolving}
                            >
                              Refund
                            </button>
                            <button
                              type="button"
                              className="admin-btn admin-btn-outline"
                              onClick={() => handleStartResolve(report._id, 'dismiss')}
                              disabled={isRunning || isThisResolving}
                            >
                              Dismiss
                            </button>
                          </div>
                        ) : (
                          <span className="font-label" style={{ fontSize: 'var(--font-size-xs)', color: 'var(--color-muted)' }}>
                            {report.resolution?.action ? `${report.resolution.action.toUpperCase()}ED` : 'CLOSED'}
                          </span>
                        )}
                      </td>
                    </tr>

                    {/* In-line resolve confirmation with admin notes */}
                    {isThisResolving && (
                      <tr className="admin-confirm-row">
                        <td colSpan="6" style={{ padding: '0 var(--space-4) var(--space-4)' }}>
                          <div className="admin-inline-confirm" role="region" aria-label="Confirm report resolution">
                            <label htmlFor={`resolve-notes-${report._id}`} className="font-label" style={{ fontSize: 'var(--font-size-xs)' }}>
                              Optional resolution notes for {resolvingItem.action}:
                            </label>
                            <input
                              id={`resolve-notes-${report._id}`}
                              type="text"
                              className="admin-inline-input"
                              placeholder="e.g. Item photos verified, points refunded to buyer"
                              value={adminNotes}
                              onChange={(e) => setAdminNotes(e.target.value)}
                              autoFocus
                            />
                            <div className="admin-inline-actions">
                              <button
                                type="button"
                                className={`admin-btn ${resolvingItem.action === 'refund' ? 'admin-btn-primary' : 'admin-btn-outline'}`}
                                onClick={() => handleConfirmResolve(report._id, resolvingItem.action)}
                                disabled={isRunning}
                              >
                                {isRunning ? 'Resolving...' : `Confirm ${resolvingItem.action === 'refund' ? 'Refund' : 'Dismiss'}`}
                              </button>
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline"
                                onClick={handleCancelResolve}
                                disabled={isRunning}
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

export default MismatchReportsQueue;
