import { useState, type FormEvent, type ReactNode } from 'react';
import { Button, Input, Text } from '@fluentui/react-components';
import { ArrowLeftRegular, ArrowRightRegular } from '@fluentui/react-icons';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/client';
import { api } from '../api/index';
import type { CreateAccountInput } from '../api/types';
import { LanguageButton } from '../components/LanguageButton';
import { useI18n } from '../i18n';

interface AuthPagesProps {
  onAuthenticated: () => void;
}

/** The page around every sign-in form: the brand, the picture and the form's column. */
export function AuthFrame({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <main className="auth-page">
      <div className="auth-header"><Link className="auth-brand" to="/"><span className="brand-mark">HH</span> Hearth <span className="brand-amp">&amp;</span> Hand</Link><LanguageButton /></div>
      <section className="auth-panel">
        <div className="auth-image"><span className="eyebrow">{t.auth.imageEyebrow}</span><p>{t.auth.imageText}</p></div>
        <div className="auth-form-wrap">{children}</div>
      </section>
      <Text className="auth-footnote">{t.auth.footnote}</Text>
    </main>
  );
}

export function AuthPages({ onAuthenticated }: AuthPagesProps) {
  const { t, errorText } = useI18n();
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
        setError(t.auth.wrongPassword);
      } else {
        setError(errorText(reason, t.auth.failed));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame>
          <Link className="back-link" to="/"><ArrowLeftRegular /> {t.auth.back}</Link>
          <span className="eyebrow">{createAccount ? t.auth.joinEyebrow : t.auth.welcomeEyebrow}</span>
          <h1>{createAccount ? t.auth.joinTitle : t.auth.welcomeTitle}</h1>
          <p className="auth-intro">{createAccount ? t.auth.joinText : t.auth.welcomeText}</p>
          <form onSubmit={(event) => void submit(event)} className="auth-form">
            {createAccount && <label>{t.auth.name}<Input required autoComplete="name" value={name} onChange={(_, data) => setName(data.value)} placeholder={t.auth.namePlaceholder} /></label>}
            <label>{t.auth.email}<Input required type="email" autoComplete="email" value={email} onChange={(_, data) => setEmail(data.value)} placeholder={t.auth.emailPlaceholder} /></label>
            <label>{t.auth.password}<Input required type="password" autoComplete={createAccount ? 'new-password' : 'current-password'} minLength={createAccount ? 12 : 1} value={password} onChange={(_, data) => setPassword(data.value)} placeholder={createAccount ? t.auth.newPasswordPlaceholder : t.auth.passwordPlaceholder} /></label>
            {!createAccount && <Link className="auth-forgot" to="/forgot-password" state={{ email: email.trim().toLowerCase() }}>{t.auth.forgotLink}</Link>}
            {error && <div className="form-error" role="alert">{error}</div>}
            <Button type="submit" appearance="primary" disabled={busy} icon={<ArrowRightRegular />} iconPosition="after">{busy ? t.auth.busy : createAccount ? t.createAccount : t.signIn}</Button>
          </form>
          <p className="auth-switch">{createAccount ? t.auth.haveAccount : t.auth.newHere} <Link to={createAccount ? '/login' : '/create-account'}>{createAccount ? t.signIn : t.auth.createLink}</Link></p>
    </AuthFrame>
  );
}
