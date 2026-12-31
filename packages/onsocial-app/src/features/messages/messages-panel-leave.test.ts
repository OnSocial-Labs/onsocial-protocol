import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'messages-panel.tsx'),
  'utf8'
);

describe('messages inbox Back', () => {
  it('falls back to the profile that opened Messages, otherwise Home', () => {
    expect(src).toContain('function messagesInboxLeaveHref');
    expect(src).toContain('profileFaceAccountId(previous)');
    expect(src).toContain('backFallbackHref={messagesBackHref}');
    expect(src).not.toMatch(
      /title="Messages"[\s\S]{0,180}backFallbackHref=\{APP_HOME_PATH\}/
    );
  });
});
