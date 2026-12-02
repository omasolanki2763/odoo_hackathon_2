import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import AdminPanel from './AdminPanel';
import api from '../api';

vi.mock('../api');

const mockDashboardStats = {
  data: {
    totalUsers: 128,
    totalItems: 85,
    totalSwaps: 40,
    pendingItems: 1,
    activeUsers: 110,
    completedSwaps: 23
  }
};

const mockPendingItems = {
  data: {
    items: [
      {
        _id: 'item_101',
        title: 'Fisherman Wool Knit',
        category: 'outerwear',
        condition: 'good',
        pointsValue: 60,
        images: [{ url: '/demo-photos/wool-knit-sweater.jpg', isPrimary: true }],
        createdAt: '2026-11-13T10:00:00.000Z',
        updatedAt: '2026-11-13T10:00:00.000Z',
        userId: {
          _id: 'user_201',
          username: 'mia_rewears',
          rating: 5.0,
          totalRatings: 1
        }
      }
    ],
    pagination: { totalPages: 1 }
  }
};

const mockUsers = {
  data: {
    users: [
      {
        _id: 'user_admin_1',
        username: 'owen_admin',
        status: 'active',
        isAdmin: true,
        rating: null,
        totalRatings: 0
      },
      {
        _id: 'user_201',
        username: 'mia_rewears',
        status: 'active',
        isAdmin: false,
        rating: 5.0,
        totalRatings: 1
      },
      {
        _id: 'user_202',
        username: 'kavita_r',
        status: 'suspended',
        isAdmin: false,
        rating: 3.1,
        totalRatings: 2
      }
    ],
    pagination: { totalPages: 1 }
  }
};

const mockMismatchReports = {
  data: [
    {
      _id: 'rep_301',
      status: 'open',
      reason: 'Not as described: stain on front',
      notes: 'Photos did not show sleeve tear',
      createdAt: '2026-11-14T09:00:00.000Z',
      swapId: 'swap_401',
      itemId: { title: 'Vintage Chore Jacket' },
      reporterId: { username: 'elena_b' }
    }
  ]
};

const mockActions = {
  data: [
    {
      _id: 'act_501',
      action: 'approve',
      reason: 'Item approved by admin',
      createdAt: '2026-11-14T10:42:00.000Z',
      adminId: { username: 'owen_admin' }
    }
  ]
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <AdminPanel />
    </MemoryRouter>
  );

describe('AdminPanel', () => {
  beforeEach(() => {
    localStorage.setItem('token', 'valid-admin-token');
    localStorage.setItem('userData', JSON.stringify({ username: 'owen_admin', isAdmin: true }));

    api.get.mockImplementation((url) => {
      const urlStr = String(url);
      if (urlStr.includes('/auth/profile')) {
        return Promise.resolve({ data: { success: true, data: { username: 'owen_admin', isAdmin: true } } });
      }
      if (urlStr.includes('/admin/dashboard')) {
        return Promise.resolve({ data: { success: true, data: mockDashboardStats.data } });
      }
      if (urlStr.includes('/admin/items/pending')) {
        return Promise.resolve({ data: { success: true, data: mockPendingItems.data } });
      }
      if (urlStr.includes('/admin/users')) {
        return Promise.resolve({ data: { success: true, data: mockUsers.data } });
      }
      if (urlStr.includes('/admin/mismatch-reports')) {
        return Promise.resolve({ data: { success: true, data: mockMismatchReports.data } });
      }
      if (urlStr.includes('/admin/actions')) {
        return Promise.resolve({ data: { success: true, data: mockActions.data } });
      }
      return Promise.resolve({ data: { success: true, data: {} } });
    });

    api.put.mockResolvedValue({ data: { success: true, message: 'Action succeeded' } });
    api.post.mockResolvedValue({ data: { success: true, message: 'Points adjusted' } });
  });

  afterEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('renders moderation queue and triggers approve call on click', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Fisherman Wool Knit')).toBeInTheDocument();
    expect(screen.getAllByText('@mia_rewears').length).toBeGreaterThan(0);

    const approveBtn = screen.getByRole('button', { name: /approve fisherman wool knit/i });
    await user.click(approveBtn);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/admin/items/item_101/approve', {
        reviewedAt: '2026-11-13T10:00:00.000Z'
      });
    });
  });

  it('shows the 409 conflict message when a listing changed before approval', async () => {
    const user = userEvent.setup();
    api.put.mockRejectedValueOnce({
      response: {
        status: 409,
        data: {
          message: 'This listing changed since you opened it. Reload and review it again.'
        }
      }
    });

    renderPage();

    expect(await screen.findByText('Fisherman Wool Knit')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /approve fisherman wool knit/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'This listing changed since you opened it. Reload and review it again.'
    );
  });

  it('reject requires a reason and calls reject endpoint with input', async () => {
    const user = userEvent.setup();
    renderPage();

    expect(await screen.findByText('Fisherman Wool Knit')).toBeInTheDocument();

    const rejectBtn = screen.getByRole('button', { name: /reject fisherman wool knit/i });
    await user.click(rejectBtn);

    // Prompt for reason is now visible
    const confirmRejectBtn = screen.getByRole('button', { name: /confirm rejection/i });
    expect(confirmRejectBtn).toBeInTheDocument();

    // Clicking confirm without a reason shows validation message
    await user.click(confirmRejectBtn);
    expect(screen.getByText(/A rejection reason is required/i)).toBeInTheDocument();
    expect(api.put).not.toHaveBeenCalledWith(expect.stringContaining('/reject'), expect.anything());

    // Enter a reason and confirm
    const reasonInput = screen.getByLabelText(/rejection reason/i);
    await user.type(reasonInput, 'Photos blurry');
    await user.click(confirmRejectBtn);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/admin/items/item_101/reject', {
        reason: 'Photos blurry'
      });
    });
  });

  it('resolves mismatch report sending the right action (refund or dismiss)', async () => {
    const user = userEvent.setup();
    renderPage();

    // Switch to mismatch reports tab
    const mismatchTab = await screen.findByRole('tab', { name: /mismatch reports/i });
    await user.click(mismatchTab);

    expect(await screen.findByText(/Not as described: stain on front/i)).toBeInTheDocument();

    // Click Refund
    const refundBtn = screen.getByRole('button', { name: 'Refund' });
    await user.click(refundBtn);

    // Confirm button appears
    const confirmBtn = screen.getByRole('button', { name: /confirm refund/i });
    expect(confirmBtn).toBeInTheDocument();

    await user.click(confirmBtn);

    await waitFor(() => {
      expect(api.put).toHaveBeenCalledWith('/admin/mismatch-reports/rep_301/resolve', {
        action: 'refund',
        adminNotes: ''
      });
    });
  });

  it('renders error alert with retry button when initial fetch fails', async () => {
    api.get.mockImplementation((url) => {
      if (String(url).includes('/auth/profile')) {
        return Promise.resolve({ data: { success: true, data: { username: 'owen_admin', isAdmin: true } } });
      }
      return Promise.reject(new Error('Network error loading admin stats'));
    });

    renderPage();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Network error loading admin stats/i);
    expect(within(alert).getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('renders access restricted message when user is not an admin', async () => {
    localStorage.setItem('userData', JSON.stringify({ username: 'regular_member', isAdmin: false }));
    api.get.mockImplementation((url) => {
      if (String(url).includes('/auth/profile')) {
        return Promise.resolve({ data: { success: true, data: { username: 'regular_member', isAdmin: false } } });
      }
      return Promise.reject(new Error('Should not call admin routes'));
    });

    renderPage();

    expect(await screen.findByText('Access Restricted')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /return to member dashboard/i })).toBeInTheDocument();
  });

  it('renders item image from images[0].url, real ratings, outlined red Ban button, and hides actions on admin rows', async () => {
    renderPage();

    expect(await screen.findByText('Fisherman Wool Knit')).toBeInTheDocument();

    // Item thumbnail uses relative URL from images[0].url
    const thumbImg = document.querySelector('img.admin-item-thumb');
    expect(thumbImg).not.toBeNull();
    expect(thumbImg).toHaveAttribute('src', '/demo-photos/wool-knit-sweater.jpg');

    // Real 5.0 rating is shown in both queue and members
    expect(screen.getAllByText('5.0').length).toBeGreaterThanOrEqual(2);

    // Non-admin member has Suspend and outlined red Ban buttons
    expect(screen.getByRole('button', { name: /suspend member mia_rewears/i })).toBeInTheDocument();
    const banBtn = screen.getByRole('button', { name: /ban member mia_rewears/i });
    expect(banBtn).toHaveClass('admin-btn-danger-outline');

    // Admin row has no suspend or ban buttons
    expect(screen.queryByRole('button', { name: /suspend member owen_admin/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ban member owen_admin/i })).not.toBeInTheDocument();
  });
});
