import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import NotificationsPage from './NotificationsPage';

const mockNotifications = [
  {
    _id: 'notif_1',
    type: 'swap_request',
    title: 'New Swap Request',
    message: 'Elena proposed a swap for your Fisherman Knit.',
    isRead: false,
    data: { swapId: 'swap_123' },
    createdAt: new Date().toISOString()
  },
  {
    _id: 'notif_2',
    type: 'points_received',
    title: 'Points Awarded',
    message: 'You earned 50 points for listing an approved item.',
    isRead: false,
    data: { points: 50 },
    createdAt: new Date().toISOString()
  },
  {
    _id: 'notif_3',
    type: 'item_approved',
    title: 'Listing Approved',
    message: 'Your Heavyweight Tee is now live in the catalogue.',
    isRead: true,
    data: { itemId: 'item_456' },
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  }
];

const mockProfile = {
  success: true,
  data: {
    username: 'test_member',
    preferences: {
      notifications: {
        newSwapRequests: true,
        swapStatusChanges: true,
        pointsActivity: false,
        adminDecisions: true
      }
    }
  }
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <NotificationsPage />
    </MemoryRouter>
  );

describe('NotificationsPage', () => {
  beforeEach(() => {
    localStorage.setItem('token', 'valid-test-token');
    vi.stubGlobal('fetch', vi.fn((url, options) => {
      const urlStr = String(url);

      if (urlStr.includes('/api/notifications/read-all')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, message: 'All marked as read' })
        });
      }

      if (urlStr.includes('/api/notifications/') && options?.method === 'PUT') {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, data: { isRead: true } })
        });
      }

      if (urlStr.includes('/api/notifications')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, data: mockNotifications })
        });
      }

      if (urlStr.includes('/api/auth/profile')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve(mockProfile)
        });
      }

      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ success: true })
      });
    }));
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders notifications list with date grouping and unread indicators', async () => {
    renderPage();

    // Check loading indicator first or wait for content
    expect(await screen.findByText('New Swap Request')).toBeInTheDocument();
    expect(screen.getByText('Points Awarded')).toBeInTheDocument();
    expect(screen.getByText('Listing Approved')).toBeInTheDocument();

    // Group headers
    expect(screen.getByRole('heading', { level: 2, name: 'Today' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Yesterday' })).toBeInTheDocument();

    // Tab counts: 3 Total, 2 Unread
    expect(screen.getByRole('tab', { name: /all/i })).toHaveTextContent('3');
    expect(screen.getByRole('tab', { name: /unread/i })).toHaveTextContent('2');
  });

  it('filters notifications by tab (Unread, Swaps, Points, Admin)', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText('New Swap Request');

    // Filter to Unread
    const unreadTab = screen.getByRole('tab', { name: /unread/i });
    await user.click(unreadTab);

    expect(screen.getByText('New Swap Request')).toBeInTheDocument();
    expect(screen.getByText('Points Awarded')).toBeInTheDocument();
    expect(screen.queryByText('Listing Approved')).not.toBeInTheDocument();

    // Filter to Swaps
    const swapsTab = screen.getByRole('tab', { name: /swaps/i });
    await user.click(swapsTab);

    expect(screen.getByText('New Swap Request')).toBeInTheDocument();
    expect(screen.queryByText('Points Awarded')).not.toBeInTheDocument();

    // Filter to Points
    const pointsTab = screen.getByRole('tab', { name: /points/i });
    await user.click(pointsTab);

    expect(screen.getByText('Points Awarded')).toBeInTheDocument();
    expect(screen.queryByText('New Swap Request')).not.toBeInTheDocument();
  });

  it('marks all notifications as read when clicking mark all as read button', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText('New Swap Request');
    const markAllBtn = screen.getByRole('button', { name: /mark all notifications as read/i });
    expect(markAllBtn).not.toBeDisabled();

    await user.click(markAllBtn);

    await waitFor(() => {
      // Unread count tab becomes 0
      expect(screen.getByRole('tab', { name: /unread/i })).toHaveTextContent('0');
      // Mark all button becomes disabled
      expect(markAllBtn).toBeDisabled();
    });
  });

  it('marks single notification as read on item button click', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText('New Swap Request');
    const readBtns = screen.getAllByTitle('Mark as read');
    expect(readBtns.length).toBe(2);

    await user.click(readBtns[0]);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /unread/i })).toHaveTextContent('1');
    });
  });

  it('renders and updates email preferences checkboxes', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText('ALSO EMAIL ME ABOUT');

    const pointsCheckbox = screen.getByLabelText(/points activity/i);
    expect(pointsCheckbox).not.toBeChecked();

    await user.click(pointsCheckbox);
    expect(pointsCheckbox).toBeChecked();

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/preferences saved/i);
    });
  });

  it('renders empty state when no notifications exist', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/notifications')) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ success: true, data: [] })
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockProfile)
      });
    }));

    renderPage();

    expect(await screen.findByText('No notifications')).toBeInTheDocument();
    expect(screen.getByText(/Your inbox is clear/i)).toBeInTheDocument();
  });

  it('renders error alert with retry button on network failure', async () => {
    vi.stubGlobal('fetch', vi.fn((url) => {
      const urlStr = String(url);
      if (urlStr.includes('/api/notifications')) {
        return Promise.resolve({
          ok: false,
          status: 500
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve(mockProfile)
      });
    }));

    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Unable to load notifications/i);
    expect(within(alert).getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });
});
