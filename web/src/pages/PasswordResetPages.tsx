import { useState, type FormEvent } from 'react';
import { Button, Input } from '@fluentui/react-components';
import { ArrowLeftRegular, ArrowRightRegular } from '@fluentui/react-icons';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '../api/client';
import { api } from '../api/index';
import { useI18n } from '../i18n';
import { AuthFrame } from './AuthPages';

const backToSignIn = (label: string) => <Link className="back-link" to="/login"><ArrowLeftRegular /> {label}</Link>;

/** Asks for an emailed link. It says the same whether or not the email has an account. */
export function ForgotPasswordPage() {
  const { language, t, errorText } = useI18n();
  // The sign-in page passes along the email already typed there.
  const typed = (useLocation().state as { email?: string } | null)?.email ?? '';
  const [email, setEmail] = useState(typed);
  const [sentTo, setSentTo] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const normalizedEmail = email.trim().toLowerCase();
      await api.requestPasswordReset(normalizedEmail, language);
      setSentTo(normalizedEmail);
    } catch (reason) {
      setError(errorText(reason, t.auth.failed));
    } finally {
      setBusy(false);
    }
  };

  if (sentTo) {
    return (
      <AuthFrame>
        {backToSignIn(t.auth.backToSignIn)}
        <span className="eyebrow">{t.auth.forgotEyebrow}</span>
        <h1>{t.auth.sentTitle}</h1>
        <p className="auth-intro" role="status">{t.auth.sentText(sentTo)}</p>
        <p className="auth-switch">{t.auth.noEmail} <button type="button" className="auth-text-button" onClick={() => setSentTo('')}>{t.auth.tryAgain}</button></p>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame>
      {backToSignIn(t.auth.backToSignIn)}
      <span className="eyebrow">{t.auth.forgotEyebrow}</span>
      <h1>{t.auth.forgotTitle}</h1>
      <p className="auth-intro">{t.auth.forgotText}</p>
      <form onSubmit={(event) => void submit(event)} className="auth-form">
        <label>{t.auth.email}<Input required type="email" autoComplete="email" value={email} onChange={(_, data) => setEmail(data.value)} placeholder={t.auth.emailPlaceholder} /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <Button type="submit" appearance="primary" disabled={busy} icon={<ArrowRightRegular />} iconPosition="after">{busy ? t.auth.busy : t.auth.sendLink}</Button>
      </form>
    </AuthFrame>
  );
}

/** Opened from the emailed link, which carries its code as ?token=. */
export function ResetPasswordPage({ onAuthenticated }: { onAuthenticated: () => void }) {
  const { t, errorText } = useI18n();
  const navigate = useNavigate();
  const token = useSearchParams()[0].get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [expired, setExpired] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) {
      setError(t.auth.mismatch);
      return;
    }
    setBusy(true);
    try {
      await api.resetPassword(token, password);
      onAuthenticated();
      setDone(true);
    } catch (reason) {
      setError(errorText(reason, t.auth.resetFailed));
      setExpired(reason instanceof ApiError && reason.status === 400);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthFrame>
        <span className="eyebrow">{t.auth.doneEyebrow}</span>
        <h1>{t.auth.doneTitle}</h1>
        <p className="auth-intro" role="status">{t.auth.doneText}</p>
        <Button appearance="primary" icon={<ArrowRightRegular />} iconPosition="after" onClick={() => navigate('/')}>{t.auth.keepShopping}</Button>
      </AuthFrame>
    );
  }
  if (!token) {
    return (
      <AuthFrame>
        {backToSignIn(t.auth.backToSignIn)}
        <span className="eyebrow">{t.auth.resetEyebrow}</span>
        <h1>{t.auth.resetTitle}</h1>
        <p className="auth-intro" role="alert">{t.auth.missingToken}</p>
        <p className="auth-switch"><Link to="/forgot-password">{t.auth.askAgain}</Link></p>
      </AuthFrame>
    );
  }
  return (
    <AuthFrame>
      {backToSignIn(t.auth.backToSignIn)}
      <span className="eyebrow">{t.auth.resetEyebrow}</span>
      <h1>{t.auth.resetTitle}</h1>
      <p className="auth-intro">{t.auth.resetText}</p>
      <form onSubmit={(event) => void submit(event)} className="auth-form">
        <label>{t.auth.newPassword}<Input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={password} onChange={(_, data) => setPassword(data.value)} placeholder={t.auth.newPasswordPlaceholder} /></label>
        <label>{t.auth.confirmPassword}<Input required type="password" autoComplete="new-password" minLength={12} maxLength={128} value={confirm} onChange={(_, data) => setConfirm(data.value)} /></label>
        {error && <div className="form-error" role="alert">{error}</div>}
        <Button type="submit" appearance="primary" disabled={busy} icon={<ArrowRightRegular />} iconPosition="after">{busy ? t.auth.busy : t.auth.saveNewPassword}</Button>
      </form>
      {expired && <p className="auth-switch"><Link to="/forgot-password">{t.auth.askAgain}</Link></p>}
    </AuthFrame>
  );
}
