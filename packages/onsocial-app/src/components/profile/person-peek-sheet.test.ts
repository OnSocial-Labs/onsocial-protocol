import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = readFileSync(join(__dirname, 'person-peek-sheet.tsx'), 'utf8');
const globals = readFileSync(
  join(__dirname, '../../app/globals.css'),
  'utf8'
);
const gestures = readFileSync(
  join(__dirname, 'person-peek-gestures.tsx'),
  'utf8'
);

describe('PersonPeekSheet contract', () => {
  it('paints a peek-scoped avatar between feed and portfolio face', () => {
    expect(globals).toMatch(/--os-avatar-peek:\s*3\.75rem;/);
    expect(globals).toContain('.person-peek-identity .profile-avatar');
    expect(globals).toContain('calc(var(--os-avatar-peek) * 0.28)');
  });

  it('keeps a lean peek: peek gestures, Visit + Network footer', () => {
    expect(sheet).toContain('OsHugSheet');
    expect(sheet).toContain('chrome="plain"');
    expect(sheet).toContain('AccountAvatar');
    expect(sheet).toContain('PersonPeekGestures');
    expect(sheet).toContain('Visit page');
    expect(sheet).toContain('variant="ghost"');
    expect(sheet).toContain('Network');
    expect(sheet).toContain('PersonPeekRelationshipWhisper');
    expect(sheet).toContain('fallbackLabel');
    expect(sheet).toContain('profileKindFaceLabel');
    expect(sheet).toContain('PortfolioOrgKindMark');
    expect(sheet).not.toContain('PortfolioIdentityGestures');
    expect(sheet).not.toContain('StandingIdentity');
    expect(sheet).toContain('useDeferSheetCloseUntilRoute');
    expect(sheet).toContain('navigateThenDeferClose');
    expect(sheet).toContain('rung="face"');
    expect(sheet).toContain('priority="eager"');
    expect(sheet).toContain('person-peek-name');
    expect(sheet).toContain('person-peek-bio');
    expect(sheet).toContain('profileBioFace');
    expect(sheet).toContain('PortfolioBioBlocks');
    expect(sheet).toContain('profileKindShowsCrafts');
    expect(sheet).toContain('resolvePortfolioAboutIndustryLabel');
    expect(sheet).toContain('avatarKind');
    expect(sheet).toContain('usePostAuthorProfiles');
    expect(sheet).toContain('accountAvatarShape');
    expect(sheet).toContain('avatarShape');
    expect(sheet).toContain('person-peek-sheet-header');
    expect(globals).toContain(
      '.glass-sheet-header.person-peek-sheet-header .glass-sheet-header-heading'
    );
    expect(globals).toContain('.person-peek-kind');
    expect(globals).toContain('.person-peek-whisper');
    expect(globals).toContain('.person-peek-name');
    expect(globals).toContain('.person-peek-bio');
    expect(sheet).not.toContain('portfolio-bio--face');
  });

  it('does not clone a portfolio page drawer', () => {
    expect(sheet).not.toContain('OsSlideOverScreen');
    expect(sheet).not.toContain('page-drawer');
  });
});

describe('PersonPeekGestures contract', () => {
  it('uses one label per act, clear middots, and parent relationship', () => {
    expect(gestures).toContain('person-peek-gesture-sep');
    expect(gestures).toContain('StandingToggle');
    expect(gestures).toContain('EndorseToggle');
    expect(gestures).toContain('armedStepBack');
    expect(gestures).toContain('person-peek-gesture-row--loading');
    expect(gestures).not.toContain('PulsingDots');
    expect(gestures).toContain('Endorse');
    expect(gestures).toContain('Support');
    expect(gestures).toContain('Message');
    expect(gestures).toContain('PersonPeekRelationship');
    expect(gestures).not.toContain('useViewerRelationship');
    expect(gestures).toContain('StandingToggle');
    expect(gestures).toContain('useStandingButtonClick');
    expect(gestures).not.toContain('portfolio-identity-gesture');
  });
});
