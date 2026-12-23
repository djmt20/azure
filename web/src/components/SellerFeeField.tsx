import { useState, type FormEvent } from 'react';
import { Button } from '@fluentui/react-components';
import { api } from '../api/index';
import type { AdminSeller } from '../api/types';
import { useI18n } from '../i18n';

/** 0.085 as "8.5": a rate as the percentage an admin types. */
export const percentOf = (rate: number) => String(Math.round(rate * 10000) / 100);

interface SellerFeeFieldProps {
  seller: AdminSeller;
  /** The platform's rate, used while the seller has none of their own. */
  defaultRate: number;
  onSaved: (seller: AdminSeller) => void;
}

/** An admin's setting for the share of one seller's product sales that the marketplace keeps. Empty means the default. */
export function SellerFeeField({ seller, defaultRate, onSaved }: SellerFeeFieldProps) {
  const { language, t, errorText } = useI18n();
  const saved = seller.feeRate === null ? '' : percentOf(seller.feeRate);
  const [value, setValue] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string }>();
  const id = `seller-fee-${seller.id}`;
  const changed = value.trim() !== saved;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!changed) return;
    setSaving(true);
    setResult(undefined);
    try {
      const next = await api.saveSellerFee(seller.id, value.trim() === '' ? null : Number(value));
      setValue(next.feeRate === null ? '' : percentOf(next.feeRate));
      onSaved(next);
      setResult({ ok: true, text: t.seller.feeSaved });
    } catch (reason) {
      setResult({ ok: false, text: errorText(reason, t.seller.feeFailed) });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="admin-fee-form" onSubmit={(event) => void submit(event)}>
      <label className="sr-only" htmlFor={id}>{t.seller.feeFor(seller.storefront)}</label>
      <span className="admin-fee-input">
        <input id={id} type="number" inputMode="decimal" min="0" max="99.99" step="0.01" lang={language} value={value}
          placeholder={percentOf(defaultRate)} aria-describedby={`${id}-note`} onChange={(event) => { setValue(event.target.value); setResult(undefined); }} />
        <span aria-hidden="true">%</span>
      </span>
      <Button appearance="secondary" size="small" type="submit" disabled={!changed || saving}>{saving ? t.seller.saving : t.seller.saveFee}</Button>
      <small id={`${id}-note`} className={result && !result.ok ? 'admin-fee-error' : undefined} role="status">
        {result ? result.text : value.trim() === '' ? t.seller.feeDefault(percentOf(defaultRate)) : ''}
      </small>
    </form>
  );
}
