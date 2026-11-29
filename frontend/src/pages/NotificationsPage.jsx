import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getToken } from '../utils/authStorage';
import '../styles/NotificationsPage.css';

const DEFAULT_PREFERENCES = {
  newSwapRequests: true,
  swapStatusChanges: true,
  pointsActivity: false,
  adminDecisions: true
};

const formatDateGroup = (dateString) => {
  if (!dateString) return 'Earlier';
  const date = new Date(dateString);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const itemDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diffTime = today.getTime() - itemDate.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays > 1 && diffDays < 7) return 'This Week';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
  });
};

const formatTimeAgo = (dateString) => {
  if (!dateString) return '';
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffMinutes < 1) return 'Just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays}d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const getNotificationIcon = (type) => {
  if (type.startsWith('swap_')) {
    return (
      <div className="notification-icon-wrap type-swap" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m16 3 4 4-4 4" />
          <path d="M20 7H4" />
          <path d="m8 21-4-4 4-4" />
          <path d="M4 17h16" />
        </svg>
      </div>
    );
  }

  if (type.startsWith('points_')) {
    return (
      <div className="notification-icon-wrap type-points" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 6v12" />
          <path d="M8 10h8" />
        </svg>
      </div>
    );
  }

  if (type.startsWith('item_') || type === 'admin_action') {
    return (
      <div className="notification-icon-wrap type-admin" aria-hidden="true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      </div>
    );
  }

  return (
    <div className="notification-icon-wrap" aria-hidden="true">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
        <path d="M13.73 21a2 2 0 0 1-3.46 0" />
      </svg>
    </div>
  );
};

const getNotificationTarget = (notification) => {
  if (notification.data?.swapId) {
    return `/swaps/${notification.data.swapId}`;
  }
  if (notification.data?.itemId) {
    return `/items/${notification.data.itemId}`;
  }
  if (notification.type?.startsWith('points_')) {
    return '/dashboard';
  }
  return null;
};

const NotificationsPage = () => {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [markingAll, setMarkingAll] = useState(false);
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES);
  const [prefStatus, setPrefStatus] = useState('');

  const navigate = useNavigate();

  const fetchNotifications = useCallback(async () => {
    const token = getToken();
    if (!token) return;

    try {
      setLoading(true);
      setError(null);

      const res = await fetch('/api/notifications?limit=50', {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!res.ok) {
        throw new Error('Unable to load notifications. Please check your connection.');
      }

      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setNotifications(json.data);
      } else {
        setNotifications([]);
      }
    } catch (err) {
      setError(err.message || 'Failed to load notifications');
    } finally {
      setLoading(false);
    }
  }, []);

  const fetchPreferences = useCallback(async () => {
    const token = getToken();
    if (!token) return;

    try {
      const res = await fetch('/api/auth/profile', {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });
      if (res.ok) {
        const json = await res.json();
        const serverPrefs = json.data?.preferences?.notifications;
        if (serverPrefs && typeof serverPrefs === 'object') {
          setPreferences({
            newSwapRequests: serverPrefs.newSwapRequests ?? true,
            swapStatusChanges: serverPrefs.swapStatusChanges ?? true,
            pointsActivity: serverPrefs.pointsActivity ?? false,
            adminDecisions: serverPrefs.adminDecisions ?? true
          });
        }
      }
    } catch {
      // Keep defaults
    }
  }, []);

  useEffect(() => {
    fetchNotifications();
    fetchPreferences();
  }, [fetchNotifications, fetchPreferences]);

  const handleMarkAllRead = async () => {
    const token = getToken();
    if (!token || markingAll) return;

    try {
      setMarkingAll(true);
      const res = await fetch('/api/notifications/read-all', {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (res.ok) {
        setNotifications((prev) =>
          prev.map((item) => ({ ...item, isRead: true }))
        );
        window.dispatchEvent(new Event('notifications-updated'));
      }
    } catch {
      // Handle error gracefully
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkOneRead = async (id, event) => {
    if (event) event.stopPropagation();
    const token = getToken();
    if (!token) return;

    try {
      const res = await fetch(`/api/notifications/${id}/read`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (res.ok) {
        setNotifications((prev) =>
          prev.map((item) => (item._id === id ? { ...item, isRead: true } : item))
        );
        window.dispatchEvent(new Event('notifications-updated'));
      }
    } catch {
      // Ignore
    }
  };

  const handleNotificationClick = async (notification) => {
    if (!notification.isRead) {
      await handleMarkOneRead(notification._id);
    }
    const target = getNotificationTarget(notification);
    if (target) {
      navigate(target);
    }
  };

  const handlePreferenceToggle = async (key) => {
    const updated = {
      ...preferences,
      [key]: !preferences[key]
    };
    setPreferences(updated);
    setPrefStatus('Saving...');

    const token = getToken();
    if (!token) return;

    try {
      const res = await fetch('/api/auth/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          preferences: {
            notifications: updated
          }
        })
      });

      if (res.ok) {
        setPrefStatus('Preferences saved');
        setTimeout(() => setPrefStatus(''), 2500);
      } else {
        setPrefStatus('Failed to save');
      }
    } catch {
      setPrefStatus('Network error');
    }
  };

  // Filter calculations
  const counts = useMemo(() => {
    let unread = 0;
    let swaps = 0;
    let points = 0;
    let admin = 0;

    for (const n of notifications) {
      if (!n.isRead) unread += 1;
      if (n.type?.startsWith('swap_')) swaps += 1;
      if (n.type?.startsWith('points_')) points += 1;
      if (n.type?.startsWith('item_') || n.type === 'admin_action') admin += 1;
    }

    return {
      all: notifications.length,
      unread,
      swaps,
      points,
      admin
    };
  }, [notifications]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (activeFilter === 'unread') return !n.isRead;
      if (activeFilter === 'swaps') return n.type?.startsWith('swap_');
      if (activeFilter === 'points') return n.type?.startsWith('points_');
      if (activeFilter === 'admin') return n.type?.startsWith('item_') || n.type === 'admin_action';
      return true;
    });
  }, [notifications, activeFilter]);

  // Group filtered notifications by date
  const groupedNotifications = useMemo(() => {
    const groups = {};
    for (const n of filteredNotifications) {
      const groupKey = formatDateGroup(n.createdAt);
      if (!groups[groupKey]) {
        groups[groupKey] = [];
      }
      groups[groupKey].push(n);
    }
    return Object.entries(groups);
  }, [filteredNotifications]);

  return (
    <div className="notifications-page">
      <div className="shell-inner">
        <div className="notifications-container">
          {/* Header */}
          <div className="notifications-header">
            <div className="notifications-header-text">
              <span className="notifications-eyebrow">CIRCULATION INBOX</span>
              <h1 className="notifications-title font-display">NOTIFICATIONS</h1>
              <p className="notifications-subtitle">
                Activity across your swaps, listings, and community reputation
              </p>
            </div>

            <div className="notifications-header-actions">
              <button
                type="button"
                className="notifications-mark-all-btn"
                onClick={handleMarkAllRead}
                disabled={markingAll || counts.unread === 0}
                aria-label="Mark all notifications as read"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M18 6 7 17l-5-5" />
                  <path d="m22 10-7.5 7.5L13 16" />
                </svg>
                <span>{markingAll ? 'Marking...' : 'Mark all as read'}</span>
              </button>
            </div>
          </div>

          {/* Error Alert */}
          {error && (
            <div className="notifications-alert" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="notifications-alert-btn"
                onClick={fetchNotifications}
              >
                Retry
              </button>
            </div>
          )}

          {/* Main Layout */}
          <div className="notifications-layout">
            {/* Left Column: Tabs & List */}
            <main className="notifications-main" aria-label="Notifications inbox">
              {/* Filter Tabs */}
              <div className="notifications-tabs" role="tablist" aria-label="Notification filters">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === 'all'}
                  className={`notifications-tab${activeFilter === 'all' ? ' is-active' : ''}`}
                  onClick={() => setActiveFilter('all')}
                >
                  <span>All</span>
                  <span className="notifications-tab-count font-number">{counts.all}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === 'unread'}
                  className={`notifications-tab${activeFilter === 'unread' ? ' is-active' : ''}`}
                  onClick={() => setActiveFilter('unread')}
                >
                  <span>Unread</span>
                  <span className="notifications-tab-count font-number">{counts.unread}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === 'swaps'}
                  className={`notifications-tab${activeFilter === 'swaps' ? ' is-active' : ''}`}
                  onClick={() => setActiveFilter('swaps')}
                >
                  <span>Swaps</span>
                  <span className="notifications-tab-count font-number">{counts.swaps}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === 'points'}
                  className={`notifications-tab${activeFilter === 'points' ? ' is-active' : ''}`}
                  onClick={() => setActiveFilter('points')}
                >
                  <span>Points</span>
                  <span className="notifications-tab-count font-number">{counts.points}</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={activeFilter === 'admin'}
                  className={`notifications-tab${activeFilter === 'admin' ? ' is-active' : ''}`}
                  onClick={() => setActiveFilter('admin')}
                >
                  <span>Admin</span>
                  <span className="notifications-tab-count font-number">{counts.admin}</span>
                </button>
              </div>

              {/* Loading State */}
              {loading ? (
                <div className="notifications-loading" role="status" aria-label="Loading notifications">
                  <div className="notifications-spinner" />
                  <span>Loading circulation updates...</span>
                </div>
              ) : filteredNotifications.length === 0 ? (
                /* Empty State */
                <div className="notifications-empty" role="status">
                  <div className="notifications-empty-icon" aria-hidden="true">
                    <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                    </svg>
                  </div>
                  <h3 className="notifications-empty-title font-display">No notifications</h3>
                  <p className="notifications-empty-desc">
                    {activeFilter === 'unread'
                      ? 'You are all caught up! No unread notifications.'
                      : activeFilter === 'all'
                      ? 'Your inbox is clear. Activities and updates will appear here.'
                      : `No ${activeFilter} notifications to show right now.`}
                  </p>
                </div>
              ) : (
                /* Grouped Notification List */
                <div className="notifications-feed">
                  {groupedNotifications.map(([groupTitle, items]) => (
                    <section key={groupTitle} className="notifications-group" aria-label={`Notifications from ${groupTitle}`}>
                      <h2 className="notifications-group-header font-label">{groupTitle}</h2>
                      <div className="notifications-list" role="list">
                        {items.map((item) => {
                          const target = getNotificationTarget(item);
                          return (
                            <div
                              key={item._id}
                              role="listitem"
                              tabIndex={0}
                              className={`notification-item${!item.isRead ? ' is-unread' : ''}`}
                              onClick={() => handleNotificationClick(item)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleNotificationClick(item);
                                }
                              }}
                              aria-label={`${item.title}. ${!item.isRead ? 'Unread.' : ''}`}
                            >
                              {!item.isRead && (
                                <span className="notification-unread-dot" aria-hidden="true" />
                              )}

                              {getNotificationIcon(item.type)}

                              <div className="notification-body">
                                <div className="notification-title-row">
                                  <h3 className="notification-title">{item.title}</h3>
                                  <time className="notification-time font-label" dateTime={item.createdAt}>
                                    {formatTimeAgo(item.createdAt)}
                                  </time>
                                </div>

                                <p className="notification-message">{item.message}</p>

                                {target && (
                                  <span className="notification-action-link" aria-hidden="true">
                                    <span>View details</span>
                                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                      <path d="M5 12h14" />
                                      <path d="m12 5 7 7-7 7" />
                                    </svg>
                                  </span>
                                )}
                              </div>

                              {!item.isRead && (
                                <div className="notification-actions">
                                  <button
                                    type="button"
                                    className="notification-read-btn"
                                    title="Mark as read"
                                    aria-label="Mark as read"
                                    onClick={(e) => handleMarkOneRead(item._id, e)}
                                  >
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M20 6 9 17l-5-5" />
                                    </svg>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  ))}
                </div>
              )}
            </main>

            {/* Right Column: Email Preferences Sidebar */}
            <aside className="notifications-sidebar" aria-label="Notification settings">
              <div className="preferences-card">
                <div className="preferences-header">
                  <span className="preferences-eyebrow font-label">EMAIL ALERTS</span>
                  <h2 className="preferences-title font-display">ALSO EMAIL ME ABOUT</h2>
                  <p className="preferences-desc">
                    Choose which events send an alert to your registered email address.
                  </p>
                </div>

                <div className="preferences-list">
                  <label className="preference-item">
                    <input
                      type="checkbox"
                      className="preference-checkbox"
                      checked={preferences.newSwapRequests}
                      onChange={() => handlePreferenceToggle('newSwapRequests')}
                    />
                    <div className="preference-label-wrap">
                      <span className="preference-label">New swap requests</span>
                      <span className="preference-subtext">
                        When another member requests one of your listed items.
                      </span>
                    </div>
                  </label>

                  <label className="preference-item">
                    <input
                      type="checkbox"
                      className="preference-checkbox"
                      checked={preferences.swapStatusChanges}
                      onChange={() => handlePreferenceToggle('swapStatusChanges')}
                    />
                    <div className="preference-label-wrap">
                      <span className="preference-label">Swap status updates</span>
                      <span className="preference-subtext">
                        When your proposal is accepted, rejected, or completed.
                      </span>
                    </div>
                  </label>

                  <label className="preference-item">
                    <input
                      type="checkbox"
                      className="preference-checkbox"
                      checked={preferences.pointsActivity}
                      onChange={() => handlePreferenceToggle('pointsActivity')}
                    />
                    <div className="preference-label-wrap">
                      <span className="preference-label">Points activity</span>
                      <span className="preference-subtext">
                        When points are credited to your balance or redeemed.
                      </span>
                    </div>
                  </label>

                  <label className="preference-item">
                    <input
                      type="checkbox"
                      className="preference-checkbox"
                      checked={preferences.adminDecisions}
                      onChange={() => handlePreferenceToggle('adminDecisions')}
                    />
                    <div className="preference-label-wrap">
                      <span className="preference-label">Admin & item approvals</span>
                      <span className="preference-subtext">
                        Moderation decisions and listing approval notifications.
                      </span>
                    </div>
                  </label>
                </div>

                {prefStatus && (
                  <div className="preferences-status font-label" role="status">
                    {prefStatus}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
};

export default NotificationsPage;
