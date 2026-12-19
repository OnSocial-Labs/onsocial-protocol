import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');
const surfaceCss = readFileSync(
  join(here, '../../../../onsocial-ui/os-surface-interactive.css'),
  'utf8'
);
const gestureHeaderCss = readFileSync(
  join(here, '../../../../onsocial-ui/os-gesture-sheet-header.css'),
  'utf8'
);
const gestureSheetTs = readFileSync(
  join(here, '../../../../onsocial-ui/src/os-gesture-sheet.tsx'),
  'utf8'
);
const buySheetTs = readFileSync(
  join(here, '../../features/scarces/scarce-buy-sheet.tsx'),
  'utf8'
);
const aboutSheetTs = readFileSync(
  join(here, '../../features/scarces/scarce-about-sheet.tsx'),
  'utf8'
);
const listingFactsTs = readFileSync(
  join(here, '../../features/scarces/scarce-listing-facts-sheet.tsx'),
  'utf8'
);
const resolveTs = readFileSync(join(here, 'resolve.ts'), 'utf8');

describe('mood chrome map', () => {
  it('defines --mood-ink for identity chrome, not row hover tint', () => {
    expect(globalsCss).toContain(
      '--mood-ink: var(--mood-accent-chrome, var(--mood-accent));'
    );
    expect(globalsCss).toContain(
      '--os-surface-row-hover: rgb(var(--fg-rgb) / 0.03);'
    );
    expect(globalsCss).toMatch(
      /Mood content lists — neutral hover, no background transition/
    );
    expect(globalsCss).not.toContain('--os-content-frost-hover:');
    expect(globalsCss).not.toContain('--os-mood-hover-fill:');
    expect(globalsCss).not.toContain('--post-frost-a');
    expect(globalsCss).toMatch(
      /\.post-card--openable:hover[\s\S]*?rgb\(var\(--fg-rgb\) \/ 0\.03\)/
    );
    expect(globalsCss).toMatch(
      /Wallet drawer — protocol grey hover on every in-card control/
    );
    expect(globalsCss).toMatch(
      /\.account-drawer-panel[\s\S]*?\.account-card[\s\S]*?account-shortcut-dock/
    );
    expect(resolveTs).not.toContain("'--mood-ink'");
  });

  it('remaps selected chips to reputation; ready stays protocol green', () => {
    expect(globalsCss).toContain(
      '--os-chip-selected-ink: var(--signal-reputation);'
    );
    expect(surfaceCss).toContain('color: var(--os-chip-selected-ink);');
    expect(surfaceCss).toContain(
      '--os-chip-selected-ink: var(--protocol-green-ink, var(--protocol-green));'
    );
    expect(surfaceCss).toMatch(
      /\.os-surface-chip\.is-ready \{\s*[\s\S]*?color: var\(--protocol-green-ink/
    );
  });

  it('hand-rolled selected pills consume the same remappable tokens', () => {
    expect(globalsCss).toMatch(
      /\.drop-cal-chip\.is-selected \{\s*background: var\(--os-chip-selected-fill\);\s*color: var\(--os-chip-selected-ink\);/
    );
    expect(globalsCss).toMatch(
      /\.drop-cal-day\.is-selected \{\s*background: var\(--os-chip-selected-fill\);\s*color: var\(--os-chip-selected-ink\);/
    );
    expect(globalsCss).toMatch(
      /\.app-access-option\.is-selected \{\s*background: var\(--os-chip-selected-fill\);\s*color: var\(--os-chip-selected-ink\);/
    );
  });

  it('keeps reply / quote as distinct signals; like and boost stay protocol', () => {
    expect(globalsCss).toContain(
      'color: var(--signal-standing, var(--protocol-blue));'
    );
    expect(globalsCss).toContain(
      'color: var(--signal-reputation, var(--protocol-green));'
    );
    expect(globalsCss).toMatch(
      /\.post-card-react\.is-active \{\s*color: var\(--protocol-red\);/
    );
    expect(globalsCss).toMatch(
      /\.post-card-amplify\.is-active \{\s*color: var\(--protocol-amber\);/
    );
  });

  it('points commerce verbs and discover chips at reputation', () => {
    expect(globalsCss).toContain(
      'color: var(--signal-reputation, var(--protocol-green, #00ec97));'
    );
    expect(globalsCss).toMatch(
      /\.discover-trending-chip \{\s*[\s\S]*?color: var\(\s*--signal-reputation/
    );
    expect(globalsCss).toMatch(
      /\.discover-tab-bar--browse button \{\s*[\s\S]*?color: var\(\s*--signal-reputation/
    );
    expect(globalsCss).toContain('--os-dock-handle-ink:');
    expect(globalsCss).toMatch(
      /\.os-write-dock-send:not\(:disabled\),\s*\.os-write-dock-send\.is-pending:disabled \{\s*color: var\(\s*--os-dock-handle-ink/
    );
  });

  it('remaps leftover source / provenance greens on mood, not identity facts', () => {
    expect(globalsCss).toContain('.scarce-provenance-original-link,');
    expect(globalsCss).toContain(
      '.guild-facts-link.scarce-facts-source-link,'
    );
    expect(globalsCss).toContain('.scarce-provenance-more,');
    expect(globalsCss).toMatch(
      /Source \/ provenance greens[\s\S]*?\.scarce-provenance-original-link,[\s\S]*?color: var\(--signal-reputation/
    );
    expect(globalsCss).toContain(
      'Fact-sheet identity links (creator / hub / explorer) stay inherited fg.'
    );
    expect(aboutSheetTs).toContain('moodId={moodId ?? undefined}');
    expect(listingFactsTs).toContain('moodId={moodId ?? undefined}');
  });

  it('paints received Support amounts with reputation, not hard green', () => {
    expect(globalsCss).toContain(
      '.portfolio-support-collect-info-amount {'
    );
    expect(globalsCss).toMatch(
      /\.portfolio-support-collect-info-amount \{[\s\S]*?color: var\(--signal-reputation, var\(--protocol-green\)\);/
    );
    expect(globalsCss).toMatch(
      /\.endorsement-supporters-amount \{[\s\S]*?color: var\(--signal-reputation, var\(--protocol-green\)\);/
    );
  });

  it('remaps chips on [data-mood]; commerce sheets pass moodId', () => {
    expect(globalsCss).toMatch(
      /\.glass-sheet-panel\[data-mood\],\s*\n\s*\.os-page-sheet-panel\[data-mood\] \{\s*[\s\S]*?--os-chip-selected-ink: var\(--signal-reputation\);/
    );
    expect(globalsCss).not.toContain('os-gesture-sheet-panel--commerce');
    expect(gestureHeaderCss).not.toContain('os-gesture-sheet-panel--commerce');
    expect(gestureSheetTs).not.toContain(
      'osGestureSheetPanelCommerceClassName'
    );
    expect(buySheetTs).toContain('moodId={moodId}');
    expect(buySheetTs).not.toContain('osGestureSheetPanelCommerceClassName');
  });

  it('keeps a portfolio launcher on OS type, not the page mood', () => {
    expect(globalsCss).toContain(
      '.portfolio-frame > .os-launcher-root {\n  font-family: var(--app-font-sans);'
    );
    expect(globalsCss).toContain(
      '.portfolio-frame > .os-launcher-root .os-launcher-sheet {\n  background: var(--bg);'
    );
  });

  it('keeps mood-thread sheets on OS type (wash only; no mood body font)', () => {
    expect(globalsCss).toMatch(
      /\.glass-sheet-panel\[data-tone='mood-thread'\] \{\s*font-family: var\(--app-font-sans\);/
    );
    expect(globalsCss).not.toMatch(
      /\.glass-sheet-panel\[data-tone='mood-thread'\] \{\s*font-family: var\(\s*--mood-font-body/
    );
  });

  it('keeps glass-sheet about / hiring copy on OS sans (not Space Grotesk)', () => {
    expect(globalsCss).toMatch(
      /\.glass-sheet-panel \.portfolio-about-bio,[\s\S]*?\.glass-sheet-panel \.portfolio-hiring-detail-copy \{\s*font-family: var\(--app-font-sans\);/
    );
    expect(globalsCss).not.toContain(
      `.glass-sheet-panel .portfolio-about-bio,\n  .glass-sheet-panel .portfolio-about-heading,\n  .glass-sheet-panel .portfolio-about-list,\n  .glass-sheet-panel .portfolio-about-masthead .portfolio-topics {\n    font-family: var(\n      --mood-font-body,\n      var(--font-space-grotesk),`
    );
  });

  it('keeps boost network pulse figures on OS sans (no tabular fallback face)', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-boost-network-value \{[\s\S]*?font-variant-numeric: normal;/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-boost-collect-amount \{[\s\S]*?font-family: var\(--font-jetbrains-mono\)[\s\S]*?font-variant-numeric: tabular-nums;/
    );
  });

  it('sizes face display name from the identity column, not the viewport', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-identity-copy \{[\s\S]*?container-type: inline-size;[\s\S]*?container-name: portfolio-identity;/
    );
    expect(globalsCss).toContain(
      'font-size: clamp(1.4rem, 6.25cqi, 1.65rem);'
    );
    expect(globalsCss).not.toContain(
      'font-size: clamp(1.5rem, 6vw, 2rem);'
    );
    expect(globalsCss).not.toContain(
      'font-size: clamp(1.75rem, 7vw, 2.35rem);'
    );
    expect(globalsCss).not.toContain(
      'font-size: clamp(1.4rem, 5.8vw, 1.85rem);'
    );
    expect(globalsCss).toContain('--portfolio-content-width: 100%;');
    expect(globalsCss).not.toContain(
      '--portfolio-content-width: min(100%, 28rem);'
    );
    expect(globalsCss).not.toContain(
      '--portfolio-content-width: min(100%, 24rem);'
    );
    expect(globalsCss).toContain(
      'min-width: min(100%, max-content);'
    );
  });

  it('paints mooded face signals in mood body, including rolling digits', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood\] \.portfolio-signals \{\s*font-family: var\(--mood-font-body, var\(--app-font-sans\)\);/
    );
    expect(globalsCss).not.toMatch(
      /\.portfolio-frame\[data-mood='build'\] \.portfolio-signals,/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood\] \.portfolio-identity-gesture-standing-count \{\s*font-family: var\(--mood-font-body, var\(--app-font-sans\)\);/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-signals \.os-rolling-number\.is-face,\s*\.portfolio-identity-gesture-standing-count \.os-rolling-number\.is-face \{[\s\S]*?font-family: inherit;/
    );
  });

  it('keeps love / player on hard protocol green', () => {
    expect(globalsCss).toMatch(
      /\.scarce-clip-track-love\.is-loved \{\s*color: var\(--protocol-green/
    );
    expect(globalsCss).toMatch(
      /\.scarce-clip-progress-fill \{\s*[\s\S]*?background: color-mix\(in srgb, var\(--protocol-green\)/
    );
  });

  it('keeps holographic foil on the name in light theme and reduced motion', () => {
    expect(globalsCss).toContain('@keyframes mood-finish-holo-name-glow');
    expect(globalsCss).toContain(
      'animation: mood-finish-holo-name-glow 12s linear infinite;'
    );
    expect(globalsCss).toContain('var(--holo-name-cyan) 48%,');
    expect(globalsCss).toContain('var(--holo-name-cyan) 98%,');
    expect(globalsCss).not.toContain('var(--holo-name-pink) 96%,');
    expect(globalsCss).not.toContain(
      'animation: mood-finish-gold-name-glow 12s linear infinite;'
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\][\s\S]*?data-mood='holographic'[\s\S]*?--holo-name-cyan: rgb\(0 92 128\);/
    );
    expect(globalsCss).toMatch(
      /prefers-reduced-motion: reduce[\s\S]*?data-mood='holographic'[\s\S]*?background-clip: text;/
    );
    expect(globalsCss).toMatch(
      /mood-finish-holo-flow 9s ease infinite;[\s\S]*@media \(prefers-reduced-motion: reduce\) \{[\s\S]*\.customize-sheet-panel \.mood-sheet-item\[data-mood='holographic'\]::after \{\s*animation: none;/
    );
    expect(globalsCss).toContain(
      ".portfolio-frame[data-mood='holographic'] .portfolio-page::before"
    );
    expect(globalsCss).not.toContain(
      ".portfolio-frame.app-surface[data-mood='holographic']"
    );
    expect(globalsCss).not.toContain('dot glow accents only');
    expect(globalsCss).toContain('--holo-name-violet');
    expect(globalsCss).toMatch(
      /profile-edit-slide\[data-mood='holographic'\][\s\S]*?--holo-name-violet/
    );
  });

  it('paints face depth doors in mood chrome and hides empty Writing for everyone', () => {
    const aboutLink = globalsCss.match(/\.portfolio-about-link \{[^}]+\}/)?.[0];
    expect(aboutLink).toBeTruthy();
    expect(aboutLink).toContain('--mood-accent-chrome');
    expect(aboutLink).not.toContain('rgb(var(--fg-rgb) / 0.62)');

    const aboutHover = globalsCss.match(
      /\.portfolio-about-link:hover,\s*\.portfolio-about-link:focus-visible \{[^}]+\}/
    )?.[0];
    expect(aboutHover).toBeTruthy();
    expect(aboutHover).toContain('--mood-accent');
    expect(aboutHover).not.toContain('protocol-green');

    expect(globalsCss).toMatch(
      /\.portfolio-writing-slot\[data-articles='false'\],\s*\.portfolio-writing-slot\[data-articles='unknown'\] \{\s*display: none;/
    );
    expect(globalsCss).not.toMatch(
      /html:not\(\[data-portfolio-owner='1'\]\)\s*\.portfolio-writing-slot\[data-articles='false'\]/
    );
    expect(globalsCss).not.toContain('See work');
    expect(globalsCss).not.toContain('portfolio-owner-getting-started');
    expect(globalsCss).not.toMatch(
      /:is\(\s*\.portfolio-topics-link,[\s\S]*?\.portfolio-about-link,/
    );
  });
});
