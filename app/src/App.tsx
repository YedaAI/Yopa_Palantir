// Shell layout. Header + nav + Outlet for the active route.

import { Link, NavLink, Outlet } from 'react-router-dom';

export function App(): JSX.Element {
  return (
    <div className="app">
      <header className="app-header">
        <Link to="/" className="brand">
          <img src="/yopa-logo.svg" alt="" className="brand-logo" width="32" height="32" />
          <span className="brand-text">
            Yopa
            <span className="brand-sub">Order Exception Commander</span>
          </span>
        </Link>
        <nav className="app-nav">
          <NavLink to="/" end className={({ isActive }) => (isActive ? 'active' : '')}>
            Overview
          </NavLink>
          <NavLink to="/inbox" className={({ isActive }) => (isActive ? 'active' : '')}>
            Inbox
          </NavLink>
          <NavLink to="/audit" className={({ isActive }) => (isActive ? 'active' : '')}>
            Audit trail
          </NavLink>
        </nav>
      </header>
      <main className="app-main">
        <Outlet />
      </main>
      <footer className="app-footer">
        Local fixture · no Foundry tenant connected · see <code>docs/build-on-foundry.md</code>
      </footer>
    </div>
  );
}
