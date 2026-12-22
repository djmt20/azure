import { randomUUID } from 'node:crypto';
import type { CartItem, Product, ProductVariant } from '../../../shared/types/entities.js';
import { combinationKey, optionsFromVariants, variantLabel, type ProductOption } from '../../../shared/variants.js';

export { lineName } from '../../../shared/variants.js';
import { NotFoundError, ValidationError } from '../errors/errorTypes.js';
import type { IDatabaseService } from './database.js';

export interface VariantInput {
  values: string[];
  price: number;
  inventory: number;
}

const hasOptions = (product: Pick<Product, 'optionNames'>) => (product.optionNames?.length ?? 0) > 0;

/** The variants on sale, in the seller's order, for each product. */
export async function activeVariants(database: IDatabaseService, productId?: string): Promise<Map<string, ProductVariant[]>> {
  const rows = await database.findAll<ProductVariant>('productVariants', {
    filter: productId ? { productId, isActive: true } : { isActive: true }, orderBy: 'position',
  });
  const byProduct = new Map<string, ProductVariant[]>();
  for (const row of rows.sort((a, b) => a.position - b.position)) byProduct.set(row.productId, [...byProduct.get(row.productId) ?? [], row]);
  return byProduct;
}

/** What shoppers and sellers see of a product's variants. */
export function describeVariants<T extends Product>(product: T, variants: ProductVariant[] = []) {
  if (!hasOptions(product)) return { ...product, options: [] as ProductOption[], variants: [] };
  return {
    ...product,
    options: optionsFromVariants(product.optionNames!, variants),
    variants: variants.map(({ id, optionValues, price, inventory }) => ({ id, values: optionValues, price: Number(price), inventory })),
  };
}

export async function withVariants<T extends Product>(database: IDatabaseService, products: T[]) {
  const variants = products.some(hasOptions) ? await activeVariants(database) : new Map();
  return products.map((product) => describeVariants(product, variants.get(product.id)));
}

/** With variants, the product holds the lowest price and the total stock, for lists, search and stock badges. */
export function productSummary(fields: { price: number; inventory: number }, variants: VariantInput[]) {
  if (variants.length === 0) return fields;
  return { price: Math.min(...variants.map(({ price }) => price)), inventory: variants.reduce((sum, { inventory }) => sum + inventory, 0) };
}

/** Makes the saved variants match the seller's form. Removed ones are kept, switched off, because orders refer to them. */
export async function saveVariants(database: IDatabaseService, productId: string, inputs: VariantInput[]): Promise<void> {
  const existing = await database.findAll<ProductVariant>('productVariants', { filter: { productId } });
  const byKey = new Map(existing.map((variant) => [combinationKey(variant.optionValues), variant]));
  const kept = new Set<string>();
  for (const [position, { values, price, inventory }] of inputs.entries()) {
    const found = byKey.get(combinationKey(values));
    if (found) {
      kept.add(found.id);
      await database.update<ProductVariant>('productVariants', found.id, { price, inventory, position, isActive: true });
    } else {
      const now = new Date().toISOString();
      await database.create<ProductVariant>('productVariants', {
        id: randomUUID(), productId, optionValues: values, price, inventory, position, isActive: true, createdAt: now, updatedAt: now,
      });
    }
  }
  for (const variant of existing) {
    if (!kept.has(variant.id) && variant.isActive) await database.update<ProductVariant>('productVariants', variant.id, { isActive: false });
  }
  // A cart line must name a variant that is still on sale, or none when the product no longer has any.
  const active = new Set((await activeVariants(database, productId)).get(productId)?.map(({ id }) => id));
  for (const line of await database.findAll<CartItem>('cartItems', { filter: { productId } })) {
    const valid = inputs.length ? Boolean(line.variantId && active.has(line.variantId)) : !line.variantId;
    if (!valid) await database.delete('cartItems', line.id);
  }
}

/** Puts a variant's stock change into its product's total as well. */
export async function changeStock(database: IDatabaseService, productId: string, variantId: string | null | undefined, change: number): Promise<void> {
  const product = await database.findById<Product>('products', productId);
  if (!product) return;
  if (variantId) {
    const variant = await database.findById<ProductVariant>('productVariants', variantId);
    if (variant) await database.update<ProductVariant>('productVariants', variant.id, { inventory: Math.max(0, variant.inventory + change) });
  }
  await database.update<Product>('products', product.id, { inventory: Math.max(0, product.inventory + change) });
}

export interface ResolvedLine {
  variantId: string | null;
  label: string | null;
  price: number;
  inventory: number;
}

/** The price and stock of what a cart line refers to: the variant, or the product itself. */
export async function resolveLine(database: IDatabaseService, product: Product, variantId?: string | null): Promise<ResolvedLine> {
  if (!hasOptions(product)) {
    if (variantId) throw new ValidationError('This product has no variants to choose from');
    return { variantId: null, label: null, price: Number(product.price), inventory: product.inventory };
  }
  if (!variantId) throw new ValidationError('Choose a variant of this product first');
  const variant = await database.findById<ProductVariant>('productVariants', variantId);
  if (!variant || variant.productId !== product.id || !variant.isActive) throw new NotFoundError('Product variant', variantId);
  return { variantId: variant.id, label: variantLabel(product.optionNames!, variant.optionValues), price: Number(variant.price), inventory: variant.inventory };
}
