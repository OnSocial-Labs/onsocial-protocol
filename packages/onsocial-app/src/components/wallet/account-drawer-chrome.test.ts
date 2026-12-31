import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = join(here, '../../..');

function readApp(relativePath: string): string {
  return readFileSync(join(appRoot, relativePath), 'utf8');
}

describe('account drawer identity', () => {
  it('centers the avatar on both rows and keeps the name link on row 1', () => {
    const chrome = readApp('src/components/wallet/account-drawer-chrome.tsx');
    const globals = readApp('src/app/globals.css');
    expect(chrome).toContain('account-drawer-avatar-link');
    expect(chrome).toContain('className="account-drawer-face"');

    const identityAt = globals.indexOf('  .account-drawer-identity {');
    const avatarLinkAt = globals.indexOf('  .account-drawer-avatar-link {');
    const faceAt = globals.indexOf('  .account-drawer-face {');
    expect(identityAt).toBeGreaterThan(-1);
    expect(avatarLinkAt).toBeGreaterThan(identityAt);
    expect(faceAt).toBeGreaterThan(avatarLinkAt);

    const identityBlock = globals.slice(identityAt, avatarLinkAt);
    const avatarLinkBlock = globals.slice(avatarLinkAt, faceAt);
    const faceBlock = globals.slice(faceAt, faceAt + 360);

    expect(identityBlock).toContain(
      'grid-template-rows: minmax(var(--os-avatar-nav, 1.85rem), auto) auto'
    );
    expect(avatarLinkBlock).toContain('grid-row: 1 / span 2');
    expect(avatarLinkBlock).toContain('align-self: center');
    expect(faceBlock).toContain('grid-row: 1');
    expect(faceBlock).toContain('pointer-events: none');
    expect(faceBlock).not.toContain('grid-row: 1 / span 2');
  });
});
