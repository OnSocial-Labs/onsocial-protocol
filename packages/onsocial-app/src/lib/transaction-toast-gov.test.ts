import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  txToastGovError,
  txToastGovSuccess,
} from '@/lib/transaction-toast-copy';

describe('gov propose toast voice', () => {
  it('keeps propose success as a short guild-style one-liner', () => {
    expect(txToastGovSuccess.actionProposed('Hub')).toBe('Hub proposed.');
    expect(txToastGovSuccess.actionProposed('Post')).toBe('Post proposed.');
    expect(txToastGovSuccess.daoChangeConfigProposed).toBe(
      'Profile change proposed.'
    );
    expect(txToastGovSuccess.daoProfileProposed).toBe('Profile proposed.');
    expect(txToastGovError.actionFailed('Hub')).toBe('Hub failed.');
  });

  it('does not teach Approve in propose success toasts', () => {
    const root = join(__dirname, '..');
    const files = [
      'features/scarces/create-app-panel.tsx',
      'features/scarces/submit-hub-dao-proposal.ts',
      'features/home/submit-dao-post-proposal.ts',
      'features/protocol/dao-boost-sheet.tsx',
      'components/portfolio/portfolio-dao-org-chrome.tsx',
      'hooks/use-apply-mood.ts',
    ];
    for (const rel of files) {
      const src = readFileSync(join(root, rel), 'utf8');
      expect(src).not.toContain('Approve to ');
      expect(src).toContain('actionProposed');
    }
  });
});
