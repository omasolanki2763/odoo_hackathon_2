import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getToken } from '../utils/authStorage';
import '../styles/NotificationsPage.css';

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
  if (diffMinutes < 60) return `${diffMinutes} min ago`;
  if (diffHours < 24) return `${diffHours} h ago`;
  if (diffDays === 1) return 'Yesterday';
  if (diffDays < 7) return `${diffDays} d ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

const getNotificationAvatar = (notification) => {
  const { type, message = '', title = '', data = {} } = notification;

  if (data?.actorUsername) {
    return data.actorUsername.slice(0, 2).toUpperCase();
  }

  // Check for common words or extract username prefix
  const match = message.match(/^([a-zA-Z0-9_-]+)\s+/);
  if (match) {
    const word = match[1].toLowerCase();
    if (!['an', 'your', 'reminder:', 'reminder', 'you', '50', '25', '75', 'new'].includes(word)) {
      const parts = match[1].split('_');
      if (parts.length >= 2) {
        return (parts[0][0] + parts[1][0]).toUpperCase();
      }
      return match[1].slice(0, 2).toUpperCase();
    }
  }

  if (type === 'points_added' || type === 'points_bonus' || type === 'points_received') {
    return '+';
  }
  if (type === 'points_spent' || type === 'points_deducted' || type === 'points_penalty') {
    return '−';
  }
  if (type?.startsWith('item_') || type === 'admin_action') {
    return 'A';
  }
  if (type?.includes('reminder') || title.toLowerCase().includes('reminder')) {
    return '!';
  }
  if (type?.startsWith('swap_')) {
    return 'SW';
  }
  return '•';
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

const getNotificationLinkText = (notification) => {
  const { type, message = '' } = notification;
  if (type?.startsWith('swap_')) return 'View swap >';
  if (type?.startsWith('item_')) return 'View listing >';
  if (type?.startsWith('points_')) return 'Points history >';
  if (message.toLowerCase().includes('rate now') || message.toLowerCase().includes('reminder')) return 'Rate now >';
  if (message.toLowerCase().includes('rated')) return 'View rating >';
  return 'View details >';
};

const PAGE_SIZE = 50;

const NotificationsPage = () => {
  const [notifications, setNotifications] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [serverUnreadCount, setServerUnreadCount] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(null);
  const [activeFilter, setActiveFilter] = useState('all');
  const [markingAll, setMarkingAll] = useState(false);

  const navigate = useNavigate();

  const fetchNotifications = useCallback(async (page = 1, { append = false } = {}) => {
    const token = getToken();
    if (!token) return;

    try {
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setError(null);

      const listPromise = fetch(`/api/notifications?page=${page}&limit=${PAGE_SIZE}`, {
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      const countPromise = !append
        ? fetch('/api/notifications/unread/count', {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }).catch(() => null)
        : Promise.resolve(null);

      const [res, countRes] = await Promise.all([listPromise, countPromise]);

      if (!res.ok) {
        throw new Error('Unable to load notifications. Please try again.');
      }

      const json = await res.json();
      const rawList = json.data?.notifications || json.data || [];
      const incoming = Array.isArray(rawList) ? rawList : [];

      setPagination(json.pagination || null);

      if (append) {
        setNotifications((prev) => {
          const seen = new Set(prev.map((n) => n._id));
          const next = incoming.filter((n) => !seen.has(n._id));
          return [...prev, ...next];
        });
      } else {
        setNotifications(incoming);
      }

      if (countRes && countRes.ok) {
        const countJson = await countRes.json();
        if (typeof countJson?.data?.unreadCount === 'number') {
          setServerUnreadCount(countJson.data.unreadCount);
        }
      }
    } catch (err) {
      setError(err.message || 'Unable to load notifications.');
    } finally {
      if (append) {
        setLoadingMore(false);
      } else {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    fetchNotifications(1);
  }, [fetchNotifications]);

  const handleLoadMore = () => {
    if (loadingMore || !pagination?.hasNextPage) return;
    const nextPage = pagination.nextPage || (pagination.currentPage || 1) + 1;
    fetchNotifications(nextPage, { append: true });
  };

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

      if (!res.ok) {
        throw new Error('Failed to mark all as read');
      }

      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setServerUnreadCount((prev) => (prev === null ? null : 0));
      window.dispatchEvent(new Event('notifications-updated'));
    } catch (err) {
      setError(err.message || 'Failed to mark notifications as read');
    } finally {
      setMarkingAll(false);
    }
  };

  const handleMarkOneRead = async (notificationId, e) => {
    e.stopPropagation();
    const token = getToken();
    if (!token) return;

    const targetItem = notifications.find((n) => n._id === notificationId);
    if (targetItem?.isRead) return;

    try {
      const res = await fetch(`/api/notifications/${notificationId}/read`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`
        }
      });

      if (!res.ok) {
        throw new Error('Failed to update notification');
      }

      setNotifications((prev) =>
        prev.map((n) => (n._id === notificationId ? { ...n, isRead: true } : n))
      );
      setServerUnreadCount((prev) => (prev === null ? null : Math.max(0, prev - 1)));
      window.dispatchEvent(new Event('notifications-updated'));
    } catch (err) {
      setError(err.message || 'Failed to mark notification as read');
    }
  };

  const handleNotificationClick = (notification) => {
    if (!notification.isRead) {
      handleMarkOneRead(notification._id, { stopPropagation: () => {} });
    }

    const target = getNotificationTarget(notification);
    if (target) {
      navigate(target);
    }
  };

  const serverTotal = pagination?.totalItems ?? pagination?.total ?? null;

  const counts = useMemo(() => {
    const total = typeof serverTotal === 'number' ? serverTotal : notifications.length;
    const unread =
      typeof serverUnreadCount === 'number'
        ? serverUnreadCount
        : notifications.filter((n) => !n.isRead).length;
    const swaps = notifications.filter((n) => n.type?.startsWith('swap_')).length;
    const points = notifications.filter((n) => n.type?.startsWith('points_')).length;
    const admin = notifications.filter(
      (n) => n.type?.startsWith('item_') || n.type === 'admin_action'
    ).length;

    return { all: total, unread, swaps, points, admin };
  }, [notifications, serverTotal, serverUnreadCount]);

  const filteredNotifications = useMemo(() => {
    return notifications.filter((n) => {
      if (activeFilter === 'unread') return !n.isRead;
      if (activeFilter === 'swaps') return n.type?.startsWith('swap_');
      if (activeFilter === 'points') return n.type?.startsWith('points_');
      if (activeFilter === 'admin') return n.type?.startsWith('item_') || n.type === 'admin_action';
      return true;
    });
  }, [notifications, activeFilter]);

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
          {/* Breadcrumb */}
          <nav className="notifications-breadcrumb font-label" aria-label="Breadcrumb">
            <span className="breadcrumb-link">Home</span>
            <span className="breadcrumb-sep">/</span>
            <span className="breadcrumb-current">Notifications</span>
          </nav>

          {/* Header */}
          <header className="notifications-header">
            <h1 className="notifications-title font-display">Notifications</h1>
            <p className="notifications-subtitle">
              Swap requests, points and admin decisions in one list.
            </p>
          </header>

          {/* Error Alert */}
          {error && (
            <div className="notifications-alert" role="alert">
              <span>{error}</span>
              <button
                type="button"
                className="notifications-alert-btn"
                onClick={() => fetchNotifications(1)}
              >
                Retry
              </button>
            </div>
          )}

          {/* Toolbar: Boxed Filter Tabs on Left, Underlined Clay Link on Right */}
          <div className="notifications-toolbar">
            <div className="notifications-tabs" role="tablist" aria-label="Notification filters">
              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'all'}
                className={`notifications-tab${activeFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => setActiveFilter('all')}
              >
                All ({counts.all})
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'unread'}
                className={`notifications-tab${activeFilter === 'unread' ? ' is-active' : ''}`}
                onClick={() => setActiveFilter('unread')}
              >
                Unread ({counts.unread})
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'swaps'}
                className={`notifications-tab${activeFilter === 'swaps' ? ' is-active' : ''}`}
                onClick={() => setActiveFilter('swaps')}
              >
                Swaps
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'points'}
                className={`notifications-tab${activeFilter === 'points' ? ' is-active' : ''}`}
                onClick={() => setActiveFilter('points')}
              >
                Points
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeFilter === 'admin'}
                className={`notifications-tab${activeFilter === 'admin' ? ' is-active' : ''}`}
                onClick={() => setActiveFilter('admin')}
              >
                Admin
              </button>
            </div>

            <button
              type="button"
              className="notifications-mark-all-link"
              onClick={handleMarkAllRead}
              disabled={markingAll || counts.unread === 0}
              aria-label="Mark all notifications as read"
            >
              {markingAll ? 'Marking...' : 'Mark all as read'}
            </button>
          </div>

          {/* Notification List Container */}
          <main className="notifications-main" aria-label="Notifications inbox">
            {loading ? (
              <div className="notifications-loading" role="status" aria-label="Loading notifications">
                <div className="notifications-spinner" />
                <span>Loading circulation updates...</span>
              </div>
            ) : filteredNotifications.length === 0 ? (
              <div className="notifications-empty" role="status">
                <div className="notifications-empty-icon" aria-hidden="true">
                  <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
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
              <div className="notifications-card">
                {groupedNotifications.map(([groupTitle, items]) => (
                  <section key={groupTitle} className="notifications-group" aria-label={`Notifications from ${groupTitle}`}>
                    <div className="notifications-list" role="list">
                      {items.map((item) => {
                        const target = getNotificationTarget(item);
                        const linkText = getNotificationLinkText(item);
                        const avatar = getNotificationAvatar(item);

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
                            aria-label={`${item.title || item.message}. ${!item.isRead ? 'Unread.' : ''}`}
                          >
                            <div className="notification-unread-gutter">
                              {!item.isRead && (
                                <span className="notification-unread-dot" aria-hidden="true" />
                              )}
                            </div>

                            <div className="notification-avatar font-label" aria-hidden="true">
                              {avatar}
                            </div>

                            <div className="notification-body">
                              <p className="notification-message">
                                {item.message || item.title}
                              </p>

                              {target && (
                                <span className="notification-action-link" aria-hidden="true">
                                  {linkText}
                                </span>
                              )}
                            </div>

                            <div className="notification-meta">
                              <time className="notification-time font-label" dateTime={item.createdAt}>
                                {formatTimeAgo(item.createdAt)}
                              </time>

                              {!item.isRead && (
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
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}

            {!loading && pagination?.hasNextPage && (
              <div className="notifications-load-more-wrap">
                <span className="notifications-load-more-status font-label">
                  Showing {notifications.length} of {counts.all} notifications
                </span>
                <button
                  type="button"
                  className="notifications-load-more-btn"
                  onClick={handleLoadMore}
                  disabled={loadingMore}
                >
                  {loadingMore ? 'Loading more...' : 'Load more'}
                </button>
              </div>
            )}

            {/* Quiet honest footer note */}
            <p className="notifications-quiet-note font-label">
              Notifications appear here and on the bell. We do not send email.
            </p>
          </main>
        </div>
      </div>
    </div>
  );
};

export default NotificationsPage;
