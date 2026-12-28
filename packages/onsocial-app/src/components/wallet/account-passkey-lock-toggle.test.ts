import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const partsSrc = readFileSync(join(here, 'account-card-parts.tsx'), 'utf8');
const gateSrc = readFileSync(
  join(here, '../app-passkey-lock-gate.tsx'),
  'utf8'
);

describe('Passkey lock chrome', () => {
  it('adds the wallet switch as a shared surface row', () => {
    expect(partsSrc).toContain('Passkey lock');
    expect(partsSrc).toContain('<AccountToggleRow');
    expect(partsSrc).toMatch(/<OsSurfaceRow[\s\S]*?checked=\{checked\}/);
    expect(partsSrc).toContain('checked={passkeyLockEnabled}');
    expect(partsSrc).not.toContain('account-action-toggle os-disabled-ink');
    expect(partsSrc).toContain('Off for this device');
  });

  it('asks for the existing passkey on the lock screen', () => {
    expect(gateSrc).toContain('Unlock passkey');
    expect(gateSrc).toContain('OsSheetAction');
    expect(gateSrc).toContain('Unlock with the passkey for this device.');
  });
});
