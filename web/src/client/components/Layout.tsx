import type { ReactNode } from 'react';
import { NavLink, Outlet } from 'react-router';

import { useMe } from '../auth';

/** Decorative 24×24 line icon for the navigation; the link text stays the accessible name. */
function NavIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      className="nav-icon"
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {children}
    </svg>
  );
}

/**
 * One navigation for every screen size: a row in the top bar from 640 px up, a fixed bottom tab bar
 * below that (see styles.css). Keeping a single <nav> keeps one link per destination for assistive tech.
 */
export default function Layout() {
  const { me } = useMe();
  const pending = me?.pendingCount ?? 0;
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" end className="brand">
            Recepty
          </NavLink>
          <nav className="main-nav">
            <NavLink to="/" end>
              <NavIcon>
                <path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z" />
                <path d="M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3" />
                <path d="M9 7.5h6M9 11h4" />
              </NavIcon>
              <span className="nav-label">Recepty</span>
            </NavLink>
            <NavLink to="/kategorie">
              <NavIcon>
                <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
                <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
                <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
                <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
              </NavIcon>
              <span className="nav-label">Kategórie</span>
            </NavLink>
            <NavLink to="/ucet">
              <NavIcon>
                <circle cx="12" cy="8" r="4" />
                <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
              </NavIcon>
              <span className="nav-label">Účet</span>
            </NavLink>
            {me?.isAdmin && (
              <NavLink to="/pouzivatelia">
                <NavIcon>
                  <circle cx="9" cy="8.5" r="3.5" />
                  <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
                  <path d="M15.5 5.2a3.5 3.5 0 0 1 0 6.6" />
                  <path d="M17.5 14.2A6.5 6.5 0 0 1 21.5 20" />
                </NavIcon>
                <span className="nav-label">{pending > 0 ? `Používatelia (${pending})` : 'Používatelia'}</span>
              </NavLink>
            )}
          </nav>
        </div>
      </header>
      <main className="content">
        <Outlet />
      </main>
    </div>
  );
}
