import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  parsePostContentLabels,
  resolveSensitiveGateMode,
  safeModePeekText,
} from '@/lib/post-content-labels';
import { toProfilePostPeek } from '@/lib/fetch-profile-peeks';
import type { PostRow } from '@onsocial/sdk';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../app/globals.css'), 'utf8');
const gateSource = readFileSync(
  join(here, '../features/home/post-sensitive-gate.tsx'),
  'utf8'
);
const postCardSource = readFileSync(
  join(here, '../features/home/post-card.tsx'),
  'utf8'
);

/**
 * Inventory of Safe mode surfaces — keep in sync when adding post previews.
 * Pure assertions; UI wiring is covered by feature write/parse tests.
 */
describe('safe mode surface inventory', () => {
  const labeled: PostRow = {
    accountId: 'alice.testnet',
    postId: '9',
    value: JSON.stringify({
      v: 1,
      text: 'secret body',
      contentWarning: 'Spoilers',
      nsfw: true,
    }),
    blockHeight: 1,
    blockTimestamp: 1,
  };

  it('feed/detail gate: NSFW + media → blur; text NSFW / spoiler → hide', () => {
    const both = parsePostContentLabels(labeled.value);
    expect(resolveSensitiveGateMode(both, true, false, true)).toBe('blur');
    expect(resolveSensitiveGateMode(both, true, false, false)).toBe('hide');
    expect(
      resolveSensitiveGateMode({ contentWarning: 'Ending' }, true, false)
    ).toBe('hide');
  });

  it('quote inset / reply target: text NSFW hides; media NSFW blurs', () => {
    const spoiler = { contentWarning: 'Spoiler' };
    expect(resolveSensitiveGateMode(spoiler, true, false)).toBe('hide');
    expect(resolveSensitiveGateMode({ nsfw: true }, true, false)).toBe('hide');
    expect(resolveSensitiveGateMode({ nsfw: true }, true, false, true)).toBe(
      'blur'
    );
  });

  it('gate passes hasVisualMedia into mode resolve', () => {
    expect(gateSource).toContain('hasVisualMedia');
    expect(gateSource).toMatch(
      /resolveSensitiveGateMode\(\s*labels,\s*safeMode,\s*revealed,\s*hasVisualMedia/
    );
  });

  it('profile peeks: redacts body under Safe mode via labels on peek', () => {
    const peek = toProfilePostPeek(labeled);
    expect(peek.nsfw).toBe(true);
    expect(peek.contentWarning).toBe('Spoilers');
    expect(
      safeModePeekText(peek.text, peek, true)
    ).toBe('Spoilers');
    expect(safeModePeekText(peek.text, peek, false)).toBe('secret body');
  });

  it('launcher peeks: excerpt formatter + guild/discover resolve pass safeMode', () => {
    const display = readFileSync(join(here, 'post-display.ts'), 'utf8');
    const launcher = readFileSync(join(here, 'launcher-post-peek.ts'), 'utf8');
    const guilds = readFileSync(
      join(here, '../features/guilds/guilds-latest-posts-panel.tsx'),
      'utf8'
    );
    const discover = readFileSync(
      join(here, '../features/discover/discover-moving-peeks.tsx'),
      'utf8'
    );
    expect(display).toContain('options?.safeMode');
    expect(display).toContain('sensitiveGateLabel');
    expect(launcher).toMatch(/safeMode\s*=\s*false/);
    expect(launcher).toContain('excerptForPost(peek, safeMode)');
    expect(guilds).toContain('useViewerSafeMode');
    expect(guilds).toContain('safeMode,');
    expect(discover).toContain('useViewerSafeMode');
    expect(discover).toContain('safeMode,');
  });

  it('openable cards allowlist Show / conceal so hit is not stolen by post-card-hit', () => {
    const openableBlock = globalsCss.match(
      /\.post-card--openable \.post-card-repost-line[\s\S]*?\{\s*pointer-events:\s*auto;\s*\}/
    )?.[0];
    expect(openableBlock).toBeTruthy();
    expect(openableBlock).toContain('.post-sensitive-gate');
    expect(openableBlock).toContain('.post-sensitive-blur');
    expect(openableBlock).toContain('.post-sensitive-badges');
    expect(openableBlock).toContain('.post-sensitive-conceal');
    expect(openableBlock).toContain('.standing-action');
    expect(openableBlock).toContain('.post-identity-trailing');
    // Body must stay click-through — do not allowlist the whole content wrap.
    expect(openableBlock).not.toContain('.post-sensitive-content');
    expect(gateSource).toContain('OsChipAction');
    expect(gateSource).toContain('EyeOffIcon');
    expect(gateSource).toContain('aria-label="Show content"');
    expect(gateSource).toContain('ariaLabel="Hide content"');
    expect(gateSource).toMatch(
      /className="post-sensitive-content"\s*>\s*<div\s+className="post-sensitive-badges"/
    );
    expect(gateSource).not.toMatch(
      /className="post-sensitive-content"\s+onClick/
    );
  });

  it('hide interstitial is label + chip, not a bordered feature card', () => {
    expect(globalsCss).toMatch(
      /\.post-sensitive-gate\s*\{[^}]*align-items:\s*flex-start/
    );
    expect(globalsCss).not.toMatch(
      /\.post-sensitive-gate\s*\{[^}]*border:\s*1px solid/
    );
    expect(globalsCss).not.toContain('post-sensitive-gate-reveal');
  });

  it('media-face reply embeds count only visuals mounted in the gate', () => {
    expect(postCardSource).toMatch(
      /hasVisualMedia=\{\s*!hideMedia\s*&&/
    );
    expect(postCardSource).not.toMatch(
      /hasVisualMedia=\{[^}]*scarceArtSeat/
    );
  });

  it('write-dock reply preview redacts under Safe mode', () => {
    const dock = readFileSync(join(here, 'os-write-dock.ts'), 'utf8');
    expect(dock).toContain('safeModePeekText');
    expect(dock).toMatch(
      /writeDockReplyPreview\([\s\S]*safeMode\s*=\s*false/
    );
  });

  it('revealed labels keep post-card byline→body rhythm', () => {
    expect(globalsCss).toMatch(
      /\.post-sensitive-content\s*\{[^}]*gap:\s*0\.12rem/
    );
    expect(globalsCss).toMatch(
      /\.post-sensitive-badges\s*\{[^}]*gap:\s*var\(--os-app-chrome-chip-gap/
    );
  });

  it('conceal eye matches stamp chips and beats dock icon-hit mins', () => {
    // Must sit unlayered next to `.home-feed-sort-btn` — @layer loses to glass-sheet.
    const sortIdx = globalsCss.indexOf('.home-feed-sort-btn.glass-sheet-icon-action');
    const concealIdx = globalsCss.indexOf(
      '.post-sensitive-badges .post-sensitive-conceal.glass-sheet-icon-action'
    );
    expect(sortIdx).toBeGreaterThan(-1);
    expect(concealIdx).toBeGreaterThan(sortIdx);
    expect(concealIdx).toBeLessThan(globalsCss.indexOf('@layer components'));
    const conceal = globalsCss.slice(concealIdx, concealIdx + 500);
    expect(conceal).toContain('min-width:');
    expect(conceal).toContain('min-height:');
    expect(conceal).toContain('--os-stamp-size');
    expect(conceal).not.toContain('--os-icon-hit');
  });
});
