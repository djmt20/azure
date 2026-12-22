import type { Product, ProductOption, ProductVariant } from './api/types';

// The same rules as shared/variants.ts, which the API uses. The website imports only types from there.

/** Such as "Blazer (Size: M, Colour: Red)". */
export const lineName = (name: string, label?: string | null) => (label ? `${name} (${label})` : name);

export const combinationKey = (values: readonly string[]) => JSON.stringify(values);

/** Every combination of the options' values: S/Red, S/Blue, M/Red… */
export function combinations(options: readonly ProductOption[]): string[][] {
  return options.reduce<string[][]>((all, { values }) => all.flatMap((start) => values.map((value) => [...start, value])), [[]]);
}

export const MAX_OPTIONS = 3;
export const MAX_COMBINATIONS = 100;

export const findVariant = (product: Product, values: readonly string[]): ProductVariant | undefined =>
  product.variants.find((variant) => combinationKey(variant.values) === combinationKey(values));

/** The lowest and highest price, which differ only for some products with variants. */
export function priceRange(product: Product): [number, number] {
  const prices = product.variants.length ? product.variants.map(({ price }) => price) : [product.price];
  return [Math.min(...prices), Math.max(...prices)];
}

/** A product's page; with a variant, such as a cart line's, the page starts on that choice. */
export const productPath = (slug: string, variantId?: string) =>
  `/products/${slug}${variantId ? `?variant=${encodeURIComponent(variantId)}` : ''}`;

/** What to select first: the variant asked for, else the first combination in stock, else the first one. */
export const firstChoice = (product: Product, variantId?: string | null): string[] =>
  (product.variants.find(({ id }) => id === variantId)
    ?? product.variants.find(({ inventory }) => inventory > 0)
    ?? product.variants[0])?.values ?? [];
