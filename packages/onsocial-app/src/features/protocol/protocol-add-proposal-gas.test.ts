import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  ADD_PROPOSAL_BATCH_GAS,
  ADD_PROPOSAL_GAS,
} from '@/features/protocol/protocol-create';

const here = dirname(fileURLToPath(import.meta.url));
const createSrc = readFileSync(join(here, 'protocol-create.ts'), 'utf8');
const actSrc = readFileSync(join(here, 'protocol-act.ts'), 'utf8');

describe('add_proposal outer gas', () => {
  it('leans single submit under the wallet High Gas banner', () => {
    expect(ADD_PROPOSAL_GAS).toBe('100000000000000');
    expect(BigInt(ADD_PROPOSAL_GAS)).toBeLessThan(300_000_000_000_000n);
    expect(ADD_PROPOSAL_BATCH_GAS).toBe('120000000000000');
    // Two batched actions stay under ~300 TGas total.
    expect(BigInt(ADD_PROPOSAL_BATCH_GAS) * 2n).toBeLessThanOrEqual(
      300_000_000_000_000n
    );
    expect(createSrc).toContain(
      'payloads.length === 1 ? ADD_PROPOSAL_GAS : ADD_PROPOSAL_BATCH_GAS'
    );
  });

  it('wires kind-aware act_proposal gas under the High Gas banner', () => {
    expect(actSrc).toContain('resolveActProposalGas');
    expect(actSrc).toContain("export const ACT_PROPOSAL_GAS_VOTE = '100000000000000'");
    expect(actSrc).toContain("export const ACT_PROPOSAL_GAS_MAX = '280000000000000'");
    expect(actSrc).not.toContain(
      "const DAO_ACT_PROPOSAL_GAS = '300000000000000'"
    );
  });
});
