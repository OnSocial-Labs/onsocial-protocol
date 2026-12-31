import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../app/globals.css'), 'utf8');
const messagesCss = readFileSync(
  join(here, '../features/messages/messages.css'),
  'utf8'
);
const skeletonTs = readFileSync(
  join(here, '../components/wallet/profile-editor-loading-skeleton.tsx'),
  'utf8'
);

describe('stroke icon mute', () => {
  it('keeps the swipe reply arrow on glyph opacity', () => {
    expect(messagesCss).toMatch(
      /\.messages-bubble-swipe-hint svg \{[^}]*opacity: 0\.55;/
    );
  });

  it('mutes editor, sites, and Add link globes with solid ink and opacity', () => {
    expect(globalsCss).toMatch(
      /\.os-account-field-leading > \.portfolio-link-icon,[\s\S]*?opacity: 0\.55;/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-sites-mark > \.portfolio-link-icon,/
    );
    expect(globalsCss).toMatch(
      /\.os-choice-sheet-leading > \.portfolio-link-icon,/
    );
    expect(globalsCss).toContain(
      '.account-editor-sheet-form .os-account-field-leading {\n    /* Opaque ink — mute on the glyph (see unlayered link-editor rules). */\n    color: rgb(var(--fg-rgb));'
    );
  });

  it('mutes Market clear, Home plus and chevrons, repost marks, and collage arrows', () => {
    expect(globalsCss).toMatch(
      /\.market-creator-filter-clear > \.mage-stroke-icon,[\s\S]*?opacity: 0\.6;/
    );
    expect(globalsCss).toMatch(
      /\.home-feed-chip-add > \.home-feed-chip-add-icon,[\s\S]*?opacity: 0\.55;/
    );
    expect(globalsCss).toMatch(
      /\.home-feed-new-posts-chevron \{\s*color: rgb\(var\(--fg-rgb\)\);\s*opacity: 0\.72;/
    );
    expect(globalsCss).toMatch(
      /\.home-feed-pull-chevron \{\s*color: rgb\(var\(--fg-rgb\)\);\s*opacity: 0\.42;/
    );
    expect(globalsCss).toMatch(
      /\.post-card-repost-line > \.post-card-repost-line-icon \{\s*color: rgb\(var\(--fg-rgb\)\);\s*opacity: 0\.42;/
    );
    expect(globalsCss).toMatch(
      /\.post-quotes-repost-row-icon \{\s*color: rgb\(var\(--fg-rgb\)\);\s*opacity: 0\.35;/
    );
    expect(globalsCss).toMatch(
      /\.thread-replies-sort-chevron,\s*\.thread-view-quotes-chevron \{\s*color: rgb\(var\(--fg-rgb\)\);\s*opacity: 0\.55;/
    );
    expect(globalsCss).toMatch(
      /\.drop-collage-arrow > \.mage-stroke-icon,[\s\S]*?opacity: 0\.92;/
    );
  });

  it('keeps Joined and facts arrows on solid ink without forcing mood opacity 1', () => {
    expect(globalsCss).toMatch(
      /\.page-drawer-joined-arrow \{\s*width: 0\.5rem;\s*height: 0\.5rem;\s*\/\* Opaque ink — rest mute is ProtocolMotionArrow opacity-40\. \*\/\s*color: rgb\(var\(--fg-rgb\)\);/
    );
    expect(globalsCss).toMatch(
      /\.page-joined-fact-arrow \{[\s\S]*?color: rgb\(var\(--fg-rgb\)\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-joined-arrow,\s*\.page-joined-fact-arrow \{\s*color: rgb\(var\(--fg-rgb\)\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='noir'\] \.page-drawer-joined-arrow \{\s*color: rgb\(var\(--fg-rgb\)\);/
    );
    expect(globalsCss).not.toMatch(
      /\.page-drawer-panel\[data-mood='(?:noir|creative|celebration|build|journal)'\] \.page-drawer-joined-arrow \{[^}]*opacity: 1;/
    );
  });

  it('keeps the editor skeleton slot while the shimmer still paints it', () => {
    expect(skeletonTs).toContain('account-editor-link-icon-slot');
    expect(globalsCss).toContain('.account-editor-link-icon-slot {');
  });
});
