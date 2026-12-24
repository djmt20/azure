import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@fluentui/react-components';
import { api } from '../api/index';
import { PageLoading } from './PageLoading';
import { useI18n } from '../i18n';

interface EmailCodeStepProps {
  /** Called once the address is confirmed, or straight away when it already was. */
  onVerified: () => void;
}

/**
 * Before a new seller's store is created, they prove they can read the email address on their account by typing in
 * a 6-digit code sent to it.
 */
export function EmailCodeStep({ onVerified }: EmailCodeStepProps) {
  const { t, errorText } = useI18n();
  const [email, setEmail] = useState<string>();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    void api.getSellerEmailVerification().then((status) => {
      if (status.verified) onVerified();
      else setEmail(status.email);
    }).catch((reason: unknown) => setError(errorText(reason, t.seller.codeLoadFailed)));
  }, []);

  const send = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.sendSellerEmailCode();
      if (result.verified) return onVerified();
      setSent(true);
      setCode('');
      setNotice(t.seller.codeSent(result.email, result.expiresInMinutes ?? 15));
    } catch (reason) {
      setError(errorText(reason, t.seller.codeSendFailed));
    } finally {
      setBusy(false);
    }
  };

  const confirm = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError(t.seller.codeFormat);
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api.confirmSellerEmailCode(code);
      onVerified();
    } catch (reason) {
      setError(errorText(reason, t.seller.codeFailed));
    } finally {
      setBusy(false);
    }
  };

  if (!email) return error ? <p role="alert" className="form-error">{error}</p> : <PageLoading label={t.seller.loading} />;
  return (
    <div className="email-code-step">
      <h2>{t.seller.codeTitle}</h2>
      <p>{t.seller.codeText(email)}</p>
      {!sent ? (
        <Button appearance="primary" disabled={busy} onClick={() => void send()}>{busy ? t.seller.codeSending : t.seller.codeSend}</Button>
      ) : (
        <form className="seller-profile-form" onSubmit={(event) => void confirm(event)}>
          {notice && <p role="status" className="seller-field-help">{notice}</p>}
          <label>{t.seller.codeLabel}<input className="email-code-input" required inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6}
            value={code} onChange={(event) => { setCode(event.target.value.replace(/\D/g, '').slice(0, 6)); setError(''); }} /></label>
          {error && <p role="alert" className="form-error">{error}</p>}
          <div className="email-code-actions">
            <Button appearance="primary" type="submit" disabled={busy}>{busy ? t.seller.codeChecking : t.seller.codeConfirm}</Button>
            <Button appearance="subtle" disabled={busy} onClick={() => void send()}>{t.seller.codeResend}</Button>
          </div>
        </form>
      )}
      {!sent && error && <p role="alert" className="form-error">{error}</p>}
    </div>
  );
}
