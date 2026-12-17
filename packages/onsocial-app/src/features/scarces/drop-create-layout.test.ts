import { describe, expect, it } from 'vitest';
import {
  DROP_CREATE_SECTION_ORDER,
  dropCreateAttachAction,
  dropCreateMediumExtra,
  dropCreateAttachHint,
  dropCreateDescriptionOpen,
  dropCreateDescriptionPlaceholder,
  dropCreateDescriptionToggle,
  dropCreateBookPdfPlacement,
  dropCreateDealDraftDirty,
  dropCreatePriceFields,
  dropCreatePriceSummary,
  dropCreateDesignDraftDirty,
  dropCreateLeaveFieldsDirty,
  dropCreateMoreToggle,
  dropCreateRoyaltyDraftDirty,
  dropCreateDealShowsSupplyField,
  dropCreateSetDealCount,
  dropCreateSetDealLabel,
  dropCreatePiecePickerClass,
  dropCreateAllowlistSummary,
  dropCreateExtraHint,
  dropCreateExtraRowLabel,
  dropCreateFacetsSummary,
  dropCreateOptionalSummary,
  dropCreatePlaceSummary,
  DROP_CREATE_CHECK_INS_HINT,
  DROP_CREATE_PASS_CHECK_INS_HINT,
  dropCreateCheckInsCount,
  dropCreateCheckInsHint,
  dropCreatePassCheckInsSummary,
  dropCreateDraftMaxRedeems,
  dropCreateMaxRedeemsAfterKind,
  dropCreateMaxRedeemsPayload,
  dropCreateMaxRedeemsValid,
  dropCreatePassMaxRedeemsCommit,
  dropCreateRenewalsChoice,
  dropCreateRenewalsHint,
  dropCreateRenewalsSummary,
  dropCreateRightsFromTemplate,
  dropCreateDiscardSeed,
  dropCreateSeed,
  dropCreateRoyaltySummary,
  dropCreatePerWalletInput,
  dropCreatePerWalletSummary,
  dropSetReorderIntent,
  dropSetSourcePath,
  dropSetSourceSwitchIsNoop,
  dropCreateAllowlistNeedsSaleOpen,
  dropCreateSaleWindowSummary,
  dropCreateSaleCloseDisplay,
  dropCreateSaleCloseShown,
  dropCreateSaleReviewSummary,
  dropCreateSaleCloseEmptyLabel,
  DROP_CREATE_COUPON_EARLIER_CLOSE_HINT,
  DROP_CREATE_EARLIER_SALE_CLOSE_HINT,
  DROP_CREATE_MEMBERSHIP_EARLIER_CLOSE_HINT,
  dropCreateAccessSaleWindow,
  dropCreateEarlierSaleCloseStays,
  dropCreateTicketSaleWindow,
  dropCreateTransferableSummary,
  dropCreateBurnableSummary,
  dropRightsFacts,
  dropCreateRoyaltyOpen,
  dropCreateScreenTitle,
} from '@/features/scarces/drop-create-layout';
import { DEFAULT_ROYALTY_BPS } from '@/features/scarces/scarce-royalty';

describe('dropCreateScreenTitle', () => {
  it('keeps New drop unless the studio is open', () => {
    expect(dropCreateScreenTitle(false)).toBe('New drop');
    expect(dropCreateScreenTitle(true)).toBe('Design your set');
  });
});

describe('DROP_CREATE_SECTION_ORDER', () => {
  it('puts the work before the name, then the deal, then description', () => {
    expect(DROP_CREATE_SECTION_ORDER).toEqual([
      'work',
      'title',
      'deal',
      'description',
    ]);
  });
});

describe('dropCreateDescriptionOpen', () => {
  it('waits until the maker asks or a draft already has copy', () => {
    expect(dropCreateDescriptionOpen('')).toBe(false);
    expect(dropCreateDescriptionOpen('  ')).toBe(false);
    expect(dropCreateDescriptionOpen('Fans get the print.')).toBe(true);
    expect(dropCreateDescriptionOpen('', true)).toBe(true);
  });
});

describe('dropCreateDescriptionToggle', () => {
  it('stays Description — the chevron opens and closes', () => {
    expect(dropCreateDescriptionToggle()).toBe('Description');
  });
});

describe('dropCreateDescriptionPlaceholder', () => {
  it('says where the line shows, and where a manuscript goes', () => {
    expect(dropCreateDescriptionPlaceholder(false)).toBe(
      'Shown on the drop page.'
    );
    expect(dropCreateDescriptionPlaceholder(true)).toBe(
      'Shown on the drop page. The manuscript uploads separately.'
    );
  });
});

describe('dropCreatePiecePickerClass', () => {
  it('puts empty artwork on the piece, not a studio launch card', () => {
    expect(dropCreatePiecePickerClass()).toBe(
      'drop-cover-picker drop-create-piece'
    );
    expect(dropCreatePiecePickerClass('piece')).toBe(
      'drop-cover-picker drop-create-piece'
    );
    expect(dropCreatePiecePickerClass('studio')).toBe(
      'drop-cover-picker drop-studio-launch'
    );
  });
});

describe('dropCreateAttachAction', () => {
  it('names the empty attach like Add a description, not a form label', () => {
    expect(dropCreateAttachAction('track')).toBe('Add track');
    expect(dropCreateAttachAction('tracks')).toBe('Add tracks');
    expect(dropCreateAttachAction('file')).toBe('Add file');
    expect(dropCreateAttachAction('files')).toBe('Add files');
    expect(dropCreateAttachAction('pdf')).toBe('Add PDF');
  });
});

describe('dropCreateAttachHint', () => {
  it('describes the file to add, and leaves preview and reorder for the list', () => {
    expect(dropCreateAttachHint('single')).toBe(
      'MP3, M4A, WAV, or similar · ≤20 MB'
    );
    expect(dropCreateAttachHint('album', { maxTracks: 30 })).toBe(
      '2–30 tracks · MP3, M4A, WAV, or similar · ≤20 MB each'
    );
    expect(dropCreateAttachHint('issue')).toBe(
      '.md for the reader · PDF ok · ≤500 KB text / 20 MB PDF'
    );
    expect(dropCreateAttachHint('book', { maxChapters: 100 })).toBe(
      '2–100 chapters · .md for reading · ≤500 KB each'
    );
    for (const hint of [
      dropCreateAttachHint('single'),
      dropCreateAttachHint('album', { maxTracks: 30 }),
      dropCreateAttachHint('book', { maxChapters: 100 }),
    ]) {
      expect(hint.toLowerCase()).not.toMatch(/preview|reorder/);
    }
  });
});

describe('dropCreateBookPdfPlacement', () => {
  it('parks the optional PDF in More, not on the first screen', () => {
    expect(dropCreateBookPdfPlacement()).toBe('more');
  });
});

describe('dropCreateMoreToggle', () => {
  it('names the collapsed extras More', () => {
    expect(dropCreateMoreToggle(false)).toBe('More');
    expect(dropCreateMoreToggle(true)).toBe('Hide more');
  });
});

describe('drop create draft dirtiness', () => {
  it('treats a typed supply or price as a draft', () => {
    expect(dropCreateDealDraftDirty('', '')).toBe(false);
    expect(dropCreateDealDraftDirty('  ', '  ')).toBe(false);
    expect(dropCreateDealDraftDirty('5', '')).toBe(true);
    expect(dropCreateDealDraftDirty('', '1')).toBe(true);
    expect(dropCreateDealDraftDirty('', '', 'usd')).toBe(true);
  });

  it('prices a drop in dollars without sending a NEAR ask', () => {
    expect(dropCreatePriceSummary('', 'near')).toBe('Free');
    expect(dropCreatePriceSummary('1', 'near')).toBe('1 NEAR');
    expect(dropCreatePriceSummary('50', 'usd')).toBe('$50');
    expect(dropCreatePriceFields('', 'usd')).toEqual({});
    expect(dropCreatePriceFields('50', 'usd')).toEqual({ priceUsd: '50' });
    expect(dropCreatePriceFields('1', 'near')).toEqual({ priceNear: '1' });
  });

  it('treats a royalty change or split as a draft and leaves the 10% default', () => {
    expect(
      dropCreateRoyaltyDraftDirty({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: false,
        shareCount: 0,
      })
    ).toBe(false);
    expect(
      dropCreateRoyaltyDraftDirty({
        royaltyBps: 500,
        isCustomRoyalty: false,
        shareCount: 0,
      })
    ).toBe(true);
    expect(
      dropCreateRoyaltyDraftDirty({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: true,
        shareCount: 0,
      })
    ).toBe(true);
    expect(
      dropCreateRoyaltyDraftDirty({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: false,
        shareCount: 2,
      })
    ).toBe(true);
  });

  it('leaves a series prefill quiet and notices later field edits', () => {
    const art = {
      id: 'art',
      kind: 'art',
      presets: { transferable: true, renewable: false, maxRedeems: '' },
    };
    const ticket = {
      id: 'ticket',
      kind: 'ticket',
      presets: { transferable: true, renewable: true, maxRedeems: '1' },
    };
    const clean = {
      seriesName: 'Night Roads',
      seriesQuery: 'Night Roads',
      startTime: '',
      endTime: '',
      eventStarts: '',
      eventEnds: '',
      placeDraft: '',
      accessEnds: '',
      maxPerWallet: '',
      transferable: true,
      burnable: false,
      renewable: false,
      maxRedeemsInput: '',
      template: art,
    };
    expect(dropCreateLeaveFieldsDirty(clean)).toBe(false);
    expect(dropCreateLeaveFieldsDirty({ ...clean, seriesName: '' })).toBe(true);
    expect(
      dropCreateLeaveFieldsDirty({ ...clean, seriesName: 'Night Roads 2' })
    ).toBe(true);
    expect(
      dropCreateLeaveFieldsDirty({ ...clean, seriesName: '', seriesQuery: '' })
    ).toBe(false);
    expect(
      dropCreateLeaveFieldsDirty({ ...clean, startTime: '2026-09-24T18:00' })
    ).toBe(true);
    expect(dropCreateLeaveFieldsDirty({ ...clean, placeDraft: 'Lisbon' })).toBe(
      true
    );
    expect(dropCreateLeaveFieldsDirty({ ...clean, maxPerWallet: '2' })).toBe(
      true
    );
    expect(dropCreateLeaveFieldsDirty({ ...clean, transferable: false })).toBe(
      true
    );
    expect(dropCreateLeaveFieldsDirty({ ...clean, burnable: true })).toBe(true);
    expect(
      dropCreateLeaveFieldsDirty({
        ...clean,
        renewable: true,
        maxRedeemsInput: '1',
        template: ticket,
      })
    ).toBe(false);
    expect(
      dropCreateLeaveFieldsDirty({
        ...clean,
        renewable: true,
        maxRedeemsInput: '4',
        template: ticket,
      })
    ).toBe(true);
  });

  it('treats layers or a running generate as a draft', () => {
    expect(dropCreateDesignDraftDirty(null)).toBe(false);
    expect(
      dropCreateDesignDraftDirty({ layers: 0, traits: 0, working: false })
    ).toBe(false);
    expect(
      dropCreateDesignDraftDirty({ layers: 2, traits: 0, working: false })
    ).toBe(true);
    expect(
      dropCreateDesignDraftDirty({ layers: 0, traits: 4, working: false })
    ).toBe(true);
    expect(
      dropCreateDesignDraftDirty({ layers: 0, traits: 0, working: true })
    ).toBe(true);
  });
});

describe('dropCreateRenewalsChoice', () => {
  it('says Yes when they can postpone or renew', () => {
    expect(dropCreateRenewalsChoice(true)).toBe('Yes');
    expect(dropCreateRenewalsChoice(false)).toBe('No');
  });
});

describe('dropCreateExtraRowLabel', () => {
  it('names the row, not a Set a… link', () => {
    expect(dropCreateExtraRowLabel('saleRules')).toBe('Sale');
    expect(dropCreateExtraRowLabel('perWallet')).toBe('Per wallet');
    expect(dropCreateExtraRowLabel('transferable')).toBe('Transferable');
    expect(dropCreateExtraRowLabel('burnable')).toBe('Burnable');
    expect(dropCreateExtraRowLabel('renewals')).toBe('Renewable');
    expect(dropCreateExtraRowLabel('renewals', { isTicket: true })).toBe(
      'Postponeable'
    );
    expect(dropCreateExtraRowLabel('checkIns')).toBe('Check-ins');
    expect(dropCreateExtraRowLabel('facets', { facetLabel: 'Style' })).toBe(
      'Style'
    );
    expect(dropCreateExtraRowLabel('place')).toBe('Place');
    expect(dropCreateExtraRowLabel('place', { isTicket: true })).toBe(
      'Location'
    );
  });
});

describe('dropSetSourceSwitchIsNoop', () => {
  it('treats cid as the Generate path so radios do not thrash', () => {
    expect(dropSetSourceSwitchIsNoop('upload', 'upload')).toBe(true);
    expect(dropSetSourceSwitchIsNoop('upload', 'generate')).toBe(false);
    expect(dropSetSourceSwitchIsNoop('generate', 'generate')).toBe(true);
    expect(dropSetSourceSwitchIsNoop('cid', 'generate')).toBe(true);
    expect(dropSetSourceSwitchIsNoop('cid', 'upload')).toBe(false);
    expect(dropSetSourcePath('cid')).toBe('generate');
  });
});

describe('dropCreateRenewalsHint', () => {
  it('explains postpone for tickets and expiry for other kinds', () => {
    expect(dropCreateRenewalsHint(true)).toBe(
      'Yes lets you move the event end to a later time.'
    );
    expect(dropCreateRenewalsHint(false)).toBe(
      'Yes lets you extend the end date.'
    );
  });
});

describe('dropCreateExtraHint', () => {
  it('is one line in the drawer, not a question', () => {
    expect(dropCreateExtraHint('event')).toBe('');
    expect(dropCreateExtraHint('facets')).toBe('');
    expect(dropCreateExtraHint('access')).toMatch(/offer ends/);
    expect(dropCreateExtraHint('renewals', { isTicket: true })).toBe(
      dropCreateRenewalsHint(true)
    );
    expect(dropCreateExtraHint('saleRules')).toBe('When collectors can mint.');
    expect(dropCreateExtraHint('saleRules', { isTicket: true })).toBe(
      'Opens now. Closes at the event end unless you set an earlier close.'
    );
    expect(dropCreateExtraHint('saleRules', { accessAnchored: true })).toBe(
      'Opens now. Closes when access ends unless you set an earlier close.'
    );
    expect(dropCreateExtraHint('perWallet')).toBe('Up to the edition count.');
    expect(dropCreateExtraHint('perWallet', { unitSingular: 'ticket' })).toBe(
      'Up to the ticket count.'
    );
    expect(dropCreateExtraHint('perWallet', { unitSingular: 'copy' })).toBe(
      'Up to the copy count.'
    );
    expect(dropCreateExtraHint('perWallet', { unitSingular: 'coupon' })).toBe(
      'Up to the coupon count.'
    );
    expect(dropCreateExtraHint('perWallet', { unitSingular: 'pass' })).toBe(
      'Up to the pass count.'
    );
    expect(dropCreateExtraHint('transferable')).toBe(
      'Yes lets them transfer and resell. No keeps the edition with them.'
    );
    expect(
      dropCreateExtraHint('transferable', { unitSingular: 'ticket' })
    ).toBe('Yes lets them transfer and resell. No keeps the ticket with them.');
    expect(dropCreateExtraHint('burnable')).toBe(
      'Yes lets the holder destroy their edition. Gone for good, no refund.'
    );
    expect(dropCreateExtraHint('burnable', { unitSingular: 'ticket' })).toBe(
      'Yes lets the holder destroy their ticket. Gone for good, no refund.'
    );
    expect(dropCreateExtraHint('series')).toBe(
      'Group later drops under one name.'
    );
    expect(dropCreateExtraHint('place', { isTicket: true })).toBe(
      'Where it happens — city, venue, or room.'
    );
    expect(dropCreateExtraHint('place', { isTicket: false })).toBe(
      'Optional — city, venue, or where fans meet in person.'
    );
    expect(dropCreateExtraHint('renewals')).toBe(
      'Yes lets you extend the end date.'
    );
    expect(dropCreateExtraHint('checkIns')).toBe(
      DROP_CREATE_PASS_CHECK_INS_HINT
    );
    expect(dropCreateExtraHint('checkIns', { pass: false })).toBe(
      DROP_CREATE_CHECK_INS_HINT
    );
  });
});

describe('pass check-ins', () => {
  it('commits blank and zero to 1 and keeps a higher count', () => {
    expect(dropCreatePassMaxRedeemsCommit('')).toBe('1');
    expect(dropCreatePassMaxRedeemsCommit('0')).toBe('1');
    expect(dropCreatePassMaxRedeemsCommit('4')).toBe('4');
    expect(dropCreatePassMaxRedeemsCommit('0008')).toBe('8');
    expect(DROP_CREATE_CHECK_INS_HINT).toMatch(/Blank or 0 blocks every scan/);
    expect(DROP_CREATE_CHECK_INS_HINT).not.toMatch(/No limit/);
    expect(DROP_CREATE_PASS_CHECK_INS_HINT).toMatch(/At least 1/);
    expect(DROP_CREATE_PASS_CHECK_INS_HINT).not.toMatch(/blocks every scan/);
    expect(dropCreateCheckInsHint(true)).toBe(DROP_CREATE_PASS_CHECK_INS_HINT);
    expect(dropCreateCheckInsHint(false)).toBe(DROP_CREATE_CHECK_INS_HINT);
    expect(dropCreatePassCheckInsSummary('')).toBe('1 scan');
    expect(dropCreatePassCheckInsSummary('0')).toBe('1 scan');
    expect(dropCreatePassCheckInsSummary('1')).toBe('1 scan');
    expect(dropCreatePassCheckInsSummary('4')).toBe('4 scans');
  });

  it('always sends at least 1 for a pass and omits a blank non-pass', () => {
    expect(dropCreateMaxRedeemsPayload('', true)).toBe(1);
    expect(dropCreateMaxRedeemsPayload('0', true)).toBe(1);
    expect(dropCreateMaxRedeemsPayload('3', true)).toBe(3);
    expect(dropCreateMaxRedeemsPayload('', false)).toBeNull();
    expect(dropCreateMaxRedeemsPayload('0', false)).toBeNull();
    expect(dropCreateMaxRedeemsPayload('3', false)).toBe(3);
    expect(dropCreateMaxRedeemsValid('', false)).toBe(true);
    expect(dropCreateMaxRedeemsValid('2', false)).toBe(true);
    expect(dropCreateCheckInsCount('')).toBeNull();
    expect(dropCreateCheckInsCount('1')).toBe('1 scan');
    expect(dropCreateCheckInsCount('4')).toBe('4 scans');
  });

  it('fills a pass deep link and clamps a blank pass draft', () => {
    expect(dropCreateSeed('ticket')).toMatchObject({
      templateId: 'ticket',
      renewable: true,
      maxRedeems: '1',
      transferable: true,
    });
    expect(dropCreateSeed('coupon').maxRedeems).toBe('1');
    expect(dropCreateSeed('membership')).toMatchObject({
      templateId: 'membership',
      renewable: true,
      transferable: false,
      maxRedeems: '1',
    });
    expect(dropCreateSeed('').templateId).toBe('art');
    expect(dropCreateSeed('nope').maxRedeems).toBe('');
    expect(dropCreateDiscardSeed('ticket', 'Night Roads')).toMatchObject({
      templateId: 'ticket',
      renewable: true,
      maxRedeems: '1',
      transferable: true,
      seriesName: 'Night Roads',
    });
    expect(dropCreateDiscardSeed('membership').transferable).toBe(false);
    expect(dropCreateDiscardSeed('').templateId).toBe('art');
    expect(dropCreateDiscardSeed('nope').seriesName).toBe('');
    expect(
      dropCreateDiscardSeed('ticket', `  ${'A'.repeat(60)}  `).seriesName
    ).toBe('A'.repeat(48));
    expect(dropCreateDraftMaxRedeems('ticket', '')).toBe('1');
    expect(dropCreateDraftMaxRedeems('coupon', '0')).toBe('1');
    expect(dropCreateDraftMaxRedeems('membership', '6')).toBe('6');
    expect(dropCreateDraftMaxRedeems('art', '')).toBe('');
    expect(dropCreateDraftMaxRedeems('custom', '1')).toBe('1');
    expect(dropCreateDraftMaxRedeems('writing', '0')).toBe('');
  });

  it('does not carry a previous scan count or rights onto custom', () => {
    const custom = { id: 'custom', kind: 'custom', presets: null };
    expect(dropCreateMaxRedeemsAfterKind('1', custom)).toBe('');
    expect(dropCreateMaxRedeemsAfterKind('4', custom)).toBe('');
    expect(dropCreateRightsFromTemplate(custom)).toEqual({
      transferable: true,
      renewable: false,
      maxRedeems: '',
    });
    expect(dropCreateMaxRedeemsPayload('', false)).toBeNull();
    const ticket = {
      id: 'ticket',
      kind: 'ticket',
      presets: { transferable: true, renewable: true, maxRedeems: '1' },
    };
    expect(dropCreateMaxRedeemsAfterKind('', ticket)).toBe('1');
    expect(dropCreateMaxRedeemsAfterKind('8', ticket)).toBe('1');
  });
});

describe('dropCreate summaries', () => {
  it('shows the picked value, or the default', () => {
    expect(dropCreateOptionalSummary('')).toBe('None');
    expect(dropCreateOptionalSummary('Ink Studies')).toBe('Ink Studies');
    expect(dropCreatePlaceSummary('', true)).toBe('Required');
    expect(dropCreatePlaceSummary('Lisbon', true)).toBe('Lisbon');
    expect(dropCreatePlaceSummary('')).toBe('None');
    expect(dropCreateFacetsSummary([])).toBe('None');
    expect(dropCreateFacetsSummary(['generative'])).toBe('generative');
    expect(
      dropCreateFacetsSummary(['generative'], (slug) =>
        slug === 'generative' ? 'Generative' : null
      )
    ).toBe('Generative');
    expect(dropCreateAllowlistSummary(0)).toBe('None');
    expect(dropCreateAllowlistSummary(0, false)).toBe('Connect');
    expect(dropCreateAllowlistSummary(2)).toBe('2 accounts');
    expect(dropCreateRenewalsSummary({ on: true, isTicket: true })).toBe('Yes');
    expect(dropCreateRenewalsSummary({ on: false })).toBe('No');
    expect(
      dropCreateRenewalsSummary({
        on: true,
        requiresAccessEnd: true,
      })
    ).toBe('Yes');
    expect(
      dropCreateRenewalsSummary({
        on: true,
        requiresAccessEnd: true,
        accessEndsLabel: '8 Sep',
      })
    ).toBe('Yes');
    expect(
      dropCreateRenewalsSummary({
        on: true,
        accessEndsLabel: '8 Sep',
      })
    ).toBe('Yes · 8 Sep');
    expect(
      dropCreateRenewalsSummary({
        on: true,
        maxRedeems: '1',
        accessEndsLabel: '8 Sep',
      })
    ).toBe('Yes · 1 scan · 8 Sep');
    expect(dropCreateRenewalsSummary({ on: false, maxRedeems: '' })).toBe('No');
    expect(dropCreateSaleWindowSummary('Now', 'No end')).toBe('Now · No end');
    expect(dropCreateAllowlistNeedsSaleOpen(0, '')).toBe(false);
    expect(dropCreateAllowlistNeedsSaleOpen(2, '')).toBe(true);
    expect(dropCreateAllowlistNeedsSaleOpen(2, '2026-09-30T21:49')).toBe(false);
    const eventEndsMs = Date.parse('2026-09-25T21:54:00');
    const afterEvent = Date.parse('2026-09-30T21:49:00');
    expect(
      dropCreateTicketSaleWindow({
        saleOpensMs: afterEvent,
        saleClosesMs: null,
        eventEndsMs,
      }).error
    ).toBe('The open time must be before the event ends.');
    expect(
      dropCreateTicketSaleWindow({
        saleOpensMs: null,
        saleClosesMs: null,
        eventEndsMs,
      })
    ).toEqual({ error: null, closesMs: eventEndsMs });
    expect(
      dropCreateTicketSaleWindow({
        saleOpensMs: Date.parse('2026-09-24T18:00:00'),
        saleClosesMs: Date.parse('2026-09-26T18:00:00'),
        eventEndsMs,
      }).error
    ).toBe('The close time must be on or before the event end.');
    expect(
      dropCreateTicketSaleWindow({
        saleOpensMs: null,
        saleClosesMs: eventEndsMs,
        eventEndsMs,
      })
    ).toEqual({ error: null, closesMs: eventEndsMs });
    expect(
      dropCreateTicketSaleWindow({
        saleOpensMs: afterEvent,
        saleClosesMs: null,
        eventEndsMs: null,
      })
    ).toEqual({ error: null, closesMs: null });
    expect(dropCreateEarlierSaleCloseStays(null, eventEndsMs)).toBe(false);
    expect(dropCreateEarlierSaleCloseStays(eventEndsMs, eventEndsMs)).toBe(
      false
    );
    expect(
      dropCreateEarlierSaleCloseStays(eventEndsMs + 30_000, eventEndsMs)
    ).toBe(false);
    expect(
      dropCreateEarlierSaleCloseStays(eventEndsMs - 60_000, eventEndsMs)
    ).toBe(true);
    expect(DROP_CREATE_EARLIER_SALE_CLOSE_HINT).toMatch(/postponed/);
    expect(DROP_CREATE_COUPON_EARLIER_CLOSE_HINT).toBe(
      'Selling stops here. Coupons already sold stay valid until access ends.'
    );
    expect(DROP_CREATE_MEMBERSHIP_EARLIER_CLOSE_HINT).toBe(
      'Selling stops here. Passes already sold stay valid until access ends.'
    );
    expect(DROP_CREATE_COUPON_EARLIER_CLOSE_HINT).not.toMatch(/postponed/i);
    expect(DROP_CREATE_MEMBERSHIP_EARLIER_CLOSE_HINT).not.toMatch(/postponed/i);
    expect(
      dropCreateAccessSaleWindow({
        saleOpensMs: afterEvent,
        saleClosesMs: null,
        accessEndsMs: eventEndsMs,
      }).error
    ).toBe('The open time must be before access ends.');
    expect(
      dropCreateAccessSaleWindow({
        saleOpensMs: null,
        saleClosesMs: afterEvent,
        accessEndsMs: eventEndsMs,
      }).error
    ).toBe('The close time must be on or before the access end.');
    expect(
      dropCreateAccessSaleWindow({
        saleOpensMs: null,
        saleClosesMs: eventEndsMs,
        accessEndsMs: eventEndsMs,
      })
    ).toEqual({ error: null });
    expect(
      dropCreateAccessSaleWindow({
        saleOpensMs: null,
        saleClosesMs: null,
        accessEndsMs: eventEndsMs,
      })
    ).toEqual({ error: null });
    expect(
      dropCreateSaleCloseDisplay({
        isTicket: true,
        endTimeLabel: '',
        eventEndsLabel: 'Sep 25, 2026, 9:54 PM',
        emptyLabel: 'No end',
      })
    ).toBe('Sep 25, 2026, 9:54 PM');
    expect(
      dropCreateSaleCloseDisplay({
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: 'Sep 25, 2026, 9:54 PM',
        emptyLabel: 'No end',
      })
    ).toBe('No end');
    expect(
      dropCreateSaleCloseDisplay({
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: 'Sep 30, 2026, 9:54 PM',
        emptyLabel: 'Access end',
      })
    ).toBe('Sep 30, 2026, 9:54 PM');
    expect(
      dropCreateSaleCloseDisplay({
        isTicket: false,
        endTimeLabel: 'Sep 24, 2026, 9:54 PM',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: 'Sep 30, 2026, 9:54 PM',
        emptyLabel: 'Access end',
      })
    ).toBe('Sep 24, 2026, 9:54 PM');
    expect(
      dropCreateSaleCloseDisplay({
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: '',
        emptyLabel: 'Access end',
      })
    ).toBe('Access end');
    expect(dropCreateSaleCloseEmptyLabel(true)).toBe('Event end');
    expect(dropCreateSaleCloseEmptyLabel(false)).toBe('No end');
    expect(dropCreateSaleCloseEmptyLabel('access')).toBe('Access end');
    expect(dropCreateSaleCloseEmptyLabel('none')).toBe('No end');
    expect(
      dropCreateSaleCloseShown({
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
      })
    ).toBe('No end');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
      })
    ).toBe('Now → No end');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: 'Sep 24, 2026, 9:54 PM',
        eventEndsLabel: '',
      })
    ).toBe('Now → Sep 24, 2026, 9:54 PM');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: true,
        endTimeLabel: '',
        eventEndsLabel: 'Sep 25, 2026, 9:54 PM',
      })
    ).toBe('Now → Sep 25, 2026, 9:54 PM');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: true,
        endTimeLabel: '',
        eventEndsLabel: '',
      })
    ).toBe('Now → Event end');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: 'Sep 30, 2026, 9:54 PM',
      })
    ).toBe('Now → Sep 30, 2026, 9:54 PM');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: '',
      })
    ).toBe('Now → Access end');
    expect(dropCreatePerWalletSummary('', 'editions')).toBe('No limit');
    expect(dropCreatePerWalletSummary('0', 'editions')).toBe('No limit');
    expect(dropCreatePerWalletSummary('2', 'editions')).toBe('2 editions');
    expect(dropCreatePerWalletInput('0', 10)).toBe('');
    expect(dropCreatePerWalletInput('3', 10)).toBe('3');
    expect(dropCreatePerWalletInput('50', 10)).toBe('10');
    expect(dropCreatePerWalletInput('50', null)).toBe('50');
    expect(dropCreatePerWalletInput('0008', 20)).toBe('8');
    expect(dropSetReorderIntent('mouse', 2, 0, false)).toBe('wait');
    expect(dropSetReorderIntent('mouse', 6, 0, false)).toBe('arm');
    expect(dropSetReorderIntent('touch', 4, 0, false)).toBe('wait');
    expect(dropSetReorderIntent('touch', 0, 0, true)).toBe('arm');
    expect(dropSetReorderIntent('touch', 16, 2, false)).toBe('arm');
    expect(dropSetReorderIntent('touch', 2, 16, false)).toBe('arm');
    expect(dropCreateTransferableSummary(true)).toBe('Yes');
    expect(dropCreateTransferableSummary(false)).toBe('No');
    expect(dropCreateBurnableSummary(false)).toBe('No');
    expect(dropCreateBurnableSummary(true)).toBe('Yes');
    expect(
      dropRightsFacts({
        transferable: true,
        burnable: true,
        renewable: true,
        isTicket: true,
      })
    ).toEqual(['Transferable', 'Burnable', 'Postponeable']);
    expect(
      dropRightsFacts({
        transferable: false,
        burnable: false,
        renewable: true,
      })
    ).toEqual(['Not transferable', 'Not burnable', 'Renewable']);
    expect(
      dropRightsFacts({
        transferable: true,
        burnable: null,
        renewable: false,
      })
    ).toEqual(['Transferable']);
    expect(
      dropCreateRoyaltySummary({
        percentLabel: '10%',
        isNone: false,
        splitCount: 1,
      })
    ).toBe('10%');
  });
});

describe('dropCreateRoyaltyOpen', () => {
  it('waits on the default 10% until the maker asks or changes it', () => {
    expect(
      dropCreateRoyaltyOpen({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: false,
      })
    ).toBe(false);
    expect(
      dropCreateRoyaltyOpen({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: false,
        forcedOpen: true,
      })
    ).toBe(true);
    expect(
      dropCreateRoyaltyOpen({
        royaltyBps: 0,
        isCustomRoyalty: false,
      })
    ).toBe(true);
    expect(
      dropCreateRoyaltyOpen({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: true,
      })
    ).toBe(true);
    expect(
      dropCreateRoyaltyOpen({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: false,
        isSplit: true,
      })
    ).toBe(true);
  });
});

describe('dropCreateSetDealCount', () => {
  it('stays off the line until a set has a count', () => {
    expect(
      dropCreateSetDealCount({
        isVariations: false,
        fileCount: 5,
        pinnedPieceCount: 0,
        generatedCount: 0,
      })
    ).toBeNull();
    expect(
      dropCreateSetDealCount({
        isVariations: true,
        fileCount: 0,
        pinnedPieceCount: 0,
        generatedCount: 0,
      })
    ).toBeNull();
  });

  it('prefers the live upload, then a pinned set, then a generated count', () => {
    expect(
      dropCreateSetDealCount({
        isVariations: true,
        fileCount: 5,
        pinnedPieceCount: 9,
        generatedCount: 100,
      })
    ).toBe(5);
    expect(
      dropCreateSetDealCount({
        isVariations: true,
        fileCount: 0,
        pinnedPieceCount: 40,
        generatedCount: 0,
      })
    ).toBe(40);
    expect(
      dropCreateSetDealCount({
        isVariations: true,
        fileCount: 0,
        pinnedPieceCount: 0,
        generatedCount: 100,
      })
    ).toBe(100);
  });
});

describe('dropCreateSetDealLabel', () => {
  it('names one piece and many pieces', () => {
    expect(dropCreateSetDealLabel(1)).toEqual({ value: '1', unit: 'piece' });
    expect(dropCreateSetDealLabel(5).unit).toBe('pieces');
  });
});

describe('dropCreateDealShowsSupplyField', () => {
  it('keeps a typed supply except on generated or uploaded sets', () => {
    expect(
      dropCreateDealShowsSupplyField({
        isGeneratedSet: false,
        isVariations: false,
      })
    ).toBe(true);
    expect(
      dropCreateDealShowsSupplyField({
        isGeneratedSet: true,
        isVariations: true,
      })
    ).toBe(false);
    expect(
      dropCreateDealShowsSupplyField({
        isGeneratedSet: false,
        isVariations: true,
      })
    ).toBe(false);
  });
});

describe('dropCreateMediumExtra', () => {
  const clip = [{ cid: 'bafyNote', mime: 'audio/mpeg', title: 'note' }];

  it('keeps art and postcard kind when a clip is attached', () => {
    expect(
      dropCreateMediumExtra({ kind: 'art', playable: clip, audioFormat: null })
    ).toEqual({ kind: 'art', playable: clip });
    expect(dropCreateMediumExtra({ kind: 'postcard', playable: clip })).toEqual(
      {
        kind: 'postcard',
        playable: clip,
      }
    );
  });

  it('omits audioFormat on an art clip unless the caller passes one', () => {
    const extra = dropCreateMediumExtra({ kind: 'art', playable: clip });
    expect(extra.kind).toBe('art');
    expect(extra.audioFormat).toBeUndefined();
    expect(extra.playable).toEqual(clip);
  });

  it('stamps audio format only for the audio template', () => {
    expect(
      dropCreateMediumExtra({
        kind: 'audio',
        audioFormat: 'single',
        playable: clip,
      })
    ).toEqual({ kind: 'audio', audioFormat: 'single', playable: clip });
    expect(dropCreateMediumExtra({ kind: 'ticket' })).toEqual({
      kind: 'ticket',
    });
  });
});
