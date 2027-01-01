'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import { daoPath } from '@/lib/app-routes';
import { resolveProtocolFaceDaoKind } from '@/lib/portfolio-dao-entity';
import type { ProtocolFaceDaoKind } from '@/lib/portfolio-dao-entity';
import {
  protocolFacePairIndex,
  protocolFacePairKindFromPager,
  protocolFacePairProgress,
  protocolFacePairThumbBox,
} from '@/lib/protocol-face-pair';
import { replaceBrowserUrl } from '@/lib/sync-browser-url-query';

const ProtocolFacePairActiveContext = createContext<string | null>(null);
const ProtocolFacePairSelectContext = createContext<
  ((kind: ProtocolFaceDaoKind) => void) | null
>(null);
const ProtocolFacePairRegisterTrackContext = createContext<
  ((track: HTMLElement) => () => void) | null
>(null);

/**
 * Account id of the face currently settled in the pair.
 * Null outside the pair. Sheets and the OS clip host follow this face.
 */
export function useProtocolFacePairActiveAccount(): string | null {
  return useContext(ProtocolFacePairActiveContext);
}

/**
 * Soft-switch faces without a full navigation. Null outside the pair.
 */
export function useProtocolFacePairSelect():
  | ((kind: ProtocolFaceDaoKind) => void)
  | null {
  return useContext(ProtocolFacePairSelectContext);
}

/**
 * Register a hydrated kind-switch track so `ProtocolFacePair` only mutates
 * thumb styles after the streamed child boundary has hydrated.
 */
export function useProtocolFacePairRegisterTrack():
  | ((track: HTMLElement) => () => void)
  | null {
  return useContext(ProtocolFacePairRegisterTrackContext);
}

const PAIR_ACCOUNT: Record<ProtocolFaceDaoKind, string> = {
  governance: GOVERNANCE_DAO_ACCOUNT,
  treasury: TREASURY_DAO_ACCOUNT,
};

function pairMotion(): ScrollBehavior {
  if (typeof window === 'undefined') return 'auto';
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ? 'auto'
    : 'smooth';
}

function placeProtocolFaceChrome(
  pair: HTMLElement,
  pager: HTMLElement,
  tracks: Iterable<HTMLElement>
): void {
  const progress = protocolFacePairProgress(
    pager.scrollLeft,
    pager.clientWidth
  );
  for (const track of tracks) {
    if (!track.isConnected) continue;
    const buttons = [...track.querySelectorAll<HTMLElement>('[role="tab"]')];
    const thumb = track.querySelector<HTMLElement>('.protocol-face-pair-thumb');
    const sample = buttons[0];
    if (!thumb || !sample) continue;
    const box = protocolFacePairThumbBox(
      progress,
      buttons.map((button) => ({
        left: button.offsetLeft,
        width: button.offsetWidth,
      }))
    );
    if (!box) continue;
    thumb.style.width = `${box.width}px`;
    thumb.style.height = `${sample.offsetHeight}px`;
    thumb.style.transform = `translate3d(${box.left}px, ${sample.offsetTop}px, 0)`;
  }

  const settled = protocolFacePairKindFromPager(
    pager.scrollLeft,
    pager.clientWidth
  );
  const frame = pair.querySelector<HTMLElement>(
    `.protocol-face-page[data-face="${settled}"] .portfolio-frame`
  );
  if (frame) {
    if (frame.dataset.mood) pair.dataset.mood = frame.dataset.mood;
    const computed = getComputedStyle(frame);
    pair.style.setProperty(
      '--mood-text',
      computed.getPropertyValue('--mood-text')
    );
    pair.style.setProperty(
      '--mood-muted',
      computed.getPropertyValue('--mood-muted')
    );
  }
  for (const page of pair.querySelectorAll<HTMLElement>(
    '.protocol-face-page'
  )) {
    const on = page.dataset.face === settled;
    page.classList.toggle('is-active', on);
    page.setAttribute('aria-hidden', on ? 'false' : 'true');
    // Off-screen face must leave the tab order; aria-hidden alone does not.
    page.inert = !on;
  }
}

export function ProtocolFacePairFallback() {
  return (
    <div className="protocol-face-pair-fallback" aria-busy="true">
      <span className="sr-only">Loading face</span>
    </div>
  );
}

/**
 * Governance and Treasury stay mounted side by side. The kind switch lives
 * in each face's identity line (with avatar and name). Faces slide; the
 * address updates when the slide settles, without a new page load.
 */
export function ProtocolFacePair({
  activeAccountId,
  governance,
  treasury,
}: {
  activeAccountId: string;
  governance: ReactNode;
  treasury: ReactNode;
}) {
  const initialKind =
    resolveProtocolFaceDaoKind(activeAccountId) ?? 'governance';
  const [settled, setSettled] = useState<ProtocolFaceDaoKind>(initialKind);
  const pagerRef = useRef<HTMLDivElement | null>(null);
  const pairRef = useRef<HTMLDivElement | null>(null);
  const tracksRef = useRef<Set<HTMLElement>>(new Set());
  const sourceRef = useRef<'open' | 'select' | 'pager'>('open');
  const settledRef = useRef(initialKind);
  const selectingRef = useRef(false);

  const registerTrack = useCallback((track: HTMLElement) => {
    const tracks = tracksRef.current;
    tracks.add(track);
    if (pairRef.current && pagerRef.current) {
      placeProtocolFaceChrome(pairRef.current, pagerRef.current, tracks);
    }
    return () => {
      tracks.delete(track);
    };
  }, []);

  const alignPager = useCallback((behavior: ScrollBehavior) => {
    const pager = pagerRef.current;
    if (!pager || pager.clientWidth <= 0) return;
    const left = protocolFacePairIndex(settledRef.current) * pager.clientWidth;
    if (Math.abs(pager.scrollLeft - left) < 2) return;
    // Ignore scroll-driven kind changes until this align lands. A no-op
    // above leaves swipes free to publish.
    selectingRef.current = true;
    pager.scrollTo({ left, behavior });
    if (Math.abs(pager.scrollLeft - left) < 2) {
      selectingRef.current = false;
    }
  }, []);

  const publishSettled = useCallback((next: ProtocolFaceDaoKind) => {
    if (next === settledRef.current) return;
    settledRef.current = next;
    setSettled(next);
    replaceBrowserUrl(daoPath(PAIR_ACCOUNT[next]));
    const pair = pairRef.current;
    const name = pair
      ?.querySelector<HTMLElement>(
        `.protocol-face-page[data-face="${next}"] .portfolio-name`
      )
      ?.textContent?.trim();
    if (name) document.title = `${name} • OnSocial`;
  }, []);

  useLayoutEffect(() => {
    const pager = pagerRef.current;
    const pair = pairRef.current;
    if (!pager || !pair) return;
    if (sourceRef.current === 'pager') {
      sourceRef.current = 'open';
      placeProtocolFaceChrome(pair, pager, tracksRef.current);
      return;
    }
    const behavior = sourceRef.current === 'select' ? pairMotion() : 'auto';
    sourceRef.current = 'open';
    alignPager(behavior);
    placeProtocolFaceChrome(pair, pager, tracksRef.current);
  }, [alignPager, settled]);

  useEffect(() => {
    const pager = pagerRef.current;
    const pair = pairRef.current;
    if (!pager || !pair) return;
    const place = () => placeProtocolFaceChrome(pair, pager, tracksRef.current);
    const onScroll = () => {
      place();
      if (selectingRef.current) {
        const target =
          protocolFacePairIndex(settledRef.current) * pager.clientWidth;
        if (Math.abs(pager.scrollLeft - target) < 2) {
          selectingRef.current = false;
        }
        return;
      }
      const next = protocolFacePairKindFromPager(
        pager.scrollLeft,
        pager.clientWidth
      );
      if (next === settledRef.current) return;
      sourceRef.current = 'pager';
      publishSettled(next);
    };
    const releaseSelect = () => {
      selectingRef.current = false;
    };
    pager.addEventListener('scroll', onScroll, { passive: true });
    pager.addEventListener('pointerdown', releaseSelect);
    const observer = new ResizeObserver(() => {
      place();
      if (sourceRef.current === 'pager') return;
      alignPager('auto');
    });
    observer.observe(pager);
    observer.observe(pair);
    place();
    return () => {
      pager.removeEventListener('scroll', onScroll);
      pager.removeEventListener('pointerdown', releaseSelect);
      observer.disconnect();
    };
  }, [alignPager, publishSettled]);

  const selectKind = useCallback(
    (next: ProtocolFaceDaoKind) => {
      if (next === settledRef.current) return;
      selectingRef.current = true;
      sourceRef.current = 'select';
      publishSettled(next);
      // Focus the on-screen tab so the next Tab cannot slide back via the
      // off-screen control that still held focus after the click.
      requestAnimationFrame(() => {
        pairRef.current
          ?.querySelector<HTMLElement>(
            `.protocol-face-page[data-face="${next}"] [role="tab"][data-kind="${next}"]`
          )
          ?.focus({ preventScroll: true });
      });
    },
    [publishSettled]
  );

  return (
    <ProtocolFacePairRegisterTrackContext.Provider value={registerTrack}>
      <ProtocolFacePairSelectContext.Provider value={selectKind}>
        <ProtocolFacePairActiveContext.Provider value={PAIR_ACCOUNT[settled]}>
          <div
            ref={pairRef}
            className="protocol-face-pair"
            suppressHydrationWarning
          >
            <div ref={pagerRef} className="protocol-face-pager os-scrollbar-none">
              <div
                id="protocol-face-governance"
                className={`protocol-face-page${settled === 'governance' ? ' is-active' : ''}`}
                data-face="governance"
                aria-hidden={settled === 'governance' ? undefined : true}
                inert={settled === 'governance' ? undefined : true}
              >
                {governance}
              </div>
              <div
                id="protocol-face-treasury"
                className={`protocol-face-page${settled === 'treasury' ? ' is-active' : ''}`}
                data-face="treasury"
                aria-hidden={settled === 'treasury' ? undefined : true}
                inert={settled === 'treasury' ? undefined : true}
              >
                {treasury}
              </div>
            </div>
          </div>
        </ProtocolFacePairActiveContext.Provider>
      </ProtocolFacePairSelectContext.Provider>
    </ProtocolFacePairRegisterTrackContext.Provider>
  );
}
