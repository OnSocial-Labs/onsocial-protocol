const inflight = new Map<string, Promise<Response>>();

function requestUrl(input: RequestInfo | URL): string | null {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return null;
}

function isDedupeTarget(method: string, url: string): boolean {
  if (method === 'GET' && url.includes('/data/scarces-token')) return true;
  if (method === 'POST' && url.includes('/graph/query')) return true;
  return false;
}

/**
 * Collapse identical in-flight public reads.
 * Completed responses are not reused.
 */
export function dedupePublicReadFetch(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const url = requestUrl(input);
  const method = (init?.method ?? 'GET').toUpperCase();
  if (
    !url ||
    init?.signal ||
    (init?.body != null && typeof init.body !== 'string') ||
    !isDedupeTarget(method, url)
  ) {
    return fetch(input, init);
  }

  const authorization = new Headers(init?.headers).get('authorization') ?? '';
  const key = `${method}\n${url}\n${authorization}\n${init?.body ?? ''}`;
  const existing = inflight.get(key);
  if (existing) return existing.then((response) => response.clone());

  const pending = fetch(input, init).finally(() => {
    inflight.delete(key);
  });
  inflight.set(key, pending);
  return pending.then((response) => response.clone());
}

export function resetPublicReadFetchDedupeForTests(): void {
  inflight.clear();
}
