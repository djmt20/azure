import type { Product } from './api/types';

export const SEARCH_BOX_ID = 'product-search';

/** Scrolls to the search box and puts the cursor in it. Returns false when the page has none. */
export function openSearchBox(): boolean {
  const box = document.getElementById(SEARCH_BOX_ID);
  if (!box) return false;
  box.scrollIntoView({ block: 'center' });
  box.focus({ preventScroll: true });
  return true;
}

/** Ignores capitals and accents, so that "ceramique" finds « Céramique ». */
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Whether every word of the search appears somewhere in what shoppers can read about the product. */
export function matchesSearch(product: Product, search: string): boolean {
  const text = plain([product.name, product.category, product.seller, product.shortDescription, product.shortDescriptionFr ?? '', product.description, product.descriptionFr ?? ''].join(' '));
  return plain(search).split(/\s+/).every((word) => text.includes(word));
}
