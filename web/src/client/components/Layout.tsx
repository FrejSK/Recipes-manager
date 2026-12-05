import { NavLink, Outlet } from 'react-router';

import { useMe } from '../auth';

export default function Layout() {
  const { me } = useMe();
  const pending = me?.pendingCount ?? 0;
  return (
    <div className="container">
      <header className="topbar">
        <NavLink to="/" end className="brand">
          Recepty
        </NavLink>
        <nav>
          <NavLink to="/" end>
            Recepty
          </NavLink>
          <NavLink to="/kategorie">Kategórie</NavLink>
          <NavLink to="/ucet">Účet</NavLink>
          {me?.isAdmin && <NavLink to="/pouzivatelia">{pending > 0 ? `Používatelia (${pending})` : 'Používatelia'}</NavLink>}
        </nav>
      </header>
      <Outlet />
    </div>
  );
}
