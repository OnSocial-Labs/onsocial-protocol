import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const sheet = readFileSync(
  join(here, 'portfolio-listing-actions-sheet.tsx'),
  'utf8'
);
const marks = readFileSync(
  join(here, 'portfolio-owner-payout-marks.tsx'),
  'utf8'
);

describe('listing actions handoff', () => {
  it('replaces the list when Buy, Bid, or Offers opens', () => {
    expect(sheet).toContain('replaceSheet()');
    expect(sheet).not.toContain('setSheetHandoff');
    expect(sheet).toContain('beginHandoff()');
    expect(sheet).toContain('{handedOff ? null : (');
    expect(sheet).toContain('if (!next) finishHandoff()');
    expect(sheet).toContain('<ScarceBuySheet');
    expect(sheet).toContain('<ScarceBidSheet');
    expect(sheet).toContain('<ScarceOffersSheet');
  });

  it('returns to the Listings list when the detail closes', () => {
    expect(sheet).toContain(
      '// Return to the Listings list that opened this detail.'
    );
    expect(sheet).toContain('handedOffRef.current = false;');
  });

  it('shows a load failure with Retry and drops the duplicate empty subtitle', () => {
    expect(sheet).toContain('Couldn’t load listings.');
    expect(sheet).not.toContain('Couldn’t load listing actions.');
    expect(sheet).not.toContain('Nothing pending');
    expect(sheet).toContain(
      '<OsEmptyAction onClick={retryLoad}>Retry</OsEmptyAction>'
    );
  });

  it('uses the Manage menu for seller listings', () => {
    expect(sheet).toContain('<CollectiblesHoldingRowMenu');
    expect(sheet).toContain('showOpenInMarket={false}');
    expect(sheet).toContain('onTransfer={() => onTransfer(manageItem)}');
    expect(sheet).not.toContain('Keep listing');
  });

  it('confirms a lazy listing with the shared confirmation', () => {
    expect(sheet).toContain('lazyListing');
    expect(sheet).toContain('onCancelListing={() => onOpenConfirm(item)}');
    expect(sheet).toContain('<OsActionDrawerConfirm');
    expect(sheet).toContain('label="Cancel listing"');
    expect(sheet).toContain('body="This listing comes off Market."');
    expect(sheet).toContain('variant="danger"');
  });

  it('keeps the host mounted until the replacement sheet closes', () => {
    expect(marks).toContain('showListings || listingsOpen');
  });
});
