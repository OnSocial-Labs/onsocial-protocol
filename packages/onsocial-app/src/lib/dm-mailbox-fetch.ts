/** Abort in-flight DM list/wait fetches when the last mailbox watcher leaves. */

import { dedupePublicReadFetch } from '@/lib/public-read-fetch-dedupe';

let holders = 0;
let abort = new AbortController();

export function holdDmMailboxFetches(): () => void {
  holders += 1;
  if (abort.signal.aborted) abort = new AbortController();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders = Math.max(0, holders - 1);
    if (holders === 0) abort.abort();
  };
}

export function dmMailboxFetchSignal(): AbortSignal {
  if (abort.signal.aborted) abort = new AbortController();
  return abort.signal;
}

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function requestMethod(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof Request !== 'undefined' && input instanceof Request) {
    return input.method.toUpperCase();
  }
  return 'GET';
}

function mailboxPath(url: string): string | null {
  try {
    return new URL(url, 'http://local.invalid').pathname;
  } catch {
    return null;
  }
}

/** List GET and wait only. Send, unsend, and backup stay on their own fetch. */
export function isDmMailboxAbortableFetch(
  url: string,
  method = 'GET'
): boolean {
  if (method.toUpperCase() !== 'GET') return false;
  const path = mailboxPath(url);
  if (!path) return false;
  return (
    path.endsWith('/dm/v1/messages') || path.endsWith('/dm/v1/messages/wait')
  );
}

export function fetchAppBrowserRequest(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<Response> {
  const url = requestUrl(input);
  const method = requestMethod(input, init);
  if (!isDmMailboxAbortableFetch(url, method)) {
    return dedupePublicReadFetch(input, init);
  }
  const mailbox = dmMailboxFetchSignal();
  const signal = init?.signal
    ? AbortSignal.any([init.signal, mailbox])
    : mailbox;
  return fetch(input, { ...init, signal });
}

export function resetDmMailboxFetchForTests(): void {
  holders = 0;
  abort = new AbortController();
}
