import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const aheadSrc = readFileSync(join(here, 'postcard-back-ahead.ts'), 'utf8');
const flip = readFileSync(join(here, 'postcard-flip.tsx'), 'utf8');
const face = readFileSync(join(here, 'held-postcard-face.tsx'), 'utf8');
const panel = readFileSync(join(here, 'collection-page-panel.tsx'), 'utf8');
const holding = readFileSync(
  join(here, '../collectibles/collectibles-holding-row.tsx'),
  'utf8'
);
const follow = readFileSync(
  join(here, '../collectibles/held-edition-follow.tsx'),
  'utf8'
);
const editions = readFileSync(
  join(here, '../collectibles/held-editions-sheet.tsx'),
  'utf8'
);

const tokenHistory = vi.fn(async (tokenId: string) => [
  {
    id: `receipt-1-SCARCE_UPDATE-transfer-${tokenId}`,
    eventType: 'SCARCE_UPDATE',
    operation: 'transfer',
    author: 'maya.near',
    blockHeight: 12,
    blockTimestamp: 1_720_000_000_000,
    tokenId,
    memo: 'Wish you were here',
    extraData: JSON.stringify({
      old_owner_id: 'maya.near',
      sender_id: 'maya.near',
      token_id: tokenId,
      memo: 'Wish you were here',
    }),
  },
]);

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      scarces: {
        tokenHistory: (tokenId: string) => tokenHistory(tokenId),
      },
    },
  }),
}));

describe('Postcard back ahead', () => {
  it('exposes peek + prefetch like show-pass-ahead', () => {
    expect(aheadSrc).toContain('export function peekPostcardBack');
    expect(aheadSrc).toContain('export function prefetchPostcardBack');
    expect(aheadSrc).toContain('export function clearPostcardBackAhead');
    expect(aheadSrc).toContain('const POSTCARD_BACK_AHEAD_LIMIT = 48');
    expect(aheadSrc).toContain('createAppCache');
    expect(aheadSrc).toContain('postcardBackFromHistory');
    expect(aheadSrc).toContain('export function retryPostcardBack');
    expect(aheadSrc).not.toMatch(
      /catch \(\) => \{\s*const back: PostcardBack = \{ kind: 'unavailable' \};\s*rememberLru/
    );
  });

  it('opens from peek and warms from the holding, the editions follow, the face, and the drop', () => {
    expect(flip).toContain('peekPostcardBack');
    expect(flip).toContain('prefetchPostcardBack');
    expect(flip).toContain('formatWritingShelfTimestamp');
    expect(flip).toContain('retryPostcardBack');
    expect(flip).toContain('DiscoveryPartyStack');
    expect(flip).toContain('lead={false}');
    expect(flip).toContain('handle={false}');
    expect(flip).not.toContain('postcard-flip-sender');
    const css = readFileSync(join(here, '../../app/globals.css'), 'utf8');
    expect(css).not.toContain('.postcard-flip-sender');
    expect(css).toContain('.drops-discovery-party--name');
    expect(css).toContain(
      '.postcard-flip-meta .drops-discovery-party:focus-visible'
    );
    expect(flip).not.toContain('postcard-flip-cue');
    expect(flip).not.toContain('RepeatIcon');
    expect(css).not.toContain('.postcard-flip-cue');
    expect(face).not.toContain('keepDock');
    expect(css).toContain('--os-keep-dock-face-z');
    expect(face).toContain('Show back');
    expect(face).toContain('Show front');
    expect(face).toContain('OsRowAction');
    expect(face).toContain('os-header-commit');
    expect(face).toContain('lastFlippedRef');
    expect(face).toContain(
      '.held-postcard-face .os-app-screen-actions .os-sheet-action'
    );
    expect(face).not.toContain('held-postcard-turn');
    expect(flip).not.toContain('aria-pressed');
    expect(flip).not.toContain('postcard-flip-turn');
    expect(flip).not.toContain('postcard-flip-toggle');
    expect(css).not.toContain('.held-postcard-turn');
    expect(css).toContain("data-postcard-return-cover='drop'");
    expect(css).toContain(
      "html[data-postcard-return-cover='drop'] .collection-drop-screen"
    );
    expect(css).toContain(
      "html[data-postcard-return-cover='drop'] .collectibles-screen"
    );
    expect(css).toContain(
      'html[data-postcard-return-cover] .held-postcard-face'
    );
    expect(face).toContain('leaveToProfile(href)');
    const layer = readFileSync(
      join(here, '../home/post-thread-layer.tsx'),
      'utf8'
    );
    expect(layer).toContain('occupyingHopBackSteps');
    expect(layer).toContain('mediaFaceHistoryClaimCount');
    const providers = readFileSync(
      join(here, '../../components/providers/app-providers.tsx'),
      'utf8'
    );
    expect(providers).toContain('<HeldPostcardReturnCover />');
    const stageAt = css.indexOf('.held-postcard-face-stage {');
    const stageEnd = css.indexOf(
      '.held-postcard-face-stack:has(.held-postcard-face-nav)'
    );
    expect(stageAt).toBeGreaterThan(-1);
    expect(stageEnd).toBeGreaterThan(stageAt);
    expect(css.slice(stageAt, stageEnd)).not.toContain('background:');
    expect(css).toContain('.postcard-flip-front .postcard-flip-face-clip');
    expect(css).toContain('background: rgb(var(--fg-rgb) / 0.08);');
    expect(flip).not.toContain('formatPostTimestamp');
    expect(face).not.toContain('DropArtOverlay');
    expect(face).not.toContain('View full cover of');
    expect(face).toContain('prefetchPostcardBack');
    expect(face).toContain('rememberHeldPostcardReturn');
    expect(face).toContain('armHeldPostcardReturn');
    expect(face).toContain('useRememberOsFaceLeaveOrigin');
    expect(face).toContain('rememberFaceLeaveOrigin(pathname)');
    expect(face).not.toContain('rememberFaceLeaveOrigin(path)');
    const rememberAt = face.indexOf('rememberHeldPostcardReturn(');
    const leaveAt = face.indexOf('leaveToProfile(href)');
    expect(rememberAt).toBeGreaterThan(-1);
    expect(leaveAt).toBeGreaterThan(-1);
    expect(rememberAt).toBeLessThan(leaveAt);
    expect(face).toContain(
      '.held-postcard-face .postcard-flip-meta a.drops-discovery-party'
    );
    expect(face).toContain('yielded={facesYielded && profileFaceOnScreen}');
    expect(face).toContain('rememberPostcardOpener');
    expect(face).toContain('focusPostcardOpener');
    expect(face).toContain(
      'queueMicrotask(() => focusPostcardOpener(tokenId))'
    );
    expect(face).not.toContain('restorePostcardOpener');
    expect(face).toContain('heldPostcardReturnPending');
    expect(face).toContain('face.contains(document.activeElement)');
    expect(face).toContain('requestAnimationFrame(focusSender)');
    expect(face).toContain('focusPostcardOpener(tokenId)');
    expect(face).toContain('restoreWhenDropSettles');
    expect(face).toContain('key={`${tokenId}:${startFace}`}');
    expect(flip).not.toContain('setFlipped(startFace');
    expect(face).not.toContain(
      'useLayoutEffect(() => {\n    if (!open || startFace'
    );
    expect(face).toContain('host.scrollTop = 0');
    expect(holding).toContain('prefetchPostcardBack');
    expect(follow).toContain('prefetchPostcardBack');
    expect(follow).toContain(
      'Warm postcard notes while the edition list is open'
    );
    expect(editions).toContain("useState<\n    'front' | 'back'\n  >('front')");
    expect(editions).toContain("setPostcardResumeFace('front')");
    expect(panel).toContain('prefetchPostcardBack');
  });

  it('shares one load between the card on screen and the tap', async () => {
    const { clearPostcardBackAhead, peekPostcardBack, prefetchPostcardBack } =
      await import('@/features/scarces/postcard-back-ahead');

    clearPostcardBackAhead();
    tokenHistory.mockClear();
    const [a, b] = await Promise.all([
      prefetchPostcardBack('postcard-note:1'),
      prefetchPostcardBack('postcard-note:1'),
    ]);
    expect(tokenHistory).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(peekPostcardBack('postcard-note:1')).toEqual({
      kind: 'note',
      memo: 'Wish you were here',
      senderId: 'maya.near',
      sentAtMs: 1_720_000_000_000,
    });
    clearPostcardBackAhead();
  });

  it('keeps only 48 copies warm (show-pass LRU band)', async () => {
    const { clearPostcardBackAhead, peekPostcardBack, prefetchPostcardBack } =
      await import('@/features/scarces/postcard-back-ahead');

    clearPostcardBackAhead();
    for (let i = 0; i < 49; i += 1) {
      await prefetchPostcardBack(`postcard:${i}`);
    }
    expect(peekPostcardBack('postcard:0')).toBeNull();
    expect(peekPostcardBack('postcard:48')).toEqual({
      kind: 'note',
      memo: 'Wish you were here',
      senderId: 'maya.near',
      sentAtMs: 1_720_000_000_000,
    });
    clearPostcardBackAhead();
  });

  it('does not cache a failed note load', async () => {
    const { clearPostcardBackAhead, peekPostcardBack, prefetchPostcardBack } =
      await import('@/features/scarces/postcard-back-ahead');

    clearPostcardBackAhead();
    tokenHistory.mockRejectedValueOnce(new Error('offline'));
    await expect(prefetchPostcardBack('postcard-fail:1')).resolves.toEqual({
      kind: 'unavailable',
    });
    expect(peekPostcardBack('postcard-fail:1')).toBeNull();
    tokenHistory.mockClear();
    await prefetchPostcardBack('postcard-fail:1');
    expect(tokenHistory).toHaveBeenCalledTimes(1);
    clearPostcardBackAhead();
  });
});

afterEach(async () => {
  const { clearPostcardBackAhead } = await import(
    '@/features/scarces/postcard-back-ahead'
  );
  clearPostcardBackAhead();
}, 60_000);
