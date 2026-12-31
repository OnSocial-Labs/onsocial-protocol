import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = join(__dirname);
const composer = readFileSync(
  join(here, 'portfolio-personal-composer.tsx'),
  'utf8'
);
const hook = readFileSync(
  join(here, '../../features/home/use-personal-composer.tsx'),
  'utf8'
);

describe('DAO article / post compose on portfolio', () => {
  it('registers the pen for council Call propose, not only page ownership', () => {
    expect(composer).toContain('canProposeCall');
    expect(composer).toContain('useKnownWalletAccount');
    expect(composer).toContain('faceDaoAccountId');
    expect(composer).toContain('canComposeOnPage ? openPost : null');
    expect(composer).toContain('Boolean(knownAccount)');
    expect(composer).not.toMatch(/if \(!isOwner\) return null/);
  });

  it('defaults openPost to As DAO when the face DAO is eligible', () => {
    expect(hook).toContain('faceDaoAccountId');
    expect(hook).toContain('COMPOSER_AUTHOR_DAO');
    expect(hook).toContain('setSelectedDaoId(faceDaoId)');
    expect(hook).toContain('Propose article as DAO?');
  });

  it('closes the open composer when the signed-in account changes', () => {
    expect(hook).toContain('composerAccountRef');
    expect(hook).toContain('resetComposerState()');
    expect(hook).toMatch(
      /composerAccountRef[\s\S]*resetComposerState\(\);[\s\S]*\[accountId, resetComposerState\]/
    );
  });
});
