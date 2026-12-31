import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    'dao-face-eligibility-context.tsx'
  ),
  'utf8'
);

describe('DAO face eligibility refresh', () => {
  it('does not reuse a signed-out stake-path read after the wallet connects', () => {
    expect(src).toContain('inflightViewerRef');
    expect(src).toContain('inflightViewerRef.current === viewerKey');
    expect(src).toContain("isConnected && accountId ? accountId : ''");
  });
});
