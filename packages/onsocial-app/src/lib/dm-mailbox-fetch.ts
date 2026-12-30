/** Abort in-flight DM list/wait fetches when the last mailbox watcher leaves. */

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

export function isDmMailboxFetchUrl(url: string): boolean {
  return url.includes('/dm/v1/messages');
}

export function resetDmMailboxFetchForTests(): void {
  holders = 0;
  abort = new AbortController();
}
