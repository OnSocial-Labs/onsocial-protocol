import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');
const profileEditorTs = readFileSync(
  join(here, '../../components/wallet/app-profile-editor-sheet.tsx'),
  'utf8'
);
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
const customizeTs = readFileSync(
  join(here, '../../components/portfolio/portfolio-customize.tsx'),
  'utf8'
);
const accountSheetMoodTs = readFileSync(
  join(here, '../account-sheet-page-mood.ts'),
  'utf8'
);
const moodVarsTs = readFileSync(
  join(here, '../../hooks/use-portfolio-mood-vars.ts'),
  'utf8'
);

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
      /\.post-card-hit:hover[\s\S]*?rgb\(var\(--fg-rgb\) \/ 0\.03\)/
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
    expect(globalsCss).toContain('.guild-facts-link.scarce-facts-source-link,');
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
    expect(globalsCss).toContain('.portfolio-support-collect-info-amount {');
    expect(globalsCss).toMatch(
      /\.portfolio-support-collect-info-amount \{[\s\S]*?color: var\(--signal-reputation, var\(--protocol-green\)\);/
    );
    expect(globalsCss).toMatch(
      /\.endorsement-supporters-amount \{[\s\S]*?color: var\(--signal-reputation, var\(--protocol-green\)\);/
    );
  });

  it('remaps chips on [data-mood]; commerce sheets pass moodId', () => {
    expect(globalsCss).toMatch(
      /\.glass-sheet-panel\[data-mood\],\s*\n\s*\.os-page-sheet-panel\[data-mood\],\s*\.portfolio-summon-dock\[data-mood\] \{\s*[\s\S]*?--os-chip-selected-ink: var\(--signal-reputation\);/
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
    expect(globalsCss).toContain('font-size: clamp(1.4rem, 6.25cqi, 1.65rem);');
    expect(globalsCss).not.toContain('font-size: clamp(1.5rem, 6vw, 2rem);');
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
    expect(globalsCss).toContain('min-width: min(100%, max-content);');
  });

  it('paints Signature handle and bio in mood body sans', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='signature'\] \.portfolio-handle,/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='signature'\] \.portfolio-bio,[\s\S]*?font-family: var\(\s*--mood-font-body,/
    );
    expect(globalsCss).not.toContain(
      ".mood-sheet-item[data-mood='signature'] .mood-sheet-item-label"
    );
    expect(globalsCss).not.toContain('rgb(150 175 195)');
  });

  it('keeps the Signature Edit profile name visible while the wrap hugs', () => {
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='signature'\] \.account-editor-identity-copy,\s*\.profile-edit-slide\[data-mood='terminal'\] \.account-editor-identity-copy \{\s*container-type: inline-size;/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='signature'\] \.account-editor-name-wrap,\s*\.profile-edit-slide\[data-mood='terminal'\] \.account-editor-name-wrap \{[\s\S]*?container-type: normal;/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='signature'\] \.account-editor-name,\s*\.profile-edit-slide\[data-mood='terminal'\] \.account-editor-name \{\s*field-sizing: content;\s*width: auto;/
    );
  });

  it('keeps the Terminal prompt beside the Edit profile name and drops light glow', () => {
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='terminal'\]\s*\.account-editor-name-wrap:has\(\.account-editor-name\)::before \{\s*content: '> ';/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='terminal'\] \.account-editor-name-wrap \{[\s\S]*?width: max-content;[\s\S]*?container-type: normal;/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.profile-edit-slide\[data-mood='terminal'\]\s*\.account-editor-name \{\s*text-shadow: none;/
    );
    expect(globalsCss).toMatch(
      /:root:not\(\[data-theme\]\)\s*\.profile-edit-slide\[data-mood='terminal'\]\s*\.account-editor-name \{\s*text-shadow: none;/
    );
  });

  it('keeps Terminal picker rows compact and removes unused Terminal face rules', () => {
    expect(globalsCss).not.toContain(
      ".mood-sheet-item[data-mood='terminal'] .mood-sheet-item-label"
    );
    expect(globalsCss).not.toContain('portfolio-handle--terminal');
    expect(globalsCss).not.toContain('rgb(57 255 20 / 0.72)');
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='terminal'\]\s*\.portfolio-link,[\s\S]*?color: var\(--mood-preset-accent-light, var\(--mood-text\)\);/
    );
    expect(globalsCss).not.toMatch(
      /\.portfolio-frame\[data-mood='(?:terminal|broadsheet|signature)'\] \.portfolio-tag/
    );
  });

  it('formats the Edit profile handle with the mood handle', () => {
    expect(profileEditorTs).toContain(
      'const handleLabel = portfolioHandleForMood(accountId, viewerMoodId);'
    );
    expect(profileEditorTs).toMatch(
      /className="profile-handle account-editor-handle">\s*\{handleLabel\}/
    );
  });

  it('paints the Broadsheet Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='broadsheet'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='broadsheet'\] \.account-editor-handle \{[\s\S]*?color: var\(--portfolio-meta-color\);/
    );
  });

  it('keeps Broadsheet picker rows compact and removes unused Broadsheet link colors', () => {
    expect(globalsCss).not.toContain(
      ".mood-sheet-item[data-mood='broadsheet'] .mood-sheet-item-label"
    );
    expect(globalsCss).not.toContain('rgb(161 161 170)');
    expect(globalsCss).not.toContain('rgb(82 82 91)');
    expect(globalsCss).not.toMatch(
      /\.portfolio-frame\[data-mood='broadsheet'\]\s*\.portfolio-link/
    );
  });

  it('paints the Carbon Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='carbon'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='carbon'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('keeps Carbon picker rows out of the face name rule and removes unused dark Carbon link colors', () => {
    expect(globalsCss).not.toContain(
      ".mood-sheet-item[data-mood='carbon'] .mood-sheet-item-label"
    );
    expect(globalsCss).not.toMatch(
      /\n  \.portfolio-frame\[data-mood='carbon'\] \.portfolio-link \{\s*color: rgb\(186 194 206\);/
    );
    expect(globalsCss).not.toMatch(
      /\n  \.portfolio-frame\[data-mood='carbon'\] \.portfolio-link:hover \{\s*color: rgb\(248 250 252\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='carbon'\]\s*\.portfolio-link \{\s*color: rgb\(75 85 100\);/
    );
  });

  it('paints the Lead Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='lead'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='lead'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('raises faint Lead role icons, editor labels, and drawer text', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='lead'\]\s*\.portfolio-identity\s*\.portfolio-handle-marks\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='lead'\] \.account-editor-org-meta-placeholder,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='lead'\] \.post-identity-handle,/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.profile-edit-slide\[data-mood='lead'\]\s*\.account-editor-kind\s*\.os-surface-chip\.is-selected \{\s*color: color-mix\(\s*in srgb,\s*var\(--signal-reputation\) 70%,\s*var\(--mood-light-ink\)\s*\);/
    );
  });

  it('paints the Noir Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='noir'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='noir'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('raises faint Noir links, editor labels, drawer text, and Customize labels', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='noir'\]\s*\.portfolio-identity\s*\.portfolio-handle-marks\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.profile-edit-slide\[data-mood='noir'\]\s*\.portfolio-link-icon \{\s*color: rgb\(75 85 100\);/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='noir'\] \.account-editor-org-meta-placeholder,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='noir'\] \.post-identity-handle,/
    );
    expect(globalsCss).toMatch(
      /\.mood-sheet-panel\[data-mood='noir'\] \.mood-sheet-section-title \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='noir'\] :is\(img, video\) \{\s*filter: grayscale\(1\);/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='noir'\] \.portfolio-page \.portfolio-name,\s*\.portfolio-frame\[data-mood='noir'\] \.page-drawer-panel \.page-drawer-name,\s*\.page-drawer-panel\[data-mood='noir'\] \.page-drawer-name,\s*\.portfolio-frame\[data-mood='noir'\] \.page-drawer-panel \.post-identity-name,\s*\.page-drawer-panel\[data-mood='noir'\] \.post-identity-name,\s*\.portfolio-frame\[data-mood='noir'\] \.page-drawer-panel \.drops-discovery-by,\s*\.page-drawer-panel\[data-mood='noir'\] \.drops-discovery-by \{\s*filter: grayscale\(1\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='noir'\]\s*:is\(\.post-card-body, \.post-card-article-title, \.post-card-quote-inset-body\) \{\s*filter: grayscale\(1\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='noir'\]\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.36\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.page-drawer-panel\[data-mood='noir'\]\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
  });

  it('paints the Creative Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='creative'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='creative'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('raises faint Creative arrows, editor labels, drawer text, and Customize labels', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='creative'\] \.portfolio-signals \.signal-metric-arrow \{\s*opacity: 1;\s*\}/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='creative'\]\s*\.portfolio-identity\s*\.portfolio-handle-marks\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='creative'\] \.account-editor-org-meta-placeholder,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='creative'\] \.post-identity-handle,/
    );
    expect(globalsCss).toMatch(
      /\.page-joined-facts-panel\[data-mood='creative'\] \.os-sheet-facts-label,/
    );
    expect(globalsCss).toMatch(
      /\.mood-sheet-panel\[data-mood='creative'\] \.mood-sheet-section-title \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='creative'\]\s*\.post-identity-inline-cluster\s*\.post-identity-handle \{\s*flex: 0 0 auto;\s*min-width: max-content;/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-mood-preview-bar \.os-commit-cancel:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
  });

  it('paints the Celebration Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='celebration'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='celebration'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('raises faint Celebration arrows, editor labels, drawer text, and Customize labels', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='celebration'\]\s*\.portfolio-signals\s*\.signal-metric-arrow \{\s*opacity: 1;\s*\}/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='celebration'\]\s*\.portfolio-identity\s*\.portfolio-handle-marks\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='celebration'\]\s*\.account-editor-org-meta-placeholder,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='celebration'\] \.post-identity-handle,/
    );
    expect(globalsCss).toMatch(
      /\.page-joined-facts-panel\[data-mood='celebration'\] \.os-sheet-facts-label,/
    );
    expect(globalsCss).toMatch(
      /\.mood-sheet-panel\[data-mood='celebration'\] \.mood-sheet-section-title \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='celebration'\]\s*\.post-identity-inline-cluster\s*\.post-identity-handle \{\s*flex: 0 0 auto;\s*min-width: max-content;/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='celebration'\] \.post-poll-footer \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.page-drawer-panel\[data-mood='celebration'\]\s*\.post-card-react\.is-active\s*\.post-card-like-count,[\s\S]*?color: #b91c1c;/
    );
  });

  it('paints the Build Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='build'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='build'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('raises faint Build arrows, link icons, editor labels, drawer text, and Customize labels', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='build'\]\s*\.portfolio-signals\s*\.signal-metric-arrow \{\s*opacity: 1;\s*\}/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='build'\]\s*\.portfolio-identity\s*\.portfolio-handle-marks\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.profile-edit-slide\[data-mood='build'\]\s*\.portfolio-link \{\s*color: var\(--mood-preset-accent-light, rgb\(0 124 79\)\);/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='build'\] \.account-editor-org-meta-placeholder,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='build'\] \.post-identity-handle,/
    );
    expect(globalsCss).toMatch(
      /\.page-joined-facts-panel\[data-mood='build'\] \.os-sheet-facts-label,/
    );
    expect(globalsCss).toMatch(
      /\.mood-sheet-panel\[data-mood='build'\] \.mood-sheet-section-title \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='build'\]\s*\.post-identity-inline-cluster\s*\.post-identity-handle \{\s*flex: 0 0 auto;\s*min-width: max-content;/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='build'\] \.post-poll-footer \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.page-drawer-panel\[data-mood='build'\]\s*\.post-card-react\.is-active\s*\.post-card-like-count,[\s\S]*?color: #b91c1c;/
    );
  });

  it('paints the Journal Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='journal'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='journal'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('derives light signal and accent colors on every mood surface, dock included', () => {
    expect(globalsCss).toMatch(
      /\.os-page-sheet-panel\[data-mood\],\s*\.portfolio-summon-dock\[data-mood\] \{\s*--mood-accent-chrome: var\(--mood-accent\);/
    );
    const lightRemap =
      /:root\[data-theme='light'\] \.portfolio-frame\[data-mood\],\s*:root\[data-theme='light'\] \.portfolio-os-layer\[data-mood\],\s*:root\[data-theme='light'\] \.os-app-screen\.os-app-screen--mood,\s*:root\[data-theme='light'\] \.glass-sheet-panel\[data-mood\],\s*:root\[data-theme='light'\] \.os-page-sheet-panel\[data-mood\],\s*:root\[data-theme='light'\] \.portfolio-summon-dock\[data-mood\] \{[\s\S]*?\n  \}/;
    const block = globalsCss.match(lightRemap)?.[0] ?? '';
    expect(block).toMatch(
      /--mood-accent-chrome: color-mix\(\s*in srgb,\s*var\(--mood-accent\) var\(--mood-light-tone\),\s*var\(--mood-light-ink\)\s*\);/
    );
    for (const key of ['standing', 'solidarity', 'endorse', 'reputation']) {
      expect(block).toMatch(
        new RegExp(
          `--signal-${key}: color-mix\\(\\s*in srgb,\\s*var\\(--mood-signal-${key}\\) var\\(--mood-signal-light-tone\\),\\s*var\\(--mood-light-ink\\)\\s*\\);`
        )
      );
    }
    expect(globalsCss).toContain('--mood-signal-light-tone: 50%;');
    expect(globalsCss).toContain('--mood-light-tone: 50%;');
    expect(globalsCss).toMatch(
      /\[data-mood='terminal'\] \{\s*--mood-signal-light-tone: 48%;\s*\}/
    );
    expect(globalsCss).toMatch(
      /\[data-mood='lead'\] \{\s*--mood-signal-light-tone: 55%;\s*\}/
    );
    expect(globalsCss).not.toMatch(
      /--signal-[a-z]+: color-mix\([^;]*!important/
    );
  });

  it('never writes theme signals inline, so the light remap can win', () => {
    expect(resolveTs).not.toMatch(
      /'--signal-(?:standing|solidarity|endorse|reputation)'/
    );
    expect(gestureHeaderCss).toMatch(
      /\.glass-sheet-panel\.os-gesture-sheet-panel:not\(\[data-mood\]\) \{\s*--signal-reputation:/
    );
    expect(gestureHeaderCss).not.toMatch(
      /\.glass-sheet-panel\.os-gesture-sheet-panel \{[^}]*--signal-(?:standing|solidarity|endorse|reputation):/
    );
  });

  it('never writes accent chrome inline, so the light remap can win', () => {
    expect(resolveTs).not.toMatch(/style\['--mood-accent-chrome'\]/);
    expect(customizeTs).not.toContain("'--mood-accent-chrome'");
    expect(customizeTs).not.toContain("'--glass-sheet-accent'");
    expect(accountSheetMoodTs).toContain(
      "'var(--mood-accent-chrome, rgb(var(--fg-rgb) / 0.55))'"
    );
    expect(moodVarsTs).not.toMatch(/^\s*'--mood-accent-chrome',/m);
  });

  it('paints the Message verb with emphasis ink from one home', () => {
    expect(gestureHeaderCss).toMatch(
      /\.gesture-sheet-verb--message \{\s*color: var\(--os-surface-emphasis,/
    );
    expect(gestureHeaderCss).not.toContain('--signal-message');
  });

  it('keeps face social links on the raw mood accent', () => {
    // WebKit crashes loading a light face when the rest-state link ink reads
    // --mood-accent-chrome. Links stay on --mood-accent until that is fixed.
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood\] \.portfolio-link \{\s*color: color-mix\(in srgb, var\(--mood-accent\) 52%, var\(--mood-muted\)\);/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood\] \.portfolio-link > \.portfolio-link-icon \{\s*color: rgb\(\s*from color-mix\(in srgb, var\(--mood-accent\) 52%,/
    );
    expect(globalsCss).not.toMatch(
      /\.portfolio-frame\[data-mood\] \.portfolio-link[^{]*\{[^}]*--mood-accent-chrome/
    );
  });

  it('paints the phone card edge over the page, not the card fill', () => {
    expect(globalsCss).toMatch(
      /\.os-app-screen\.app-surface:not\(\.os-slide-over\),\s*\.portfolio-frame\.app-surface\[data-mood\] \{[^}]*border: 1px solid[^}]*background-clip: padding-box;/
    );
    const cardEdges = globalsCss.match(
      /border: 1px solid\s*color-mix\(\s*in srgb,\s*var\(--mood-preset-bg, var\(--mood-bg, var\(--bg\)\)\) 26%/g
    );
    expect(cardEdges).toHaveLength(1);
  });

  it('keeps light Glass payout icons on the light Glass standing color', () => {
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='glass'\]\s*\.portfolio-payout-mark-icon--boost,\s*:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='glass'\]\s*\.portfolio-payout-mark-icon--messages \{\s*color: rgb\(62 88 118\);/
    );
  });

  it('raises faint Journal arrows, editor labels, drawer text, and Customize labels', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='journal'\]\s*\.portfolio-signals\s*\.signal-metric-arrow \{\s*opacity: 1;\s*\}/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='journal'\]\s*\.portfolio-identity\s*\.portfolio-handle-marks\s*\.protocol-identity-mark:not\(:hover\):not\(:focus-visible\) \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.5\);/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='journal'\] \.account-editor-org-meta-placeholder,/
    );
    expect(globalsCss).toMatch(
      /\.profile-edit-slide\[data-mood='journal'\] \.os-surface-row \.mage-stroke-icon,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='journal'\] \.post-identity-handle,/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='journal'\] \.page-drawer-joined-arrow \{\s*color: rgb\(var\(--fg-rgb\)\);/
    );
    expect(globalsCss).toMatch(
      /\.page-joined-facts-panel\[data-mood='journal'\] \.os-sheet-facts-label,/
    );
    expect(globalsCss).toMatch(
      /\.mood-sheet-panel\[data-mood='journal'\] \.mood-sheet-section-title \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='journal'\]\s*\.post-identity-inline-cluster\s*\.post-identity-handle \{\s*flex: 0 0 auto;\s*min-width: max-content;/
    );
    expect(globalsCss).toMatch(
      /\.page-drawer-panel\[data-mood='journal'\] \.post-poll-footer \{\s*color: rgb\(var\(--fg-rgb\) \/ 0\.68\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.page-drawer-panel\[data-mood='journal'\]\s*\.post-card-react\.is-active\s*\.post-card-like-count,[\s\S]*?color: #b91c1c;/
    );
  });

  it('paints the Business Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='business'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='business'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('raises the dark Business bio and keeps the light Business bio on muted ink', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='business'\] \.portfolio-bio,\s*\.profile-edit-slide\[data-mood='business'\]\s*\.account-editor-bio-field\s*\.account-editor-bio-backdrop \{\s*color: rgb\(150 160 175\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='business'\]\s*\.portfolio-bio,\s*:root\[data-theme='light'\]\s*\.profile-edit-slide\[data-mood='business'\]\s*\.account-editor-bio-field\s*\.account-editor-bio-backdrop \{\s*color: var\(--mood-muted\);/
    );
  });

  it('paints the Glass Edit profile handle with the face meta color', () => {
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood='glass'\] \.portfolio-handle,\s*\.profile-edit-slide\[data-mood='glass'\] \.account-editor-handle \{\s*color: var\(--portfolio-meta-color\);/
    );
  });

  it('paints light Glass link icons with the light Glass link color', () => {
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='glass'\]\s*\.portfolio-link\s*> \.portfolio-link-icon,[\s\S]*?color: rgb\(75 85 100\);/
    );
    expect(globalsCss).toMatch(
      /:root:not\(\[data-theme\]\)\s*\.portfolio-frame\[data-mood='glass'\]\s*\.portfolio-link\s*> \.portfolio-link-icon,[\s\S]*?color: rgb\(75 85 100\);/
    );
  });

  it('removes unused Glass picker label colors and unused dark Glass link colors', () => {
    expect(globalsCss).not.toContain(
      ".mood-sheet-item[data-mood='glass'] .mood-sheet-item-label"
    );
    expect(globalsCss).not.toMatch(
      /\n  \.portfolio-frame\[data-mood='glass'\] \.portfolio-link \{\s*color: rgb\(180 195 215\);/
    );
    expect(globalsCss).not.toMatch(
      /\n  \.portfolio-frame\[data-mood='glass'\] \.portfolio-link:hover \{\s*color: rgb\(230 238 248\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='glass'\]\s*\.portfolio-link \{\s*color: rgb\(75 85 100\);/
    );
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.portfolio-frame\[data-mood='glass'\]\s*\.portfolio-link:hover \{\s*color: rgb\(17 19 24\);/
    );
  });

  it('raises shared handle and caption contrast with mood text', () => {
    expect(globalsCss).toMatch(
      /--portfolio-meta-color: color-mix\(\s*in srgb,\s*var\(--mood-muted, hsl\(var\(--muted-foreground\)\)\) 75%,\s*rgb\(var\(--fg-rgb\)\)\s*\);/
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
    expect(globalsCss).toMatch(
      /\.portfolio-depth-links\[data-depth-seat='reserved'\] \{\s*display: flex;\s*min-height: calc\(var\(--os-control-label-compact-size, 0\.8125rem\) \* 1\.3\);/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-depth-links\[data-articles='false'\]:not\(\s*:has\(> \.portfolio-about-link\)\s*\):not\(\[data-depth-seat='reserved'\]\)/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-depth-links\[data-articles='unknown'\]:not\(\s*:has\(> \.portfolio-about-link\)\s*\):not\(\[data-depth-seat='reserved'\]\)/
    );
    expect(globalsCss).toContain('portfolio-summon-activity-seat');
    expect(globalsCss).toMatch(
      /html\[data-portfolio-owner='1'\][\s\S]*?\.portfolio-summon-activity-seat \{\s*display: inline-flex;/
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

  it('snaps portfolio geometry on resize and keeps mood ease on color', () => {
    expect(globalsCss).not.toMatch(
      /\.portfolio-banner-region \{[^}]*transition:\s*height/
    );
    expect(globalsCss).not.toMatch(
      /\.portfolio-hero-band \{[^}]*transition:\s*flex-basis/
    );
    expect(globalsCss).not.toMatch(
      /\.portfolio-identity \{[^}]*transition:\s*margin-top/
    );
    expect(globalsCss).toMatch(
      /\.portfolio-frame\[data-mood\] \.portfolio-name,[\s\S]*?color var\(--mood-transition-duration\)/
    );
  });
});
