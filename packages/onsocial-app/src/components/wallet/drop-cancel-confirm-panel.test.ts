import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const panelSrc = readFileSync(
  join(here, 'drop-cancel-confirm-panel.tsx'),
  'utf8'
);

describe('DropCancelConfirmPanel money seat', () => {
  it('uses AmountField for refund NEAR (mono seat)', () => {
    expect(panelSrc).toContain('Refund per ticket (NEAR)');
    expect(panelSrc).toContain('<AmountField');
    expect(panelSrc).toContain('DROP_CANCEL_NEAR_INPUT_DECIMALS');
    expect(panelSrc).not.toMatch(
      /Refund per ticket \(NEAR\)[\s\S]*?inputMode="decimal"/
    );
  });
});
