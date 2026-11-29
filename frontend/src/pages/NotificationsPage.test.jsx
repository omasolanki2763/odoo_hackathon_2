import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import NotificationsPage from './NotificationsPage';

const mockNotifications = [
  {
    _id: 'notif_1',
    type: 'swap_request',
    title: 'Swap proposed',
    message: 'mia_rewears wants to swap your Wool Ribbed Knit for Straight Selvedge Denim.',
    isRead: false,
    data: { swapId: 'swap_123' },
    createdAt: new Date().toISOString()
  },
  {
    _id: 'notif_2',
    type: 'swap_accepted',
    title: 'Swap accepted',
    message: 'tomas_finds accepted your swap. Hand over the Oxford shirt next.',
    isRead: false,
    data: { swapId: 'swap_124' },
    createdAt: new Date().toISOString()
  },
  {
    _id: 'notif_3',
    type: 'item_approved',
    title: 'Listing approved',
    message: 'An admin approved your listing Fisherman Wool Knit.',
    isRead: true,
    data: { itemId: 'item_456' },
    createdAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()
  }
];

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

  it('renders notifications list with breadcrumb, header, and honest email notice', async () => {
    renderPage();

    expect(await screen.findByText(/mia_rewears wants to swap/i)).toBeInTheDocument();
    expect(screen.getByText(/tomas_finds accepted your swap/i)).toBeInTheDocument();
    expect(screen.getByText(/An admin approved your listing/i)).toBeInTheDocument();

    // Breadcrumb and title
    expect(screen.getByText('Notifications', { selector: 'h1' })).toBeInTheDocument();
    expect(screen.getByText(/Swap requests, points and admin decisions in one list\./i)).toBeInTheDocument();

    // Tab counts: 3 Total, 2 Unread
    expect(screen.getByRole('tab', { name: /all/i })).toHaveTextContent('All (3)');
    expect(screen.getByRole('tab', { name: /unread/i })).toHaveTextContent('Unread (2)');

    // Honest notice
    expect(screen.getByText(/Notifications appear here and on the bell\. We do not send email\./i)).toBeInTheDocument();
  });

  it('filters notifications by tab (Unread, Swaps, Admin)', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(/mia_rewears wants to swap/i);

    // Filter to Unread
    const unreadTab = screen.getByRole('tab', { name: /unread/i });
    await user.click(unreadTab);

    expect(screen.getByText(/mia_rewears wants to swap/i)).toBeInTheDocument();
    expect(screen.getByText(/tomas_finds accepted your swap/i)).toBeInTheDocument();
    expect(screen.queryByText(/An admin approved your listing/i)).not.toBeInTheDocument();

    // Filter to Admin
    const adminTab = screen.getByRole('tab', { name: /admin/i });
    await user.click(adminTab);

    expect(screen.getByText(/An admin approved your listing/i)).toBeInTheDocument();
    expect(screen.queryByText(/mia_rewears wants to swap/i)).not.toBeInTheDocument();
  });

  it('marks all notifications as read when clicking mark all as read link', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(/mia_rewears wants to swap/i);
    const markAllBtn = screen.getByRole('button', { name: /mark all notifications as read/i });
    expect(markAllBtn).not.toBeDisabled();

    await user.click(markAllBtn);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /unread/i })).toHaveTextContent('Unread (0)');
      expect(markAllBtn).toBeDisabled();
    });
  });

  it('marks single notification as read on item button click', async () => {
    const user = userEvent.setup();
    renderPage();

    await screen.findByText(/mia_rewears wants to swap/i);
    const readBtns = screen.getAllByTitle('Mark as read');
    expect(readBtns.length).toBe(2);

    await user.click(readBtns[0]);

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: /unread/i })).toHaveTextContent('Unread (1)');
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
        json: () => Promise.resolve({ success: true })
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
        json: () => Promise.resolve({ success: true })
      });
    }));

    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Unable to load notifications/i);
    expect(within(alert).getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });
});
