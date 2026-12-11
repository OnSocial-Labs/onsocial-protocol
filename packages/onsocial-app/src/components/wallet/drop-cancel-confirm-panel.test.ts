import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  dropCancelApplyQuotedNear,
  dropCancelNearSeedFromAsk,
} from '@/features/scarces/drop-refund';
import { dropCancelConfirmCopy } from '@/lib/drop-cancel-confirm-copy';

const here = dirname(fileURLToPath(import.meta.url));
const panelSrc = readFileSync(
  join(here, 'drop-cancel-confirm-panel.tsx'),
  'utf8'
);
const manageSrc = readFileSync(
  join(
    here,
    '../../features/scarces/collection-owner-manage-menu.tsx'
  ),
  'utf8'
);

describe('DropCancelConfirmPanel money seat', () => {
  it('uses AmountField for refund NEAR and claim days (no native spinners)', () => {
    expect(panelSrc).toContain('Refund per ticket (NEAR)');
    expect(panelSrc).toContain('unit="days"');
    expect(panelSrc).toContain('DROP_CANCEL_NEAR_INPUT_DECIMALS');
    expect(panelSrc).not.toContain('type="number"');
    expect(panelSrc).not.toContain('osFieldBorderedClassName');
  });

  it('keeps the field editable while quoting and soft-prefills', () => {
    expect(panelSrc).toContain('dropCancelApplyQuotedNear');
    expect(panelSrc).toContain('nearPristineRef');
    expect(panelSrc).toContain('cancelLabel="Keep minting"');
    expect(panelSrc).not.toContain('quoteBlocking');
    expect(panelSrc).not.toContain('disabled={pending || quoteBlocking}');
  });

  it('starts attendance and quote only when Cancel is open', () => {
    expect(manageSrc).toMatch(
      /\{cancelOpen \? \(\s*<DropCancelConfirmPanel/
    );
  });

  it('does not claim a zero pool while a dollar quote is pending', () => {
    expect(
      dropCancelNearSeedFromAsk({ priceNear: '0', usdE6: '2500000' })
    ).toBe('0');
    expect(
      dropCancelConfirmCopy({
        title: 'Show',
        refundableCount: 1,
        depositNearLabel: '0',
        claimDays: 90,
        poolPending: true,
      }).body
    ).not.toMatch(/No refund pool/);
    expect(
      dropCancelApplyQuotedNear({ pristine: true, quotedNear: '0.8' })
    ).toBe('0.8');
  });
});
