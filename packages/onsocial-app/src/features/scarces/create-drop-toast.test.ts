import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const panel = readFileSync(join(__dirname, 'create-drop-panel.tsx'), 'utf8');
const globals = readFileSync(join(__dirname, '../../app/globals.css'), 'utf8');
const css = readFileSync(join(__dirname, 'drop-create-spacing.css'), 'utf8');
const page = readFileSync(
  join(__dirname, '../../app/(app)/drops/create/page.tsx'),
  'utf8'
);
const toastCopy = readFileSync(
  join(__dirname, '../../lib/transaction-toast-copy.ts'),
  'utf8'
);

describe('create drop commit failures', () => {
  it('routes chain / pin upload failures to the toast, not the form card', () => {
    expect(panel).toContain('txToastError.createCollectionFailed');
    expect(panel).toContain("type: 'error'");
    // An upload failure names the upload, not the publish.
    // Every media pin fails through one helper with one toast line.
    expect(panel.match(/txToastError\.dropUploadFailed/g)).toHaveLength(1);
    // Tracks, clip, writing, a cover picked after a resumed pin, large set.
    expect(panel.match(/await pinMedia\(/g)).toHaveLength(5);
    expect(panel).toContain('txToastError.dropCoverUploadFailed');
    expect(panel).not.toContain(
      "'Could not upload the drop cover. Try again.'"
    );
    expect(toastCopy).toContain(
      "dropUploadFailed: 'Could not upload your files.'"
    );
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

  it('rolls a fresh drop ID when another drop took this one', () => {
    const chainFailure = panel.slice(
      panel.indexOf('let idTaken = false'),
      panel.indexOf('clearDropPinDraft();\n        clearDropFormDraft')
    );
    expect(chainFailure).toContain('isDropIdTakenError(message)');
    expect(chainFailure).toContain('setIdSuffix(randomDropIdSuffix())');
    expect(chainFailure).toContain('txToastError.dropIdTaken');
    const walletFailure = panel.slice(
      panel.lastIndexOf('if (isWalletUserCancellation(cause))')
    );
    expect(walletFailure).toContain('isDropIdTakenError(');
    expect(walletFailure).toContain('setIdSuffix(randomDropIdSuffix())');
    expect(walletFailure).toContain('txToastError.dropIdTaken');
    expect(toastCopy).toContain('dropIdTaken:');
  });

  it('says a refusing hub on the page from open, not in a toast', () => {
    expect(panel).not.toContain('txToastError.hubNotFound');
    expect(panel).not.toContain('txToastError.hubCreateNotAllowed');
    expect(toastCopy).not.toMatch(/\bhub(NotFound|CreateNotAllowed):/);
    expect(panel).toContain('setHubBlocked(hubBlockedLine(hub));');
    expect(panel).toMatch(
      /data-drop-create-error=\{hubBlocked \? '' : undefined\}/
    );
    expect(panel).toContain(
      'ready={!hubBlocked && (canSubmit || needsWalletConfirm)}'
    );
  });
});

describe('create drop field errors', () => {
  const review = panel.slice(
    panel.indexOf('const openStartConfirm = useCallback'),
    panel.indexOf('const executeStartDrop')
  );

  it('shows each mistake at its section, not a card under the form', () => {
    expect(panel).not.toContain('guild-form-error');
    expect(panel).not.toContain('errorRef');
    expect(panel).toContain('data-drop-create-error=""');
    expect(panel).toContain('role="alert"');
    for (const field of [
      'media',
      'bookPdf',
      'title',
      'event',
      'access',
      'royalty',
      'sale',
    ]) {
      expect(panel).toContain(`{fieldError('${field}')}`);
    }
    expect(panel).toMatch(
      /querySelector<HTMLElement>\(\s*reviewed[\s\S]*?: '\[data-drop-create-error\]'\s*\)[\s\S]*?block: 'nearest'/
    );
    expect(panel).not.toMatch(/setError\(\s*['`]/);
  });

  it('marks missing fields red instead of a catch-all sentence', () => {
    expect(panel).not.toContain('Add a title, cover art, and supply');
    for (const said of [
      'Add a title.',
      'Set when the event ends.',
      'Add a location.',
      'Set when access ends.',
      'Add artwork for the drop.',
    ]) {
      expect(panel).not.toContain(said);
    }
    for (const mark of [
      'missing={missing?.eventEnds}',
      'missing={missing?.location}',
      'missing={missing?.accessEnds}',
      'invalid={missing?.supply}',
      'aria-invalid={missing?.title || undefined}',
      "data-drop-create-missing={missing?.art ? '' : undefined}",
      "'Cover required'",
      "'Artwork required'",
    ]) {
      expect(panel).toContain(mark);
    }
    // A button cannot carry aria-invalid; its own label names what is missing.
    expect(panel).not.toContain('aria-invalid={missing?.art');
    expect(panel).toContain(
      "'[data-drop-create-error], [data-drop-create-missing]'"
    );
    const order = [
      'setReviewTriedKind(templateId);',
      'if (!title.trim()) return;',
      'if (title.trim().length < DROP_TITLE_MIN) {',
      'if (template.requiresEventEnd && !eventEnds) return;',
      'if (isTicket && !normalizePlaceSlug(placeDraft)) return;',
      'if (transferable && resolvedRoyaltyBps == null) return;',
      'if (!canSubmit) return;',
    ].map((needle) => {
      const at = review.indexOf(needle);
      expect(at, needle).toBeGreaterThan(-1);
      return at;
    });
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('clears a red line when its field is edited', () => {
    expect(panel).toContain("clearErrorFor('event', 'sale', 'access');");
    expect(panel).toMatch(
      /setTitle\(event\.target\.value\);\s*clearErrorFor\('title'\);/
    );
    expect(panel).toMatch(
      /setPlaceDraft\(event\.target\.value\);\s*clearErrorFor\('event'\);/
    );
    expect(panel).toMatch(
      /clearErrorFor\('royalty'\);\s*openExtraSheet\('royalty'\);/
    );
  });

  it('focuses the first problem and respects reduced motion', () => {
    expect(panel).toContain('focusTarget.focus({ preventScroll: true });');
    expect(panel).not.toMatch(/behavior: 'smooth'/);
    expect(
      panel.match(/behavior: prefersReducedMotion\(\) \? 'auto' : 'smooth'/g)
    ).toHaveLength(1);
    expect(panel).toContain('tabIndex={-1}');
  });

  it('asks for royalty only while the drop can resell, as a mark', () => {
    expect(panel).not.toContain('Enter a royalty between 0 and 50%.');
    expect(panel).toContain('(!transferable || resolvedRoyaltyBps != null) &&');
    expect(panel).toContain(
      'if (transferable && resolvedRoyaltyBps == null) return;'
    );
    expect(panel).toContain(
      'royalty: transferable && resolvedRoyaltyBps == null,'
    );
    expect(panel).toContain('missing={missing?.royalty}');
    expect(panel).not.toContain('resolvedRoyaltyBps ?? royaltyBps');
  });

  it('caps the cover piece at the set size and marks an empty writing file', () => {
    expect(panel).toMatch(
      /setCoverSeatInput\(\s*dropCreateSupplyInput\(\s*value,\s*supplyValid \? supply : MAX_SET_PIECES/
    );
    expect(panel).not.toContain('Add a file for this issue.');
    expect(panel).toContain('if (chapterFiles.length === 0) return;');
    expect(panel).toMatch(
      /missing\?\.writing\s*\?\s*dropCreateAttachMissing\(writingAttachKind\)/
    );
    expect(panel).not.toContain('aria-invalid={missing?.writing');
  });

  it('marks empty tracks and an empty set instead of a red line', () => {
    expect(panel).toContain(
      'tracks: isAudio && !pinnedMusic && trackFiles.length === 0,'
    );
    expect(panel).toMatch(
      /missing\?\.tracks\s*\?\s*dropCreateAttachMissing\(audioAttachKind\)/
    );
    expect(panel).toContain('if (trackFiles.length === 0) return;');
    expect(panel).toMatch(/missing\?\.set \? 'Set required'/);
    expect(panel).toContain('if (variationFiles.length === 0) return;');
  });

  it('marks the Sale row when an allowlist has no open time', () => {
    expect(panel).toMatch(
      /saleOpens: dropCreateAllowlistNeedsSaleOpen\(\s*draftAllowlist\.length,\s*startTime\s*\),/
    );
    expect(panel).toContain('missing={missing?.saleOpens}');
    expect(panel).not.toContain('saleRowRef');
    expect(css).not.toContain('.drop-create-sale-row.is-required');
  });

  it('speaks the studio, collage, and set lines plainly', () => {
    expect(panel).not.toContain('Finish your set in the studio.');
    expect(panel).not.toContain('drop-generated-note');
    expect(panel).toContain("'Wait for the cover collage to finish.'");
    expect(panel).not.toMatch(/Pick \$\{range\}/);
    expect(panel).toContain('title.trim().length >= DROP_TITLE_MIN &&');
    expect(panel).not.toContain('Use at least 3 letters or numbers');
  });

  it('keeps Review tappable and ready only when a ticket has a location', () => {
    expect(panel).toMatch(
      /disabled=\{pending\}\s*onClick=\{\(\) => \{\s*void openStartConfirm\(\);/
    );
    expect(panel).toContain(
      '(!isTicket || Boolean(normalizePlaceSlug(placeDraft))) &&'
    );
    expect(panel).toContain('setReviewTriedKind(null);');
    expect(globals).toMatch(
      /\.drop-schedule-cell\.is-missing \.drop-schedule-cell-value[\s\S]*?color: var\(--signal-error/
    );
  });

  it('keeps rejected set picks on the page, not in a toast', () => {
    expect(panel).not.toContain('txToastError.variation');
    expect(toastCopy).not.toMatch(/\bvariation[A-Z]\w*:/);
    expect(panel).toContain("message: 'All set images must share one format.'");
  });
});

describe('create drop drawer close', () => {
  const split = readFileSync(
    join(__dirname, 'scarce-royalty-split-sheet.tsx'),
    'utf8'
  );
  const allowlist = readFileSync(
    join(__dirname, 'collection-allowlist-manager.tsx'),
    'utf8'
  );

  it('keeps a valid split on close and asks before dropping a broken one', () => {
    expect(split).toContain('onClose={closeFromChrome}');
    expect(split).toMatch(/if \(dirty && canSave\) \{\s*handleSave\(\);/);
    expect(split).toContain('dirty: dirty && !canSave,');
    expect(split).toContain('<DiscardConfirmSheet');
  });

  it('applies a draft allowlist on close; an on-chain list saves by button', () => {
    expect(allowlist).toContain('onClose={closeFromChrome}');
    expect(allowlist).toMatch(
      /if \(isDraft && isDirty && canPrimary\) \{\s*void handleSave\(\);/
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
      /!isConnected && !\(isLoading && signedInHint\)\s*\?\s*'Connect'\s*:\s*'Review'/
    );
    expect(page).toContain('signedInHint={hintAccountId != null}');
    expect(panel).toContain('void openStartConfirm()');
    expect(panel).not.toContain("'Continue'");
    expect(panel).not.toContain("'Publish'");
  });

  it('never speaks pinned, ready to sign, or start the drop', () => {
    expect(panel).not.toMatch(/ready to sign/i);
    expect(panel).not.toMatch(/start the drop/i);
    expect(panel).not.toMatch(/\b[Pp]inned ·/);
  });
});
