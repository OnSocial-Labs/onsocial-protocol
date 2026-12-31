import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = dirname(fileURLToPath(import.meta.url));
const marks = readFileSync(
  join(dir, 'load-owner-payout-marks-server.ts'),
  'utf8'
);
const route = readFileSync(
  join(dir, '../app/api/profile/support-balance/route.ts'),
  'utf8'
);
const transport = readFileSync(join(dir, 'app-near-rpc-transport.ts'), 'utf8');
const view = readFileSync(join(dir, 'app-near-rpc.ts'), 'utf8');
const boot = readFileSync(join(dir, '../instrumentation.ts'), 'utf8');

describe('owner payout first paint reads', () => {
  it('loads Boost and gift through the shared view helper', () => {
    expect(marks).toContain('viewNearContract');
    expect(route).toContain('viewNearContract');
    expect(view).toContain('getAppNearRpc');
    expect(transport).toContain('/api/near/rpc');
    expect(transport).toContain('bindAppServerNearRpc');
    expect(transport).not.toContain('createConfiguredNearRpc');
    expect(transport).not.toContain('near-rpc-bff');
    expect(boot).toContain('bindAppServerNearRpc');
    expect(boot).toContain('getActiveServerNearRpc');
    expect(marks).toContain('enrich: false');
  });
});
