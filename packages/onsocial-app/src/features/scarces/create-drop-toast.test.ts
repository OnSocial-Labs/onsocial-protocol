import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const panel = readFileSync(join(__dirname, 'create-drop-panel.tsx'), 'utf8');
const globals = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8');

describe('create drop commit failures', () => {
  it('routes chain / pin upload failures to the toast, not the form card', () => {
    expect(panel).toContain('txToastError.createCollectionFailed');
    expect(panel).toContain("type: 'error'");
    // Final create catch must toast.
    const createCatch = panel.slice(
      panel.lastIndexOf('if (isWalletUserCancellation(cause))')
    );
    expect(createCatch).toContain('setTxResult');
    expect(createCatch).toContain('setError(null)');
    expect(createCatch).not.toMatch(
      /setError\(\s*\n?\s*cause instanceof Error/
    );
  });
});

describe('create drop deal line', () => {
  it('wraps the spoken deal line and scrolls fields from form focus capture', () => {
    expect(panel).toContain('className="drop-create-deal-lead"');
    expect(panel).toContain('scrollMobileFieldIntoView(event.target)');
    expect(panel).not.toContain('useMobileFieldFocusScroll');
    expect(globals).toMatch(
      /\.drop-create-deal-line\s*\{[^}]*flex-wrap:\s*wrap/s
    );
  });
});

describe('create drop field drawers', () => {
  it('focuses type-in drawers (Series, Place, Per wallet, Check-ins)', () => {
    expect(panel).toContain('ref={markSheetInitialField}');
    expect(panel).toContain('inputRef={markSheetInitialField}');
    expect(panel.match(/ref=\{markSheetInitialField\}/g)?.length).toBe(2);
    expect(panel.match(/inputRef=\{markSheetInitialField\}/g)?.length).toBe(2);
    expect(panel).not.toContain('dropIdRef');
    expect(panel).not.toContain('seriesFieldRef');
    expect(panel).not.toContain('placeFieldRef');
    expect(panel).not.toContain("extraSheet === 'dropId'");
    expect(panel).not.toMatch(/extraSheet !== 'dropId'[\s\S]*?\}, 360\);/);
  });
});

describe('create drop header commit', () => {
  it('opens the summary as Review; Publish stays on the confirm sheet', () => {
    expect(panel).toMatch(
      /needsWalletConfirm\s*\?\s*'Continue'\s*:\s*'Review'/
    );
    expect(panel).toContain('void openStartConfirm()');
    expect(panel).not.toMatch(
      /needsWalletConfirm\s*\?\s*'Continue'\s*:\s*'Publish'/
    );
  });
});
