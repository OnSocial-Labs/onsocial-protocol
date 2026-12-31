import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const overlayTs = readFileSync(join(here, 'drop-artwork-preview.tsx'), 'utf8');
const setManagerTs = readFileSync(
  join(here, 'drop-variation-set-manager.tsx'),
  'utf8'
);
const createDropTs = readFileSync(join(here, 'create-drop-panel.tsx'), 'utf8');
const genBuilderTs = readFileSync(
  join(here, 'generative-drop-builder.tsx'),
  'utf8'
);
const setStripTs = readFileSync(
  join(here, 'drop-variation-set-strip.ts'),
  'utf8'
);
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('DropArtOverlay page fill', () => {
  it('leaves the preview with the leading back control', () => {
    expect(overlayTs).toContain('SheetBackButton');
    expect(overlayTs).not.toContain('SheetCloseButton');
    expect(globalsCss).toMatch(
      /\.drop-art-page-sheet-panel \.drop-art-overlay-chrome \{[\s\S]*?justify-content: flex-start/
    );
    expect(globalsCss).toMatch(
      /\.drop-art-page-sheet-panel \.glass-sheet-icon-action\.drop-art-overlay-close,[\s\S]*?min-height: var\(--os-app-screen-nav-row-height/
    );
  });

  it('opens a raster cover at the photo shape with the feed photo corner', () => {
    expect(overlayTs).toContain('drop-art-overlay-stage--photo');
    expect(globalsCss).toMatch(
      /\.drop-art-overlay-stage--photo \.drop-art-overlay-asset \{[\s\S]*?aspect-ratio: auto;[\s\S]*?border-radius: 0\.85rem;/
    );
    expect(globalsCss).toMatch(
      /\.drop-art-overlay-stage \{[\s\S]*?aspect-ratio: 1 \/ 1;/
    );
  });

  it('pins page surface to --bg so Glass/Carbon --mood-bg:transparent cannot leak', () => {
    expect(overlayTs).toContain("background: 'var(--bg)'");
    expect(overlayTs).toContain("['--mood-bg']: 'var(--bg)'");
    expect(globalsCss).toMatch(
      /\.drop-art-page-sheet-panel\.glass-sheet-panel\[data-surface='page'\] \{[\s\S]*?background: var\(--bg/
    );
  });
});

describe('drop set cover chrome', () => {
  it('badges the cover seat Cover and names it cover in a11y', () => {
    expect(overlayTs).toContain('>Cover</span>');
    expect(overlayTs).toContain('cover piece');
    expect(overlayTs).not.toContain('>Main</span>');
    expect(overlayTs).not.toContain('main piece');
    expect(overlayTs).not.toContain('isInsertTarget');
    expect(overlayTs).not.toContain('is-insert-target');
  });

  it('shares --drop-cover-card for piece + packaging cover, not the set strip', () => {
    expect(globalsCss).toMatch(
      /\.drop-create-form \{[\s\S]*?--drop-cover-card:\s*min\(100%,\s*15rem\)/
    );
    expect(globalsCss).toMatch(
      /\.drop-create-form \.drop-cover-picker\.drop-create-piece \{[\s\S]*?width:\s*var\(--drop-cover-card\)/
    );
    expect(globalsCss).toMatch(
      /\.drop-collage-thumb-grid \{[\s\S]*?var\(--drop-cover-card/
    );
    expect(globalsCss).not.toMatch(/is-insert-target/);
    expect(globalsCss).toMatch(
      /\.drop-variation-set-strip \{[\s\S]*?--drop-seat-tile:\s*clamp\(5rem,\s*22vw,\s*6\.75rem\)/
    );
    expect(globalsCss).toMatch(
      /\.drop-variation-set-slide-grid \{[\s\S]*?minmax\(var\(--drop-seat-tile-min\),\s*1fr\)/
    );
    expect(globalsCss).toMatch(
      /\.drop-variation-set-slide \.os-slide-over-content \{[\s\S]*?--os-screen-body-pad-top[\s\S]*?--os-screen-body-pad-x/
    );
    expect(setManagerTs).toContain('title="Your set"');
    expect(setManagerTs).not.toMatch(/subtitle=\{/);
    expect(setManagerTs).toContain('drop-variation-set-footer-status');
    expect(setManagerTs).not.toContain('drag to reorder');
    expect(overlayTs).toContain('drag to reorder');
    expect(setStripTs).toMatch(/VARIATION_SET_STRIP_LIMIT\s*=\s*3\b/);
    expect(setStripTs).toContain('variationSetStripIndexes');
  });
});

describe('drop create ease polish', () => {
  it('hides Cover piece number when the set strip already sets Cover', () => {
    expect(createDropTs).toMatch(/\{generatedSetReady \? \(/);
    expect(createDropTs).not.toMatch(/generatedSetReady \|\| isLargeUpload/);
  });

  it('clears opposing media on set-source, art-mode, template, and Replace set', () => {
    expect(createDropTs).toContain('selectVariationSource');
    expect(createDropTs).toContain('selectArtMode');
    expect(createDropTs).toContain('clearUploadSetMedia');
    expect(createDropTs).toContain('clearGenerateSetMedia');
    expect(createDropTs).toContain('clearSingleArtMedia');
    expect(createDropTs).toContain('withoutGenerativeFacet');
    expect(createDropTs).toContain('onChange={selectVariationSource}');
    expect(createDropTs).toContain('onChange={selectArtMode}');
    expect(createDropTs).toMatch(
      /clearGenerateSetMedia\(\);\s*setVariationSource\('generate'\);\s*setStudioOpen\(true\)/
    );
    expect(createDropTs).toMatch(
      /if \(templateId === next\.id\) \{\s*if \(!next\.presets\) return;\s*applyTemplatePresets\(next\);[\s\S]*?return;\s*\}\s*\/\/[^\n]*\n\s*if \(!setAside\) clearPins\(\);/
    );
    expect(createDropTs).toContain(
      'setDescriptionOpen(dropCreateDescriptionOpen(description))'
    );
    expect(createDropTs).toMatch(
      /if \(!accountId\) \{[\s\S]*?if \(isLoading\) return;[\s\S]*?clearPins\(\);\s*resetFormFields\(\);/
    );
    expect(createDropTs).toContain('signedOutFormMoved');
    expect(createDropTs).toContain(
      'templateId !== (painted?.templateId ?? seed.templateId)'
    );
    expect(createDropTs).toContain("artMode !== (painted?.artMode ?? 'single')");
    expect(createDropTs).toContain('setSupplyInput(');
    expect(createDropTs).not.toMatch(
      /onClick=\{\(\) => setVariationSource\('upload'\)\}/
    );
    expect(createDropTs).not.toMatch(
      /onClick=\{\(\) => setArtMode\('single'\)\}/
    );
  });

  it('fail-fast sizes traits on add and shows a sample stack preview', () => {
    expect(genBuilderTs).toContain('readTraitImageSize');
    expect(genBuilderTs).toContain('gen-stack-preview');
    expect(genBuilderTs).toContain('aria-label="Sample stack"');
    expect(genBuilderTs).toContain('Sample stack · first trait of each layer');
    expect(genBuilderTs).toContain('on the server…');
    expect(genBuilderTs).not.toMatch(/OnSocial/);
    expect(globalsCss).toMatch(
      /\.gen-stack-preview img \{[\s\S]*?--drop-cover-card/
    );
  });
});
