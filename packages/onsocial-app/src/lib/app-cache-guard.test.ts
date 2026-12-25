import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '..');

/**
 * Module-level maps that are not caches. A new cache uses `createAppCache`
 * (`app-ux-contract.mdc`, Memory). Add a line here only for in-flight
 * dedupe, drafts, viewer state cleared in `resetViewerScopedClientState`,
 * or a constant — with the reason.
 */
const NOT_CACHES: Record<string, string> = {
  'components/portfolio/page-drawer-collection.tsx:EMPTY_CREATOR_FACES':
    'constant',
  'features/boost/boost-position.ts:boostReadInflight': 'in-flight dedupe',
  'features/home/feed-read-reveal.ts:revealListeners': 'listeners',
  'features/market/owned-token-hide.ts:hiddenByOwner':
    'viewer hides until confirm',
  'features/protocol/protocol-proposal-ledger.ts:confirmedProposals':
    'confirm ledger',
  'features/scarces/collection-pass-deep-link.ts:passDeepLinkDropTimers':
    'timers',
  'features/scarces/collection-pass-deep-link.ts:passDeepLinkIntent':
    'one-shot intent',
  'features/scarces/collections-data.ts:collectionReadsInFlight':
    'in-flight dedupe',
  'features/scarces/use-scarce-transfer-copies.ts:inflight': 'in-flight dedupe',
  'lib/account-key-posture.ts:signedCurveByAccount': 'signed-in accounts',
  'lib/app-gateway-auth.ts:silentAuthPromises': 'in-flight dedupe',
  'lib/app-gateway-auth.ts:walletAuthPromises': 'in-flight dedupe',
  'lib/app-social-session.ts:lifecycleInflight': 'in-flight dedupe',
  'lib/browser-storage.ts:memoryLocal': 'storage fallback',
  'lib/browser-storage.ts:memorySession': 'storage fallback',
  'lib/composer-thread-draft.ts:memoryFiles': 'drafts',
  'lib/composer-thread-draft.ts:storedBeats': 'drafts',
  'lib/guild-membership-action-pending.ts:pendingByKey': 'pending actions',
  'lib/near-query-dedupe.ts:inflight': 'in-flight dedupe',
  'lib/os-write-dock-draft.ts:drafts': 'drafts',
  'lib/os-write-dock-draft.ts:storedTexts': 'drafts',
  'lib/post-engagement-global.ts:globalRows': 'viewer state',
  'lib/public-read-fetch-dedupe.ts:inflight': 'in-flight dedupe',
  'lib/scarce-collection-saves-global.ts:overrides': 'viewer state',
  'lib/viewer-block-global.ts:globalOutgoingLedger': 'viewer state',
  'lib/viewer-endorsement-global.ts:globalLedger': 'viewer state',
  'lib/viewer-mute-global.ts:globalLedger': 'viewer state',
  'lib/viewer-standing-global.ts:globalLedger': 'viewer state',
};

const MODULE_MAP = /^(?:export )?(?:const|let) (\w+)(?:: [^=]+)? = new Map\b/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    if (!/\.tsx?$/.test(entry.name) || /\.test\.tsx?$/.test(entry.name)) {
      return [];
    }
    return [full];
  });
}

function moduleMaps(): string[] {
  const found: string[] = [];
  for (const file of sourceFiles(SRC)) {
    const path = relative(SRC, file).split(sep).join('/');
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const name = MODULE_MAP.exec(line)?.[1];
      if (name) found.push(`${path}:${name}`);
    }
  }
  return found.sort();
}

describe('module-level caches', () => {
  it('uses createAppCache instead of a new module Map', () => {
    const found = moduleMaps();
    expect(found.filter((key) => !(key in NOT_CACHES))).toEqual([]);
    expect(
      Object.keys(NOT_CACHES).filter((key) => !found.includes(key))
    ).toEqual([]);
  });
});
