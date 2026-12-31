/**
 * Exact-URL decode memory. `@onsocial/ui` cannot import the app cache.
 * Oldest unused URL leaves first once the named cap is full.
 */
export function createDecodedUrlCache(max: number) {
  const loadedUrls = new Map<string, true>();
  const listeners = new Set<() => void>();

  function emit(): void {
    for (const listener of listeners) listener();
  }

  function remember(key: string): boolean {
    const known = loadedUrls.has(key);
    if (known) loadedUrls.delete(key);
    loadedUrls.set(key, true);
    if (loadedUrls.size <= max) return !known;
    const oldest = loadedUrls.keys().next().value;
    if (oldest !== undefined) loadedUrls.delete(oldest);
    return !known;
  }

  return {
    remember,
    has(key: string): boolean {
      return loadedUrls.has(key);
    },
    size(): number {
      return loadedUrls.size;
    },
    clear(): void {
      loadedUrls.clear();
      emit();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    emit,
  };
}
