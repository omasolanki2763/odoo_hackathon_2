import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import NotFoundPage from './NotFoundPage';

/** Shows the current address so a test can see where a search went. */
const CurrentAddress = () => {
  const location = useLocation();
  return <p data-testid="address">{location.pathname + location.search}</p>;
};

const renderAt = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/items" element={<CurrentAddress />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </MemoryRouter>
  );

describe('NotFoundPage', () => {
  beforeEach(() => localStorage.clear());

  it('says the page was not found and offers a way back', () => {
    renderAt('/no-such-page');

    expect(screen.getByRole('heading', { level: 1, name: 'We could not find that page' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse clothes' })).toHaveAttribute('href', '/items');
  });

  it('sends a search to the catalogue with the words typed', async () => {
    const user = userEvent.setup();
    renderAt('/no-such-page');

    await user.type(screen.getByRole('searchbox', { name: 'Search the catalogue' }), 'wool knit');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(screen.getByTestId('address')).toHaveTextContent('/items?search=wool+knit');
  });

  it('offers the dashboard only to a signed-in member', () => {
    renderAt('/no-such-page');
    expect(screen.queryByRole('link', { name: 'Go to dashboard' })).not.toBeInTheDocument();
  });

  it('shows the dashboard link when a session exists', () => {
    localStorage.setItem('token', 'test-token');
    renderAt('/no-such-page');
    expect(screen.getByRole('link', { name: 'Go to dashboard' })).toHaveAttribute('href', '/dashboard');
  });
});
