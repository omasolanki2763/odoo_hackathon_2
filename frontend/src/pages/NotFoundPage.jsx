import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getToken } from '../utils/authStorage';
import '../styles/NotFoundPage.css';

// Shortcuts that open real catalogue filters, so every link leads somewhere.
const SHORTCUTS = [
  { label: 'Tops under 70 points', to: '/items?category=tops&maxPoints=70' },
  { label: 'Outerwear', to: '/items?category=outerwear' },
  { label: 'Like new or better', to: '/items?condition=new,like-new' },
  { label: 'List something you no longer wear', to: '/add-item' }
];

/**
 * Shown for any address the site does not know. Offers a catalogue search and
 * a few real starting points instead of a dead end.
 */
const NotFoundPage = () => {
  const [searchText, setSearchText] = useState('');
  const navigate = useNavigate();
  const isSignedIn = Boolean(getToken());

  /**
   * Opens the catalogue filtered by the typed words.
   * @param {React.FormEvent} event the form submit
   */
  const handleSearch = (event) => {
    event.preventDefault();
    const words = searchText.trim();
    navigate(words ? `/items?${new URLSearchParams({ search: words })}` : '/items');
  };

  return (
    <div className="not-found-page">
      <div className="shell-inner not-found-layout">
        <section className="not-found-main">
          <p className="not-found-code font-number" aria-hidden="true">404</p>
          <h1 className="not-found-title">We could not find that page</h1>
          <p className="not-found-text">The link may be old, or the listing may have been swapped already.</p>

          <form className="not-found-search" role="search" onSubmit={handleSearch}>
            <input
              type="search"
              className="not-found-input"
              aria-label="Search the catalogue"
              placeholder="Search for clothes or sizes"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
            />
            <button type="submit" className="not-found-button not-found-button-ink">Search</button>
          </form>

          <div className="not-found-actions">
            <Link to="/items" className="not-found-button not-found-button-clay">Browse clothes</Link>
            {isSignedIn && (
              <Link to="/dashboard" className="not-found-button not-found-button-outline">Go to dashboard</Link>
            )}
          </div>
        </section>

        <aside className="not-found-shortcuts" aria-labelledby="not-found-shortcuts-title">
          <p id="not-found-shortcuts-title" className="not-found-eyebrow">Start here instead</p>
          <ul>
            {SHORTCUTS.map((shortcut) => (
              <li key={shortcut.to}>
                <Link to={shortcut.to} className="not-found-shortcut">
                  {shortcut.label} <span aria-hidden="true">&gt;</span>
                </Link>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
};

export default NotFoundPage;
