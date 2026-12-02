import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const panel = readFileSync(join(__dirname, 'create-drop-panel.tsx'), 'utf8');

describe('create drop commit failures', () => {
  it('routes chain / pin upload failures to the toast, not the form card', () => {
    expect(panel).toContain('txToastError.createCollectionFailed');
    expect(panel).toContain("type: 'error'");
    // Final create catch must toast.
    const createCatch = panel.slice(
      panel.lastIndexOf('if (isWalletUserCancellation(cause))')
    );
    expect(createCatch).toContain('setTxResult');
    expect(createCatch).toContain('setError(null)');
    expect(createCatch).not.toMatch(
      /setError\(\s*\n?\s*cause instanceof Error/
    );
  });
});
