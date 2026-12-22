import { Button } from '@fluentui/react-components';
import { AddRegular, DeleteRegular } from '@fluentui/react-icons';
import type { Currency, Product, ProductOption, SellerProductInput } from '../api/types';
import { useI18n } from '../i18n';
import { combinationKey, combinations, MAX_COMBINATIONS, MAX_OPTIONS } from '../variants';

/** A variant as the seller types it: the values stay as text until the form is sent, so commas can be typed. */
export interface OptionRow { name: string; values: string }
/** Price and stock per combination, by combinationKey. */
export type VariantCells = Record<string, { price: number; inventory: number }>;

const splitValues = (text: string) => [...new Set(text.split(',').map((value) => value.trim()).filter(Boolean))];

/** The variants the seller has filled in so far; a half-typed row is left out. */
export const optionsFrom = (rows: OptionRow[]): ProductOption[] =>
  rows.map((row) => ({ name: row.name.trim(), values: splitValues(row.values) })).filter((option) => option.name && option.values.length);

export function variantRowsFor(product: Product): { rows: OptionRow[]; cells: VariantCells } {
  const cells: VariantCells = {};
  for (const variant of product.variants) cells[combinationKey(variant.values)] = { price: variant.price, inventory: variant.inventory };
  return { rows: product.options.map((option) => ({ name: option.name, values: option.values.join(', ') })), cells };
}

/** What the seller entered, as the API takes it; or the phrase explaining why it can't be saved yet. */
export function variantInput(rows: OptionRow[], cells: VariantCells, product: SellerProductInput, t: ReturnType<typeof useI18n>['t']):
  { options: ProductOption[]; variants: SellerProductInput['variants'] } | { problem: string } {
  const filled = rows.filter((row) => row.name.trim() || row.values.trim());
  if (filled.some((row) => !row.name.trim() || !splitValues(row.values).length)) return { problem: t.seller.variantIncomplete };
  const options = optionsFrom(filled);
  const names = options.map((option) => option.name.toLocaleLowerCase());
  const repeated = new Set(names).size < names.length
    || options.some((option) => new Set(option.values.map((value) => value.toLocaleLowerCase())).size < option.values.length);
  if (repeated) return { problem: t.seller.variantRepeated };
  const all = options.length ? combinations(options) : [];
  if (all.length > MAX_COMBINATIONS) return { problem: t.seller.tooManyCombinations(all.length, MAX_COMBINATIONS) };
  return {
    options,
    variants: all.map((values) => ({ values, ...(cells[combinationKey(values)] ?? { price: product.price, inventory: 0 }) })),
  };
}

interface VariantEditorProps {
  rows: OptionRow[];
  cells: VariantCells;
  /** The price a new combination starts with. */
  price: number;
  /** The seller's, which prices are in. */
  currency: Currency;
  onRows: (rows: OptionRow[]) => void;
  onCells: (cells: VariantCells) => void;
}

export function VariantEditor({ rows, cells, price, currency, onRows, onCells }: VariantEditorProps) {
  const { t } = useI18n();
  const options = optionsFrom(rows);
  const all = options.length ? combinations(options) : [];
  const change = (index: number, field: keyof OptionRow, value: string) =>
    onRows(rows.map((row, position) => (position === index ? { ...row, [field]: value } : row)));
  const cell = (values: string[]) => cells[combinationKey(values)] ?? { price, inventory: 0 };
  const setCell = (values: string[], field: 'price' | 'inventory', value: number) =>
    onCells({ ...cells, [combinationKey(values)]: { ...cell(values), [field]: value } });

  return (
    <fieldset className="seller-form-wide variant-editor">
      <legend>{t.seller.variants}</legend>
      <small className="seller-field-help">{t.seller.variantsHelp}</small>
      {rows.map((row, index) => (
        <div className="variant-option" key={index}>
          <label>{t.seller.variantName}<input maxLength={30} placeholder={t.seller.variantNamePlaceholder} value={row.name} onChange={(event) => change(index, 'name', event.target.value)} /></label>
          <label>{t.seller.variantValues}<input maxLength={900} placeholder={t.seller.variantValuesPlaceholder} value={row.values} onChange={(event) => change(index, 'values', event.target.value)} /></label>
          <Button appearance="subtle" type="button" icon={<DeleteRegular />} aria-label={t.seller.removeVariant(row.name.trim())} onClick={() => onRows(rows.filter((_, position) => position !== index))} />
        </div>
      ))}
      {rows.length < MAX_OPTIONS && <Button appearance="secondary" size="small" type="button" icon={<AddRegular />} onClick={() => onRows([...rows, { name: '', values: '' }])}>{t.seller.addVariant}</Button>}
      {all.length > MAX_COMBINATIONS && <p className="variant-problem" role="alert">{t.seller.tooManyCombinations(all.length, MAX_COMBINATIONS)}</p>}
      {all.length > 0 && all.length <= MAX_COMBINATIONS && (
        <div className="table-scroll"><table className="data-table variant-table">
          <thead><tr><th scope="col">{t.seller.combination}</th><th scope="col">{t.seller.priceField(t.currencySymbol[currency])}</th><th scope="col">{t.seller.inventory}</th></tr></thead>
          <tbody>{all.map((values) => {
            const label = values.join(' / ');
            return (
              <tr key={combinationKey(values)}>
                <th scope="row">{label}</th>
                <td data-label={t.seller.priceField(t.currencySymbol[currency])}><input required type="number" min="0" max="1000000" step="0.01" aria-label={t.seller.priceFor(label, t.currencySymbol[currency])} value={cell(values).price} onChange={(event) => setCell(values, 'price', Number(event.target.value))} /></td>
                <td data-label={t.seller.inventory}><input required type="number" min="0" max="1000000" step="1" aria-label={t.seller.stockFor(label)} value={cell(values).inventory} onChange={(event) => setCell(values, 'inventory', Number(event.target.value))} /></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      )}
    </fieldset>
  );
}
