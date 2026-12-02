import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import { getToken, getStoredUser } from '../utils/authStorage';
import AdminStatsCards from '../components/admin/AdminStatsCards';
import ModerationQueue from '../components/admin/ModerationQueue';
import MembersManagement from '../components/admin/MembersManagement';
import PointsAdjustmentForm from '../components/admin/PointsAdjustmentForm';
import MismatchReportsQueue from '../components/admin/MismatchReportsQueue';
import AdminActivityLog from '../components/admin/AdminActivityLog';
import '../styles/AdminPanel.css';

const AdminPanel = () => {
  const [activeTab, setActiveTab] = useState('queue'); // 'queue' | 'members' | 'points' | 'mismatch' | 'activity'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isAuthorized, setIsAuthorized] = useState(true);

  // Data states
  const [stats, setStats] = useState({});
  const [pendingItems, setPendingItems] = useState([]);
  const [users, setUsers] = useState([]);
  const [reports, setReports] = useState([]);
  const [actions, setActions] = useState([]);

  // Loading indicator for single-item mutations
  const [actionLoadingId, setActionLoadingId] = useState(null);

  const navigate = useNavigate();

  // Load all initial admin data
  const fetchAllAdminData = useCallback(async () => {
    const token = getToken();
    if (!token) {
      navigate('/login');
      return;
    }

    try {
      setLoading(true);
      setError(null);

      // Verify admin role via profile
      const user = getStoredUser();
      if (!user?.isAdmin) {
        const profileRes = await api.get('/auth/profile');
        if (!profileRes.data.data?.isAdmin) {
          setIsAuthorized(false);
          setLoading(false);
          return;
        }
      }

      // Parallel fetch of all admin resources
      const [statsRes, pendingRes, usersRes, reportsRes, actionsRes] = await Promise.allSettled([
        api.get('/admin/dashboard'),
        api.get('/admin/items/pending?limit=25'),
        api.get('/admin/users?limit=50'),
        api.get('/admin/mismatch-reports?limit=25'),
        api.get('/admin/actions?limit=15')
      ]);

      // Process results
      if (statsRes.status === 'rejected' && pendingRes.status === 'rejected') {
        const firstErr = statsRes.reason || pendingRes.reason;
        if (firstErr?.response?.status === 403) {
          setIsAuthorized(false);
          return;
        }
        setError(firstErr?.response?.data?.message || firstErr?.message || 'Failed to load admin panel data');
      }

      if (statsRes.status === 'fulfilled') {
        setStats(statsRes.value.data.data || {});
      }

      if (pendingRes.status === 'fulfilled') {
        const items = pendingRes.value.data.data?.items || [];
        setPendingItems(items);
        setStats((prev) => ({ ...prev, pendingItems: items.length }));
      }

      if (usersRes.status === 'fulfilled') {
        const userList = usersRes.value.data.data?.users || [];
        setUsers(userList);
        setStats((prev) => ({ ...prev, totalUsers: userList.length }));
      }

      if (reportsRes.status === 'fulfilled') {
        const repList = reportsRes.value.data.data?.reports || reportsRes.value.data.data || [];
        setReports(Array.isArray(repList) ? repList : []);
        setStats((prev) => ({
          ...prev,
          mismatchReports: Array.isArray(repList) ? repList.filter((r) => r.status === 'open').length : 0
        }));
      }

      if (actionsRes.status === 'fulfilled') {
        const actionList = actionsRes.value.data.data?.actions || actionsRes.value.data.data || [];
        setActions(Array.isArray(actionList) ? actionList : []);
      }
    } catch (err) {
      if (err.response?.status === 403) {
        setIsAuthorized(false);
      } else {
        setError(err.response?.data?.message || err.message || 'Failed to load admin panel data');
      }
    } finally {
      setLoading(false);
    }
  }, [navigate]);

  useEffect(() => {
    fetchAllAdminData();
  }, [fetchAllAdminData]);

  // Actions: Moderation
  const handleApproveItem = async (itemId) => {
    try {
      setActionLoadingId(itemId);
      setError(null);
      // Send the reviewed listing's updatedAt so the server refuses stale approvals with 409.
      const reviewedItem = pendingItems.find((item) => item._id === itemId);
      await api.put(`/admin/items/${itemId}/approve`, {
        reviewedAt: reviewedItem?.updatedAt
      });
      await fetchAllAdminData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to approve item');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleRejectItem = async (itemId, reason) => {
    try {
      setActionLoadingId(itemId);
      await api.put(`/admin/items/${itemId}/reject`, { reason });
      await fetchAllAdminData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reject item');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Actions: Member status
  const handleSuspendUser = async (userId, reason) => {
    try {
      setActionLoadingId(userId);
      await api.put(`/admin/users/${userId}/suspend`, { reason });
      await fetchAllAdminData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to suspend user');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleActivateUser = async (userId) => {
    try {
      setActionLoadingId(userId);
      await api.put(`/admin/users/${userId}/activate`);
      await fetchAllAdminData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to activate user');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleBanUser = async (userId, reason) => {
    try {
      setActionLoadingId(userId);
      await api.put(`/admin/users/${userId}/ban`, { reason });
      await fetchAllAdminData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to ban user');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Actions: Points adjustment
  const handleAwardBonus = async (userId, amount, reason) => {
    await api.post(`/admin/users/${userId}/points/bonus`, { amount, reason });
    await fetchAllAdminData();
  };

  const handleApplyPenalty = async (userId, amount, reason) => {
    await api.post(`/admin/users/${userId}/points/penalty`, { amount, reason });
    await fetchAllAdminData();
  };

  // Actions: Mismatch reports
  const handleResolveMismatchReport = async (reportId, action, adminNotes) => {
    try {
      setActionLoadingId(reportId);
      await api.put(`/admin/mismatch-reports/${reportId}/resolve`, { action, adminNotes });
      await fetchAllAdminData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to resolve mismatch report');
    } finally {
      setActionLoadingId(null);
    }
  };

  // Non-admin / 403 fallback screen
  if (!isAuthorized) {
    return (
      <div className="admin-page">
        <div className="shell-inner">
          <div className="admin-section" style={{ textAlign: 'center', padding: 'var(--space-16) var(--space-4)' }} role="alert">
            <h1 className="admin-title font-display" style={{ fontSize: 'var(--font-size-3xl)' }}>
              Access Restricted
            </h1>
            <p className="admin-subtitle" style={{ maxWidth: '420px', margin: 'var(--space-2) auto var(--space-6)' }}>
              This section is reserved for community administrators. If you believe this is an error, please contact support.
            </p>
            <Link to="/dashboard" className="admin-btn admin-btn-primary" style={{ display: 'inline-flex', width: 'auto' }}>
              Return to Member Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const openMismatchCount = reports.filter((r) => r.status === 'open').length;

  return (
    <div className="admin-page">
      <div className="shell-inner">
        <div className="admin-container">
          {/* Breadcrumb */}
          <nav className="admin-breadcrumb font-label" aria-label="Breadcrumb">
            <Link to="/">Home</Link>
            <span className="admin-breadcrumb-separator">/</span>
            <span>Admin</span>
          </nav>

          {/* Header */}
          <div className="admin-header">
            <h1 className="admin-title font-display">Admin</h1>
            <p className="admin-subtitle">
              Review listings, manage members and keep swaps honest.
            </p>
          </div>

          {/* Global error banner */}
          {error && (
            <div className="admin-alert" role="alert">
              <span>{error}</span>
              <button type="button" className="admin-alert-btn" onClick={fetchAllAdminData}>
                Retry
              </button>
            </div>
          )}

          {/* Filter / Section Navigation Tabs */}
          <div className="admin-tabs" role="tablist" aria-label="Admin panel sections">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'queue'}
              className={`admin-tab${activeTab === 'queue' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('queue')}
            >
              <span>Waiting for review</span>
              <span className="admin-tab-badge font-number">{pendingItems.length}</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'members'}
              className={`admin-tab${activeTab === 'members' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('members')}
            >
              <span>Members</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'points'}
              className={`admin-tab${activeTab === 'points' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('points')}
            >
              <span>Points</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mismatch'}
              className={`admin-tab${activeTab === 'mismatch' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('mismatch')}
            >
              <span>Mismatch reports</span>
              {openMismatchCount > 0 && (
                <span className="admin-tab-badge font-number">{openMismatchCount}</span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'activity'}
              className={`admin-tab${activeTab === 'activity' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('activity')}
            >
              <span>Activity log</span>
            </button>
          </div>

          {/* Top KPI Statistics Grid */}
          <AdminStatsCards stats={stats} />

          {/* Tab Views */}
          {activeTab === 'queue' && (
            <>
              {/* Listings Waiting for Review */}
              <ModerationQueue
                items={pendingItems}
                loading={loading}
                error={null}
                onApprove={handleApproveItem}
                onReject={handleRejectItem}
                actionLoadingId={actionLoadingId}
                onRetry={fetchAllAdminData}
              />

              {/* Members & Points 2-Column Section */}
              <div className="admin-split-grid">
                <MembersManagement
                  users={users}
                  loading={loading}
                  error={null}
                  onSuspendUser={handleSuspendUser}
                  onActivateUser={handleActivateUser}
                  onBanUser={handleBanUser}
                  actionLoadingId={actionLoadingId}
                  onRetry={fetchAllAdminData}
                />

                <PointsAdjustmentForm
                  users={users}
                  onAwardBonus={handleAwardBonus}
                  onApplyPenalty={handleApplyPenalty}
                  loading={actionLoadingId !== null}
                />
              </div>

              {/* Recent Admin Actions */}
              <AdminActivityLog
                actions={actions}
                loading={loading}
                error={null}
                onRetry={fetchAllAdminData}
              />
            </>
          )}

          {activeTab === 'members' && (
            <MembersManagement
              users={users}
              loading={loading}
              error={error}
              onSuspendUser={handleSuspendUser}
              onActivateUser={handleActivateUser}
              onBanUser={handleBanUser}
              actionLoadingId={actionLoadingId}
              onRetry={fetchAllAdminData}
            />
          )}

          {activeTab === 'points' && (
            <div className="admin-split-grid">
              <PointsAdjustmentForm
                users={users}
                onAwardBonus={handleAwardBonus}
                onApplyPenalty={handleApplyPenalty}
                loading={actionLoadingId !== null}
              />
              <AdminActivityLog
                actions={actions.filter((a) => a.action === 'bonus' || a.action === 'penalty')}
                loading={loading}
                error={null}
                onRetry={fetchAllAdminData}
              />
            </div>
          )}

          {activeTab === 'mismatch' && (
            <MismatchReportsQueue
              reports={reports}
              loading={loading}
              error={error}
              onResolve={handleResolveMismatchReport}
              actionLoadingId={actionLoadingId}
              onRetry={fetchAllAdminData}
            />
          )}

          {activeTab === 'activity' && (
            <AdminActivityLog
              actions={actions}
              loading={loading}
              error={error}
              onRetry={fetchAllAdminData}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminPanel;
