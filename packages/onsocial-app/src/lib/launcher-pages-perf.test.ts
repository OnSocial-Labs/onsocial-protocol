import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  consumePendingAvatarMorph,
  hasOsPageEnterSettled,
  hasProfilePlaceCoverEntered,
  markOsPageEnterReady,
  morphTargetAvatarFromRect,
  noteProfilePlaceCoverEntered,
  resetOsPageEnterForTests,
} from '@/lib/os-page-enter';

const appSrc = join(dirname(fileURLToPath(import.meta.url)), '..');

function read(rel: string): string {
  return readFileSync(join(appSrc, rel), 'utf8');
}

describe('Build Order #5 launcher pages performance contracts', () => {
  afterEach(() => {
    resetOsPageEnterForTests();
    vi.restoreAllMocks();
  });

  it('R1: PersonPeek reuses public-profile-face-seed and preloads Visit page on press intent', () => {
    const host = read('components/profile/person-peek-host.tsx');
    const sheet = read('components/profile/person-peek-sheet.tsx');

    expect(host).toContain('peekPublicProfileFace');
    expect(host).toContain('faceSeedCoversPeek');
    expect(sheet).toContain('peekPublicProfileFace');
    expect(sheet).toContain('needsAuthorWarm');
    expect(sheet).toContain('src={resolvedAvatarUrl}');
    expect(sheet).toContain('onPressIntent');
    expect(sheet).toContain('prefetchProfilePlace(accountId)');
    expect(sheet).toContain('capturePendingAvatarMorph');
  });

  it('R2: IntentPrefetchHost gates touch profile prefetch on onPressIntent and scopes MutationObserver', () => {
    const host = read('components/providers/intent-prefetch-host.tsx');
    const touchStartIndex = host.indexOf('const onTouchStart');
    const pressIntentIndex = host.indexOf('onPressIntent(event', touchStartIndex);
    const nonTouchBranch = host.slice(touchStartIndex, pressIntentIndex);
    const touchCallback = host.slice(
      pressIntentIndex,
      host.indexOf('const onFocusIn', pressIntentIndex)
    );

    expect(nonTouchBranch).toContain("if (event.pointerType !== 'touch')");
    expect(touchCallback).toContain('prefetchProfilePlaceHref(href)');
    expect(host).toContain('peekPublicProfileFace(accountId)?.pinsKnown');
    expect(host).toContain("node.matches('a[href^=\"/@\"]')");

    // Non-anchor launcher rows also wire press-intent preloading.
    expect(read('features/notifications/notification-activity-rows.tsx')).toContain(
      'onPressIntent'
    );
    expect(read('features/messages/messages-views.tsx')).toContain(
      'onPressIntent'
    );
    expect(read('components/launcher-home/launcher-mine-card.tsx')).toContain(
      'onPressIntent'
    );
    expect(read('features/protocol/daos-index-panel.tsx')).toContain(
      'seedPublicProfileFace'
    );
  });

  it('R3: council marks travel with the profile face only, not feed/list fan-out', () => {
    const trailing = read('features/protocol/protocol-name-trailing.tsx');
    const identity = read('components/portfolio/portfolio-identity.tsx');
    const homeSsr = read('lib/load-home-feed-page.ts');
    const homeClient = read('features/home/home-feed-page-client.ts');

    expect(trailing).toContain('softFill = false');
    expect(identity).toMatch(
      /<ProtocolNameTrailing[\s\S]*?accountId=\{accountId\}[\s\S]*?softFill/
    );
    expect(homeSsr).not.toContain('resolveDaoMembershipsForAccounts');
    expect(homeClient).not.toContain('fetchDaoRolesPage');
  });

  it('R4: remaining minor avatar lists wire priority', () => {
    const listsWithPriority = [
      'components/discovery/discovery-party-stack.tsx',
      'features/guilds/guild-facepile.tsx',
      'features/notifications/activity-stand-group-sheet.tsx',
      'features/scarces/collection-door-staff-manager.tsx',
      'components/wallet/mute-block-lists-sheet.tsx',
      'components/wallet/account-delegates-sheet.tsx',
      'features/scarces/scarce-royalty-split-sheet.tsx',
      'features/tokens/app-thank-token-sheet.tsx',
      'features/home/thread-catch-up-panel.tsx',
    ];
    for (const rel of listsWithPriority) {
      const source = read(rel);
      expect(source, rel).toMatch(/priority=|avatarPriority=/);
    }
  });

  it('R5: one shared OsPageEnter covers (app) and [accountId] with transform-free dock ancestors, inner content focus-in, and silent cover handoff', () => {
    expect(read('app/(app)/template.tsx')).toContain('<OsPageEnter>');
    expect(read('components/account/account-layout-client.tsx')).toContain(
      '<OsPageEnter remountOnPathname={false}>'
    );
    expect(read('components/app/os-page-enter.tsx')).toContain(
      '!hasOsPageEnterSettled()'
    );
    expect(read('components/providers/app-providers.tsx')).toContain(
      '<OsPageEnterHost />'
    );
    const css = read('app/globals.css');
    expect(css).toContain('@keyframes os-content-focus-in');
    const focusIn = css.slice(
      css.indexOf('@keyframes os-content-focus-in'),
      css.indexOf('@keyframes os-content-focus-in') + 180
    );
    expect(focusIn).toContain('opacity: 0.85');
    expect(focusIn).toContain('transform: scale(0.96)');
    expect(focusIn).toContain('opacity: 1');
    expect(focusIn).toContain('transform: scale(1)');
    expect(css).toContain('--os-motion-focus-in: 320ms');
    expect(css).toContain('animation: glass-sheet-appear var(--os-motion-appear');
    expect(css).toContain(
      'animation: os-content-focus-in var(--os-motion-focus-in'
    );
    expect(css).not.toContain(
      'animation: os-content-focus-in var(--os-motion-appear'
    );
    expect(css).toContain(
      "> .os-app-screen-column:not(\n      :has(> .os-app-screen-body > [aria-busy='true'])\n    )"
    );
    expect(css).not.toMatch(/\.os-app-screen-body:has\(/);
    expect(css).toContain('.portfolio-frame\n    > .portfolio-page');
    expect(css).not.toContain('@keyframes os-page-expand-in');
    expect(css).toContain(
      'html[data-profile-place-open] .os-page-enter .portfolio-frame'
    );

    expect(hasOsPageEnterSettled()).toBe(false);
    markOsPageEnterReady();
    expect(hasOsPageEnterSettled()).toBe(true);

    noteProfilePlaceCoverEntered('Alice.Near');
    expect(hasProfilePlaceCoverEntered('/@alice.near')).toBe(true);
    // Non-destructive across parallel route slots mounting for the same account.
    expect(hasProfilePlaceCoverEntered('/@alice.near')).toBe(true);
    // Clears when navigating to a non-profile route.
    expect(hasProfilePlaceCoverEntered('/home')).toBe(false);
    expect(hasProfilePlaceCoverEntered('/@alice.near')).toBe(false);
    expect(consumePendingAvatarMorph('/@alice.near')).toBeNull();

    // Avatar FLIP uses unscaled offsetWidth/offsetHeight so inner focus-in scale never skews it.
    const animateMock = vi.fn(() => ({ cancel: vi.fn() }));
    const fakeAvatar = {
      offsetWidth: 96,
      offsetHeight: 96,
      getBoundingClientRect: () => ({
        left: 100,
        top: 80,
        width: 94.56,
        height: 94.56,
      }),
      animate: animateMock,
    } as unknown as HTMLElement;
    morphTargetAvatarFromRect(fakeAvatar, {
      left: 20,
      top: 40,
      width: 48,
      height: 48,
    });
    expect(animateMock).toHaveBeenCalledTimes(1);
    const keyframes = (
      animateMock.mock.calls[0] as unknown as [Array<{ transform: string }>]
    )[0];
    expect(keyframes[0]?.transform).toContain('scale(0.5, 0.5)');
  });

  it('R6 & R7: launcher caches + root metadata fetches use createAppCache and passkey lock avoids duplicate h1', () => {
    for (const rel of [
      'lib/launcher-mine-session.ts',
      'lib/launcher-latest-session.ts',
      'lib/activity-inbox-session.ts',
      'lib/launcher-home-scroll.ts',
      'hooks/use-social-token-icon.ts',
    ]) {
      expect(read(rel), rel).toContain('createAppCache');
    }
    expect(read('lib/rally-season.ts')).toContain('rallyRegistryCache.load(');
    expect(read('components/app-passkey-lock-gate.tsx')).toContain(
      '<h2 id="app-passkey-lock-title"'
    );
    expect(read('components/app-passkey-lock-gate.tsx')).not.toContain(
      '<h1 id="app-passkey-lock-title"'
    );
  });
});
