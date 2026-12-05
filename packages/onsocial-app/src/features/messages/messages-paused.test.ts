import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appSrc = join(dirname(fileURLToPath(import.meta.url)), '../..');

describe('messages paused until v3', () => {
  it('paints the shared empty state and does not call the v2 mailbox', () => {
    const page = readFileSync(
      join(appSrc, 'app/(app)/messages/page.tsx'),
      'utf8'
    );
    expect(page).toContain('standing-panel-empty-state');
    expect(page).toContain('Messages are coming back soon.');
    expect(page).not.toContain('MessagesPanel');
    expect(page).not.toContain('client.dm');
    expect(page).not.toContain('Suspense');
  });
});
