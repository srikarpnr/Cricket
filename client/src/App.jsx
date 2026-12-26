import { Link, Navigate, Route, Routes, useLocation } from 'react-router';
import { useAuth } from './auth.jsx';
import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import MatchCentre from './pages/MatchCentre.jsx';

function Header() {
  const { user, logout } = useAuth();
  const location = useLocation();
  return (
    <header className="topbar">
      <Link to="/" className="brand" aria-label="Krikbuzz Live, all matches">
        <span className="brand-ball" aria-hidden="true" />
        Krikbuzz<span className="brand-live">Live</span>
      </Link>
      <nav className="account" aria-label="Account">
        {user ? (
          <>
            <span className="account-name">{user.name}{user.role === 'admin' ? ' (admin)' : ''}</span>
            <button type="button" className="link-button" onClick={logout}>Sign out</button>
          </>
        ) : (
          <Link to="/login" state={{ from: location.pathname }} className="link-button">Sign in</Link>
        )}
      </nav>
    </header>
  );
}

export default function App() {
  return (
    <>
      <a href="#main" className="skip-link">Skip to content</a>
      <Header />
      <main id="main">
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/match/:id" element={<MatchCentre />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </>
  );
}
