type RouterBack = { back(): void };
type NativeWrite = (
  data: unknown,
  unused: string,
  url?: string | URL | null
) => void;

/** Router and trail callbacks the leave provider already owns. */
export type HistoryOwnerPopCtx = {
  router: RouterBack;
  closePlaceLayerIfOpen: () => boolean;
  handleProfileCover: () => boolean;
  noteArrival?: (href: string) => void;
  beginPop?: () => boolean;
};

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
  popInApp(ctx: HistoryOwnerPopCtx): boolean {
    if (ctx.closePlaceLayerIfOpen()) return true;
    if (ctx.handleProfileCover()) return true;
    // The address bar can land before the path tracker notes the hop.
    // Record this screen so Back pops the screen that opened it.
    if (typeof window !== 'undefined') {
      ctx.noteArrival?.(`${window.location.pathname}${window.location.search}`);
    }
    if (!ctx.beginPop?.()) return false;
    historyOwner.pop(ctx.router);
    return true;
  },
  popOrParent(
    ctx: HistoryOwnerPopCtx,
    fallbackHref: string,
    restoredPreviousHref: string | null,
    openParent: (href: string) => void
  ): void {
    if (historyOwner.popInApp(ctx)) return;
    // After a provider remount the session trail can still name the opener
    // before in-memory depth catches up. Pop that screen instead of pushing.
    if (restoredPreviousHref) {
      historyOwner.pop(ctx.router);
      return;
    }
    const href = fallbackHref.trim();
    if (href) openParent(href);
  },
};
