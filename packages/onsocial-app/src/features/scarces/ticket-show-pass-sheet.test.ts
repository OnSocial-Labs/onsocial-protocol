import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const sheet = readFileSync(join(here, 'ticket-show-pass-sheet.tsx'), 'utf8');
const css = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('TicketShowPassSheet layout', () => {
  it('reserves when and place so Expired does not jump', () => {
    expect(sheet).toContain('ticket-show-pass-when');
    expect(sheet).toContain('is-reserved');
    expect(sheet).toContain('When');
    expect(sheet).toContain('Place');
    expect(sheet).toContain('ticket-show-pass-status-slot');
  });

  it('keeps the white QR plate for a code or owner prepare only', () => {
    expect(sheet).toContain('showPassQrPlate');
    expect(sheet).toContain('showPassQrHint');
    expect(sheet).toContain('preparingOwnerCode');
    expect(sheet).toContain('ticket-show-pass-qr-note');
    expect(sheet).toContain('visibilitychange');
    expect(sheet).toContain('passRefreshKey');
    expect(sheet).toContain('savedTicketPassDoorEligible');
    expect(sheet).toContain('restoreViewerSocialSession');
    expect(sheet).toContain('TICKET_PASS_VERIFY_FAILED');
    expect(sheet).toContain('size="sm"');
    expect(sheet).toContain('row-compact');
    expect(sheet).not.toContain('recoveryNote');
    expect(sheet).toContain('borderless');
    expect(sheet).toContain('ready={!accessPending}');
    expect(css).toContain('--pass-qr-commit-fill');
    expect(css).toContain('--pass-qr-commit-ink');
    expect(sheet).toContain('TICKET_PASS_ALLOW_ACCESS');
    expect(sheet).toContain('OsSheetAction');
    expect(sheet).toContain('is-recovery');
    expect(sheet).toContain('accessPendingRef');
    expect(sheet).toContain('passRecoveryStickyRef');
    expect(sheet).toContain('activeRecoveryKind');
    expect(sheet).toContain('commitPassRecoveryKind');
    expect(sheet).toContain('ticketPassRecoveryHint');
    expect(sheet).toContain('TICKET_PASS_TRY_AGAIN');
    expect(sheet).toContain('handleVerifyRetry');
    expect(sheet).toContain('plateRecoveryOpen');
    expect(sheet).toContain('doorChecking');
    expect(sheet).toContain('PulsingDots');
    expect(sheet).toContain('ticket-show-pass-qr-pending');
    expect(sheet).not.toContain('Only the pass owner can save this pass.');
    expect(css).toContain('.ticket-show-pass-qr-note');
    expect(css).toContain('.ticket-show-pass-when.is-reserved');
  });

  it('latches holder face across reopen and only resets on token change', () => {
    expect(sheet).toContain('Keep latched holder face across reopen');
    expect(sheet).toMatch(/useEffect\(\(\) => \{[\s\S]*?setHolderFace\(null\)/);
    expect(sheet).toContain('}, [tokenId]);');
  });

  it('enlarges the live QR in DropArtOverlay like cover', () => {
    expect(sheet).toContain('ticket-show-pass-qr--zoom');
    expect(sheet).toContain('setQrEnlargeOpen(true)');
    expect(sheet).toContain('ticket-show-pass-qr-zoom');
    expect(sheet).toContain('Enlarge pass code');
    expect(css).toContain('button.ticket-show-pass-qr--zoom');
    expect(css).toContain('.ticket-show-pass-qr-zoom');
  });

  it('leaves the summon dock with the place under the pass', () => {
    expect(sheet).not.toContain('keepDock');
  });

  it('keeps the prop title over late status metadata', () => {
    expect(sheet).toContain(
      "(title.trim() || status?.title?.trim() || 'Pass')"
    );
    expect(sheet).not.toContain('(status?.title ?? title)');
  });

  it('clears presentation pending ref even when register is cancelled', () => {
    expect(sheet).toContain('presentationPendingRef');
    expect(sheet).toContain('endPassPrepare');
    expect(sheet).toMatch(
      /} finally \{[\s\S]*?if \(cancelled\) \{[\s\S]*?presentationPendingRef\.current = false;/
    );
    expect(sheet).toContain('qrRevealed');
    expect(sheet).toContain('savedTicketPassDoorEligible');
    expect(sheet).not.toMatch(
      /if \(!open \|\| presentationPendingRef\.current\) return/
    );
  });

  it('copies with a green tick and shares with ShareIcon', () => {
    expect(sheet).toContain('CheckIcon');
    expect(sheet).toContain('ShareIcon');
    expect(sheet).toContain('ticket-show-pass-code-tick');
    expect(sheet).toContain('sharePicture');
    expect(sheet).not.toContain("codeCopied ? 'Copied'");
    expect(sheet).not.toContain('Saving…');
    expect(sheet).not.toContain('Downloading…');
    expect(sheet).not.toContain('PortfolioLocationMark');
    expect(sheet).not.toContain('Place · {placeLabel}');
    expect(css).toContain('justify-content: flex-start');
    expect(css).toContain('ticket-show-pass-mark-seat');
    expect(css).toContain('100svh - 24.5rem');
    expect(css).toMatch(
      /\.mage-stroke-icon\.ticket-show-pass-code-tick\s*\{[\s\S]*?protocol-green/
    );
  });
});
