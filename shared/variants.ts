/** A choice that shoppers make, such as Size, with the values on offer, such as S, M and L. */
export interface ProductOption {
  name: string;
  values: string[];
}

export const MAX_OPTIONS = 3;
export const MAX_VALUES = 20;
export const MAX_COMBINATIONS = 100;

/** Such as "Size: M, Colour: Red". */
export function variantLabel(names: readonly string[], values: readonly string[]): string {
  return names.map((name, index) => `${name}: ${values[index] ?? ''}`).join(', ');
}

/** Such as "Blazer (Size: M, Colour: Red)". */
export const lineName = (name: string, label?: string | null) => (label ? `${name} (${label})` : name);

/** Identifies a combination of values. Values are compared as written. */
export const combinationKey = (values: readonly string[]) => JSON.stringify(values);

/** Every combination of the options' values, in the order a seller would expect: S/Red, S/Blue, M/Red… */
export function combinations(options: readonly ProductOption[]): string[][] {
  return options.reduce<string[][]>((all, { values }) => all.flatMap((start) => values.map((value) => [...start, value])), [[]]);
}

/** The options of a product, rebuilt from its variants in the order the seller gave them. */
export function optionsFromVariants(names: readonly string[], variants: ReadonlyArray<{ optionValues: readonly string[] }>): ProductOption[] {
  return names.map((name, index) => ({ name, values: [...new Set(variants.map((variant) => variant.optionValues[index] ?? ''))] }));
}
