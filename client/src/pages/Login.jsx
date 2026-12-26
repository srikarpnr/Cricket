import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { useAuth } from '../auth.jsx';

export default function Login() {
  const { login, signup } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState(location.state?.mode === 'signup' ? 'signup' : 'signin');
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const set = (field) => (e) => setForm({ ...form, [field]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === 'signin') await login(form.email, form.password);
      else await signup(form.name, form.email, form.password);
      const from = location.state?.from;
      navigate(from && from !== '/login' ? from : '/match/demo', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const signingUp = mode === 'signup';
  return (
    <section className="page page-narrow">
      <h1 className="page-title">{signingUp ? 'Create your account' : 'Sign in'}</h1>
      <p className="muted">Sign in to predict overs, climb the leaderboard and chat with other fans.</p>
      <form className="form" onSubmit={submit} noValidate>
        {signingUp && (
          <label className="field">
            <span>Name shown in chat</span>
            <input value={form.name} onChange={set('name')} autoComplete="nickname" maxLength={60} required />
          </label>
        )}
        <label className="field">
          <span>Email</span>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" required />
        </label>
        <label className="field">
          <span>Password</span>
          <input
            type="password"
            value={form.password}
            onChange={set('password')}
            autoComplete={signingUp ? 'new-password' : 'current-password'}
            minLength={8}
            required
            aria-describedby={signingUp ? 'password-hint' : undefined}
          />
          {signingUp && <small id="password-hint" className="muted">At least 8 characters.</small>}
        </label>
        {error && <p role="alert" className="notice notice-error">{error}</p>}
        <button type="submit" className="button button-primary" disabled={busy}>
          {busy ? 'Please wait…' : signingUp ? 'Create account' : 'Sign in'}
        </button>
      </form>
      <p className="switch-mode">
        {signingUp ? 'Already have an account?' : 'New here?'}{' '}
        <button type="button" className="link-button" onClick={() => { setMode(signingUp ? 'signin' : 'signup'); setError(null); }}>
          {signingUp ? 'Sign in' : 'Create an account'}
        </button>
      </p>
    </section>
  );
}
