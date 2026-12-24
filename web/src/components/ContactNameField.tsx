import { useState, type FormEvent } from 'react';
import { Button } from '@fluentui/react-components';
import { useI18n } from '../i18n';

interface ContactNameFieldProps {
  /** Tells the two places apart, such as one seller's id on the Sellers page. */
  id: string;
  /** The saved name; null when there is none. */
  value: string | null;
  /** What the box is for, read by screen readers, or shown when visibleLabel is set. */
  label: string;
  visibleLabel?: boolean;
  /** Shown under the box until something is saved. */
  help?: string;
  /** Saves the name, empty to clear it, and gives back what was saved. */
  save: (name: string) => Promise<string | null>;
}

/** The person to contact about a storefront: a seller sets their own, and an admin can set anyone's. */
export function ContactNameField({ id, value, label, visibleLabel = false, help, save }: ContactNameFieldProps) {
  const { t, errorText } = useI18n();
  const [saved, setSaved] = useState(value ?? '');
  const [text, setText] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const inputId = `contact-name-${id}`;
  const changed = text.trim() !== saved;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!changed) return;
    setSaving(true);
    setResult(undefined);
    try {
      const next = (await save(text.trim())) ?? '';
      setSaved(next);
      setText(next);
      setResult({ ok: true, text: t.seller.contactSaved });
    } catch (reason) {
      setResult({ ok: false, text: errorText(reason, t.seller.contactFailed) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="contact-name-form" onSubmit={(event) => void submit(event)}>
      <label className={visibleLabel ? 'contact-name-label' : 'sr-only'} htmlFor={inputId}>{label}</label>
      <input id={inputId} type="text" maxLength={100} autoComplete="off" value={text} placeholder={t.seller.contactNone}
        aria-describedby={`${inputId}-note`} onChange={(event) => { setText(event.target.value); setResult(undefined); }} />
      <Button appearance="secondary" size="small" type="submit" disabled={!changed || saving}>{saving ? t.seller.saving : t.seller.saveContact}</Button>
      <small id={`${inputId}-note`} className={result && !result.ok ? 'admin-fee-error' : undefined} role="status">{result ? result.text : help ?? ''}</small>
    </form>
  );
}
