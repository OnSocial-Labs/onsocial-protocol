'use client';

import { useCallback, useSyncExternalStore, type CSSProperties } from 'react';
import { accountIdsEqual } from '@/lib/account-match';
import type { MoodId } from '@/lib/moods/types';

const PORTFOLIO_FRAME_SELECTOR =
  '.portfolio-frame[data-mood], .portfolio-os-layer[data-mood]';
const PORTFOLIO_PAGE_ACCOUNT_SELECTOR = '.portfolio-frame[data-page-account]';

const MOOD_CSS_VARS = [
  '--mood-bg',
  '--mood-text',
  '--mood-muted',
  '--mood-accent',
  '--mood-preset-bg',
  '--mood-preset-bg-light',
  '--mood-preset-accent',
  '--mood-preset-accent-light',
  '--portfolio-avatar-ring',
  '--mood-font-display',
  '--mood-font-body',
  '--mood-display-weight',
  '--mood-display-tracking',
  '--mood-body-leading',
  '--mood-body-tracking',
  '--glass-card-glint',
  /*
   * Mood hues only. The target's `[data-mood]` remap derives `--signal-*` and
   * `--mood-accent-chrome` per theme; a copied computed value would pin the
   * theme it was read in.
   */
  '--mood-signal-standing',
  '--mood-signal-solidarity',
  '--mood-signal-endorse',
  '--mood-signal-reputation',
] as const;

export type PortfolioMoodVarsSnapshot = {
  moodId: MoodId | null;
  style: CSSProperties | undefined;
};

const DISABLED_SNAPSHOT: PortfolioMoodVarsSnapshot = {
  moodId: null,
  style: undefined,
};

let cachedSnapshot: PortfolioMoodVarsSnapshot = DISABLED_SNAPSHOT;
let cachedSnapshotKey = 'disabled';

function isTransparentCssColor(value: string): boolean {
  const v = value.trim().toLowerCase();
  return (
    v === 'transparent' ||
    v === 'rgba(0, 0, 0, 0)' ||
    v === 'rgba(0,0,0,0)' ||
    v === 'rgb(0, 0, 0, 0)'
  );
}

/** Frame `--mood-bg` may be `transparent` (Glass/Carbon). Page sheets cannot. */
export function resolveCopiedMoodBg(
  moodBg: string,
  fallbackBg: string
): string {
  const trimmed = moodBg.trim();
  if (!trimmed || isTransparentCssColor(trimmed)) {
    return fallbackBg.trim() || 'var(--bg)';
  }
  return trimmed;
}

function getPortfolioMoodId(): MoodId | null {
  if (typeof document === 'undefined') {
    return null;
  }

  return (
    (document
      .querySelector(PORTFOLIO_FRAME_SELECTOR)
      ?.getAttribute('data-mood') as MoodId | null) ?? null
  );
}

function getLivePortfolioPageAccount(): string | null {
  if (typeof document === 'undefined') {
    return null;
  }

  return (
    document
      .querySelector(PORTFOLIO_PAGE_ACCOUNT_SELECTOR)
      ?.getAttribute('data-page-account')
      ?.trim() || null
  );
}

function readPortfolioMoodStyle(): CSSProperties | undefined {
  if (typeof document === 'undefined') {
    return undefined;
  }

  const frame = document.querySelector(PORTFOLIO_FRAME_SELECTOR);
  if (!frame) {
    return undefined;
  }

  const computed = getComputedStyle(frame);
  const vars: Record<string, string> = {};
  const frameBg = computed.getPropertyValue('--bg').trim();

  for (const name of MOOD_CSS_VARS) {
    const value = computed.getPropertyValue(name).trim();
    if (!value) continue;
    vars[name] =
      name === '--mood-bg' ? resolveCopiedMoodBg(value, frameBg) : value;
  }

  if (getPortfolioMoodId() === 'glass') {
    vars['--account-editor-avatar-ring'] = computed
      .getPropertyValue('--bg')
      .trim();

    const osLayer = document.querySelector('.portfolio-os-layer[data-mood]');
    if (osLayer) {
      const summonGrip = getComputedStyle(osLayer)
        .getPropertyValue('--glass-summon-grip')
        .trim();
      if (summonGrip) {
        vars['--glass-summon-grip'] = summonGrip;
      }
    }
  }

  return Object.keys(vars).length > 0 ? (vars as CSSProperties) : undefined;
}

function readPortfolioMoodSnapshot(): PortfolioMoodVarsSnapshot {
  const moodId = getPortfolioMoodId();
  const style = readPortfolioMoodStyle();
  const styleKey = style ? JSON.stringify(style) : '';
  const key = `${moodId ?? ''}|${styleKey}`;

  if (key === cachedSnapshotKey) {
    return cachedSnapshot;
  }

  cachedSnapshotKey = key;
  cachedSnapshot = { moodId, style };
  return cachedSnapshot;
}

function subscribePortfolioMood(onStoreChange: () => void) {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const observer = new MutationObserver(onStoreChange);
  observer.observe(document.documentElement, {
    subtree: true,
    attributes: true,
    attributeFilter: [
      'data-mood',
      'data-page-account',
      'data-theme',
      'style',
      'class',
    ],
    childList: true,
  });

  return () => observer.disconnect();
}

/** Live `data-page-account` from `.portfolio-frame` — own-page mood without a prop. */
export function useLivePortfolioPageAccount(
  enabled = true
): string | undefined {
  const getSnapshot = useCallback(() => {
    if (!enabled) return undefined;
    return getLivePortfolioPageAccount() ?? undefined;
  }, [enabled]);

  return useSyncExternalStore(
    subscribePortfolioMood,
    getSnapshot,
    () => undefined
  );
}

/** Live mood tint from the open portfolio face — any visitor (for overlays). */
export function useLivePortfolioMoodVars(
  enabled: boolean
): PortfolioMoodVarsSnapshot {
  const getSnapshot = useCallback(() => {
    if (!enabled) {
      return DISABLED_SNAPSHOT;
    }

    return readPortfolioMoodSnapshot();
  }, [enabled]);

  return useSyncExternalStore(
    subscribePortfolioMood,
    getSnapshot,
    () => DISABLED_SNAPSHOT
  );
}

/** Mood tint from the live portfolio shell — for editor parity when editing on-page. */
export function usePortfolioMoodVars(
  pageAccountId: string | undefined,
  walletAccountId: string,
  enabled: boolean
): PortfolioMoodVarsSnapshot {
  const shouldRead =
    enabled &&
    Boolean(pageAccountId) &&
    Boolean(walletAccountId) &&
    accountIdsEqual(pageAccountId!, walletAccountId);

  const getSnapshot = useCallback(() => {
    if (!shouldRead) {
      return DISABLED_SNAPSHOT;
    }

    return readPortfolioMoodSnapshot();
  }, [shouldRead]);

  return useSyncExternalStore(
    subscribePortfolioMood,
    getSnapshot,
    () => DISABLED_SNAPSHOT
  );
}
