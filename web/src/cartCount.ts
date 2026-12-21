import { useSyncExternalStore } from 'react';

let count = 0;
const listeners = new Set<() => void>();

/** Called with every cart the API returns, so the header always shows the latest one. */
export function setCartCount(next: number): void {
  count = next;
  listeners.forEach((listener) => listener());
}

export function useCartCount(): number {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    () => count,
  );
}
