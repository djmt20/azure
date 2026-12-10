import { useState, type FormEvent } from 'react';
import { Button, Input, Text } from '@fluentui/react-components';
import { ArrowLeftRegular, ArrowRightRegular } from '@fluentui/react-icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { api } from '../api/index';
import type { CreateAccountInput } from '../api/types';

interface AuthPagesProps {
  onAuthenticated: () => void;
}

export function AuthPages({ onAuthenticated }: AuthPagesProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const createAccount = location.pathname === '/create-account';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      setEmail(normalizedEmail);
      if (createAccount) {
        const account: CreateAccountInput = { name, email: normalizedEmail, password };
        await api.createAccount(account);
      } else {
        await api.login({ email: normalizedEmail, password });
      }
      onAuthenticated();
      navigate('/');
    } catch (reason) {
      if (!createAccount && reason instanceof ApiError && reason.status === 401) {
        setError('We couldn’t sign you in. Check the email and password, or create an account if you haven’t registered yet.');
      } else {
        setError(reason instanceof Error ? reason.message : 'We couldn’t complete that request.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-page">
      <Link className="auth-brand" to="/"><span className="brand-mark">HH</span> Hearth <span className="brand-amp">&amp;</span> Hand</Link>
      <section className="auth-panel">
        <div className="auth-image"><span className="eyebrow">A little more personal</span><p>Good things begin with the people who make them.</p></div>
        <div className="auth-form-wrap">
          <Link className="back-link" to="/"><ArrowLeftRegular /> Back to the marketplace</Link>
          <span className="eyebrow">{createAccount ? 'Join our community' : 'Welcome back'}</span>
          <h1>{createAccount ? 'Create your account' : 'Come on in.'}</h1>
          <p className="auth-intro">{createAccount ? 'Save your favorites and follow the makers you love.' : 'Your favorite makers are just a sign-in away.'}</p>
          <form onSubmit={(event) => void submit(event)} className="auth-form">
            {createAccount && <label>Name<Input required autoComplete="name" value={name} onChange={(_, data) => setName(data.value)} placeholder="Your name" /></label>}
            <label>Email address<Input required type="email" autoComplete="email" value={email} onChange={(_, data) => setEmail(data.value)} placeholder="you@example.com" /></label>
            <label>Password<Input required type="password" autoComplete={createAccount ? 'new-password' : 'current-password'} minLength={createAccount ? 12 : 1} value={password} onChange={(_, data) => setPassword(data.value)} placeholder={createAccount ? 'At least 12 characters' : 'Your password'} /></label>
            {error && <div className="form-error" role="alert">{error}</div>}
            <Button type="submit" appearance="primary" disabled={busy} icon={<ArrowRightRegular />} iconPosition="after">{busy ? 'One moment…' : createAccount ? 'Create account' : 'Sign in'}</Button>
          </form>
          <p className="auth-switch">{createAccount ? 'Already have an account?' : 'New around here?'} <Link to={createAccount ? '/login' : '/create-account'}>{createAccount ? 'Sign in' : 'Create an account'}</Link></p>
        </div>
      </section>
      <Text className="auth-footnote">Made thoughtfully, for the things you keep.</Text>
    </main>
  );
}
