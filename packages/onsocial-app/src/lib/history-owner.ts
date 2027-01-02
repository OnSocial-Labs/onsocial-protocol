type RouterBack = { back(): void };
type NativeWrite = (
  data: unknown,
  unused: string,
  url?: string | URL | null
) => void;

export const historyOwner = {
  pop(router?: RouterBack): void {
    if (router) {
      router.back();
      return;
    }
    window.history.back();
  },
  go(delta: number): void {
    window.history.go(delta);
  },
  push(state: unknown, url: string, write?: NativeWrite): void {
    const method = write ?? History.prototype.pushState;
    method.call(window.history, state, '', url);
  },
  replace(state: unknown, url: string, write?: NativeWrite): void {
    const method = write ?? History.prototype.replaceState;
    method.call(window.history, state, '', url);
  },
  listenPop(
    listener: (event: PopStateEvent) => void,
    options?: boolean | AddEventListenerOptions
  ): () => void {
    window.addEventListener('popstate', listener, options);
    return () => {
      window.removeEventListener('popstate', listener, options);
    };
  },
};
