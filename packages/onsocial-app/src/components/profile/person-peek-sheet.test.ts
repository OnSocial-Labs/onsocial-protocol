import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sheet = readFileSync(join(__dirname, 'person-peek-sheet.tsx'), 'utf8');
const gestures = readFileSync(
  join(__dirname, 'person-peek-gestures.tsx'),
  'utf8'
);

describe('PersonPeekSheet contract', () => {
  it('keeps a lean peek: peek gestures, Visit + Network footer', () => {
    expect(sheet).toContain('OsHugSheet');
    expect(sheet).toContain('chrome="plain"');
    expect(sheet).toContain('AccountAvatar');
    expect(sheet).toContain('PersonPeekGestures');
    expect(sheet).toContain('Visit page');
    expect(sheet).toContain('variant="ghost"');
    expect(sheet).toContain('Network');
    expect(sheet).not.toContain('relationshipWhisper');
    expect(sheet).not.toContain('person-peek-whisper');
    expect(sheet).not.toContain('PortfolioIdentityGestures');
    expect(sheet).not.toContain('StandingIdentity');
  });

  it('does not clone a portfolio page drawer', () => {
    expect(sheet).not.toContain('OsSlideOverScreen');
    expect(sheet).not.toContain('page-drawer');
  });
});

describe('PersonPeekGestures contract', () => {
  it('uses one label per act, clear middots, and parent relationship', () => {
    expect(gestures).toContain('person-peek-gesture-sep');
    expect(gestures).toContain('Stand');
    expect(gestures).toContain('Step back');
    expect(gestures).toContain('Endorse');
    expect(gestures).toContain('Support');
    expect(gestures).toContain('Message');
    expect(gestures).toContain('PersonPeekRelationship');
    expect(gestures).not.toContain('useViewerRelationship');
    expect(gestures).not.toContain('StandingToggle');
    expect(gestures).not.toContain('portfolio-identity-gesture');
  });
});
