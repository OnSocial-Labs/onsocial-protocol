import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const sheetSrc = readFileSync(join(here, 'protocol-action-sheet.tsx'), 'utf8');
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('ProtocolActionSheet vote actions', () => {
  it('uses solid action chrome; order Reject · Remove · Approve', () => {
    expect(sheetSrc).toMatch(
      /variant="danger"\s*\n\s*className="protocol-vote-remove"/
    );
    expect(sheetSrc).toContain(
      'This votes Remove and cannot be undone. Deletes only if enough Remove votes; otherwise Rejected.'
    );
    expect(sheetSrc).toContain('requestRemove');
    expect(sheetSrc).not.toContain('protocol-action-remove');

    // Footer order: Reject, then {removeAction}, then Approve (rightmost).
    const footerStart = sheetSrc.indexOf('protocol-vote-sheet-actions');
    expect(footerStart).toBeGreaterThan(0);
    const footer = sheetSrc.slice(footerStart, footerStart + 1600);
    const rejectAt = footer.indexOf("onClick={() => onAct('VoteReject')}");
    const removeAt = footer.indexOf('{removeAction}');
    const approveAt = footer.indexOf("onClick={() => onAct('VoteApprove')}");
    expect(rejectAt).toBeGreaterThan(0);
    expect(removeAt).toBeGreaterThan(rejectAt);
    expect(approveAt).toBeGreaterThan(removeAt);

    expect(globalsCss).toContain(
      'Vote sheet CTAs — app action solids (primary / danger).'
    );

    const removeStart = globalsCss.indexOf(
      '.os-sheet-action--danger.protocol-vote-remove'
    );
    expect(removeStart).toBeGreaterThan(0);
    const removeBlock = globalsCss.slice(removeStart, removeStart + 360);
    expect(removeBlock).toContain('--os-action-danger-solid:');
    expect(removeBlock).toContain('var(--protocol-amber');
    expect(removeBlock).toContain('--os-action-danger-solid-ink: #111827');
  });
});
