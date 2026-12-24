import { describe, expect, it } from 'vitest';
import {
  dropCreateAttachAction,
  dropCreateAttachMissing,
  dropCreateAudioAttachKind,
  dropCreateMediumExtra,
  dropCreateAttachHint,
  dropCreateDescriptionOpen,
  dropCreateDealDraftDirty,
  dropCreateHasUnsavedFiles,
  dropCreateFileCap,
  dropCreateStorageDepositNear,
  dropCreateUnitCount,
  dropCreatePriceFields,
  dropCreatePriceSummary,
  dropCreateDesignDraftDirty,
  dropCreateLeaveFieldsDirty,
  dropCreateMoreToggle,
  dropCreateRoyaltyDraftDirty,
  dropCreateDealShowsSupplyField,
  dropCreateSupplyInput,
  dropCreatePriceInput,
  DROP_CREATE_PRICE_MAX_WHOLE_DIGITS,
  dropCreateSetDealCount,
  dropCreateSetDealLabel,
  dropCreatePiecePickerClass,
  dropCreateAllowlistSummary,
  dropCreateExtraHint,
  dropCreateExtraRowLabel,
  dropCreateFacetsSummary,
  dropCreateOptionalSummary,
  dropCreatePlaceShown,
  dropCreatePlaceSummary,
  DROP_CREATE_PASS_CHECK_INS_HINT,
  dropCreateCheckInsCount,
  dropCreateCheckInsSuffix,
  dropCreatePassCheckInsSummary,
  dropCreateDraftMaxRedeems,
  dropCreateMaxRedeemsPayload,
  dropCreatePassMaxRedeemsCommit,
  dropCreateRenewalsChoice,
  dropCreateRenewalsApply,
  dropCreateRightsFromTemplate,
  dropCreateDiscardSeed,
  dropCreateLinkSetsAside,
  dropCreateSeed,
  dropCreateSetAsideLabel,
  dropCreateRoyaltySummary,
  dropCreatePerWalletInput,
  dropCreatePerWalletSummary,
  dropSetReorderIntent,
  dropCreateAllowlistNeedsSaleOpen,
  dropCreateSaleWindowSummary,
  dropCreateSaleCloseDisplay,
  dropCreateSaleCloseShown,
  dropCreateSaleReviewSummary,
  dropCreateSaleCloseEmptyLabel,
  dropCreateAccessEarlierCloseHint,
  DROP_CREATE_EARLIER_SALE_CLOSE_HINT,
  dropCreateAccessSaleWindow,
  dropCreateEarlierSaleCloseStays,
  dropCreateTicketSaleWindow,
  dropCreateTransferableSummary,
  dropCreateBurnableSummary,
  dropCreateUncancellableSummary,
  dropRightsFacts,
  dropCreateRoyaltyOpen,
  dropCreateScreenTitle,
  dropCreateImageCapBytes,
  DROP_POSTCARD_SOURCE_MAX_BYTES,
} from '@/features/scarces/drop-create-layout';
import { DEFAULT_ROYALTY_BPS } from '@/features/scarces/scarce-royalty';
import { POST_IMAGE_MAX_BYTES } from '@/lib/post-media';

describe('dropCreateScreenTitle', () => {
  it('keeps New drop unless the studio is open', () => {
    expect(dropCreateScreenTitle(false)).toBe('New drop');
    expect(dropCreateScreenTitle(true)).toBe('Design your set');
  });
});

describe('dropCreateDescriptionOpen', () => {
  it('opens only for a draft that already has copy', () => {
    expect(dropCreateDescriptionOpen('')).toBe(false);
    expect(dropCreateDescriptionOpen('  ')).toBe(false);
    expect(dropCreateDescriptionOpen('Fans get the print.')).toBe(true);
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

  it('lets a postcard photo be larger since the 3:2 crop is what uploads', () => {
    expect(dropCreateImageCapBytes('postcard')).toBe(
      DROP_POSTCARD_SOURCE_MAX_BYTES
    );
    expect(dropCreateFileCap(DROP_POSTCARD_SOURCE_MAX_BYTES)).toBe('20 MB');
    expect(dropCreateImageCapBytes('art')).toBe(POST_IMAGE_MAX_BYTES);
    expect(dropCreateImageCapBytes('audio')).toBe(POST_IMAGE_MAX_BYTES);
  });

  it('marks the postcard piece so the well is 3:2', () => {
    expect(dropCreatePiecePickerClass('postcard')).toBe(
      'drop-cover-picker drop-create-piece is-postcard'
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

  it('marks the same noun as required after Review', () => {
    expect(dropCreateAttachMissing('tracks')).toBe('Tracks required');
    expect(dropCreateAttachMissing('track')).toBe('Track required');
    expect(dropCreateAttachMissing('episodes')).toBe('Episodes required');
    expect(dropCreateAttachMissing('file')).toBe('File required');
    expect(dropCreateAttachMissing('files')).toBe('Files required');
  });

  it('picks the audio noun from the release format', () => {
    expect(dropCreateAudioAttachKind('single')).toBe('track');
    expect(dropCreateAudioAttachKind('album')).toBe('tracks');
    expect(dropCreateAudioAttachKind('podcast')).toBe('episodes');
    expect(dropCreateAudioAttachKind('audiobook')).toBe('chapters');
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
    expect(dropCreateAttachHint('issue')).toBe('Markdown, text, or PDF.');
    expect(dropCreateAttachHint('book', { maxChapters: 100 })).toBe(
      '2–100 chapters · .md for reading · ≤500 KB each'
    );
    expect(dropCreateAttachHint('podcast')).toBe('1–30 episodes · ≤20 MB each');
    expect(dropCreateAttachHint('audiobook')).toBe(
      '1–30 chapters · ≤20 MB each'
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

describe('dropCreateHasUnsavedFiles', () => {
  const none = {
    image: false,
    trackCount: 0,
    chapterCount: 0,
    bookPdf: false,
    variationCount: 0,
    pinnedMusic: false,
    pinnedClip: false,
    pinnedWriting: false,
    pinnedLargeSet: false,
  };

  it('warns for picked files a refresh would lose', () => {
    expect(dropCreateHasUnsavedFiles(none)).toBe(false);
    expect(dropCreateHasUnsavedFiles({ ...none, image: true })).toBe(true);
    expect(dropCreateHasUnsavedFiles({ ...none, trackCount: 2 })).toBe(true);
    expect(dropCreateHasUnsavedFiles({ ...none, bookPdf: true })).toBe(true);
    expect(dropCreateHasUnsavedFiles({ ...none, variationCount: 40 })).toBe(
      true
    );
  });

  it('stays quiet once the upload resumes from its pin', () => {
    expect(
      dropCreateHasUnsavedFiles({
        ...none,
        trackCount: 3,
        pinnedMusic: true,
      })
    ).toBe(false);
    expect(
      dropCreateHasUnsavedFiles({
        ...none,
        chapterCount: 4,
        bookPdf: true,
        pinnedWriting: true,
      })
    ).toBe(false);
    expect(
      dropCreateHasUnsavedFiles({
        ...none,
        variationCount: 400,
        pinnedLargeSet: true,
      })
    ).toBe(false);
    expect(
      dropCreateHasUnsavedFiles({ ...none, trackCount: 1, pinnedClip: true })
    ).toBe(false);
  });

  it('warns for a cover picked after the upload resumed', () => {
    expect(
      dropCreateHasUnsavedFiles({ ...none, image: true, pinnedMusic: true })
    ).toBe(true);
    expect(
      dropCreateHasUnsavedFiles({ ...none, image: true, pinnedWriting: true })
    ).toBe(true);
  });
});

describe('dropCreateFileCap', () => {
  it('names binary upload caps the way pickers measure them', () => {
    expect(dropCreateFileCap(5 * 1024 * 1024)).toBe('5 MB');
    expect(dropCreateFileCap(20 * 1024 * 1024)).toBe('20 MB');
    expect(dropCreateFileCap(500 * 1024)).toBe('500 KB');
  });
});

describe('dropCreateUnitCount', () => {
  it('uses the singular unit at one', () => {
    expect(dropCreateUnitCount(1, 'editions', 'edition')).toBe('1 edition');
    expect(dropCreateUnitCount(1, 'copies', 'copy')).toBe('1 copy');
    expect(dropCreateUnitCount(1000, 'tickets', 'ticket')).toBe(
      '1,000 tickets'
    );
  });
});

describe('dropCreateStorageDepositNear', () => {
  it('never drops below the 0.05 NEAR floor for a small drop', () => {
    expect(
      dropCreateStorageDepositNear({
        metadataBytes: 800,
        collectionId: 'genesis-prints-a1b2c3',
        allowlist: [],
      })
    ).toBe('0.05');
  });

  it('covers the bytes a large drop writes, rounded up to a cent', () => {
    // 30,000 metadata + 21 id + 1,024 overhead = 31,045 bytes = 0.31045 NEAR.
    expect(
      dropCreateStorageDepositNear({
        metadataBytes: 30_000,
        collectionId: 'genesis-prints-a1b2c3',
        allowlist: [],
      })
    ).toBe('0.32');
  });

  it('adds each allowlist entry', () => {
    const allowlist = Array.from({ length: 50 }, (_, index) => ({
      account_id: `fan-${index}.testnet`,
    }));
    const without = dropCreateStorageDepositNear({
      metadataBytes: 4_000,
      collectionId: 'genesis-prints-a1b2c3',
      allowlist: [],
    });
    const withList = dropCreateStorageDepositNear({
      metadataBytes: 4_000,
      collectionId: 'genesis-prints-a1b2c3',
      allowlist,
    });
    expect(Number(withList)).toBeGreaterThan(Number(without));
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
      uncancellable: false,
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
    expect(dropCreateLeaveFieldsDirty({ ...clean, uncancellable: true })).toBe(
      true
    );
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
    expect(dropCreateExtraRowLabel('uncancellable')).toBe('Uncancellable');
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

describe('dropCreateExtraHint', () => {
  it('is one line in the drawer, not a question', () => {
    expect(dropCreateExtraHint('access')).toMatch(/^Access and sales end/);
    expect(dropCreateExtraHint('renewals', { isTicket: true })).toBe(
      'Yes lets you move the event end to a later time.'
    );
    expect(dropCreateExtraHint('saleRules')).toBeNull();
    expect(dropCreateExtraHint('saleRules', { isTicket: true })).toBeNull();
    expect(dropCreateExtraHint('perWallet')).toBeNull();
    expect(dropCreateExtraHint('transferable')).toBe(
      'No turns off resale and royalty.'
    );
    expect(dropCreateExtraHint('burnable')).toBe(
      'Holders can destroy theirs, with no refund.'
    );
    expect(dropCreateExtraHint('uncancellable')).toBe(
      'Yes means this drop can never be cancelled, so refunds never open.'
    );
    expect(dropCreateExtraHint('series')).toBe(
      'Group later drops under one name.'
    );
    expect(dropCreateExtraHint('place', { isTicket: true })).toBe(
      'Where it happens — city, venue, or room.'
    );
    expect(dropCreateExtraHint('place', { templateId: 'coupon' })).toBe(
      'Where to redeem.'
    );
    expect(dropCreateExtraHint('place', { templateId: 'membership' })).toBe(
      'Where members use it.'
    );
    expect(dropCreateExtraHint('place', { templateId: 'postcard' })).toBe(
      "Where it's from."
    );
    expect(dropCreateExtraHint('place')).toBeNull();
    expect(dropCreateExtraHint('renewals')).toBe(
      'Yes lets you move the access end later.'
    );
    expect(dropCreateExtraHint('access')).toBe(
      'Access and sales end on this date.'
    );
    expect(dropCreateExtraHint('checkIns')).toBe(
      DROP_CREATE_PASS_CHECK_INS_HINT
    );
  });
});

describe('pass check-ins', () => {
  it('commits blank and zero to 1 and keeps a higher count', () => {
    expect(dropCreatePassMaxRedeemsCommit('')).toBe('1');
    expect(dropCreatePassMaxRedeemsCommit('0')).toBe('1');
    expect(dropCreatePassMaxRedeemsCommit('4')).toBe('4');
    expect(dropCreatePassMaxRedeemsCommit('0008')).toBe('8');
    expect(DROP_CREATE_PASS_CHECK_INS_HINT).toBe('At least 1.');
    expect(dropCreatePassCheckInsSummary('')).toBe('1 check-in');
    expect(dropCreatePassCheckInsSummary('0')).toBe('1 check-in');
    expect(dropCreatePassCheckInsSummary('1')).toBe('1 check-in');
    expect(dropCreatePassCheckInsSummary('4')).toBe('4 check-ins');
    expect(dropCreateCheckInsSuffix('ticket')).toBe('per ticket');
    expect(dropCreateCheckInsSuffix('')).toBe('per edition');
  });

  it('always sends at least 1 for a pass and omits a blank non-pass', () => {
    expect(dropCreateMaxRedeemsPayload('', true)).toBe(1);
    expect(dropCreateMaxRedeemsPayload('0', true)).toBe(1);
    expect(dropCreateMaxRedeemsPayload('3', true)).toBe(3);
    expect(dropCreateMaxRedeemsPayload('', false)).toBeNull();
    expect(dropCreateMaxRedeemsPayload('0', false)).toBeNull();
    expect(dropCreateMaxRedeemsPayload('3', false)).toBe(3);
    expect(dropCreateCheckInsCount('')).toBeNull();
    expect(dropCreateCheckInsCount('1')).toBe('1 check-in');
    expect(dropCreateCheckInsCount('4')).toBe('4 check-ins');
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
  });

  it('a link to another kind holds saved work behind Resume', () => {
    expect(dropCreateLinkSetsAside('membership', 'art')).toBe(true);
    expect(dropCreateLinkSetsAside('membership', 'membership')).toBe(false);
    expect(dropCreateLinkSetsAside('', 'art')).toBe(false);
    expect(dropCreateLinkSetsAside('nope', 'art')).toBe(false);
    expect(dropCreateLinkSetsAside('membership', null)).toBe(false);
    expect(dropCreateSetAsideLabel('art')).toBe(
      'You have an unfinished art drop.'
    );
    expect(dropCreateSetAsideLabel('ticket')).toBe(
      'You have an unfinished ticket drop.'
    );
  });

  it('discard returns to the link seed', () => {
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
    expect(dropCreateRightsFromTemplate(ticket).maxRedeems).toBe('1');
    const coupon = {
      id: 'coupon',
      kind: 'coupon',
      presets: { transferable: true, renewable: false, maxRedeems: '0' },
    };
    expect(dropCreateRightsFromTemplate(coupon).maxRedeems).toBe('1');
  });
});

describe('dropCreate summaries', () => {
  it('shows the picked value, or the default', () => {
    expect(dropCreateOptionalSummary('')).toBe('None');
    expect(dropCreateOptionalSummary('Ink Studies')).toBe('Ink Studies');
    expect(dropCreatePlaceSummary('', true)).toBe('Required');
    expect(dropCreatePlaceSummary('Lisbon', true)).toBe('Lisbon');
    expect(dropCreatePlaceShown('ETH Denver')).toBe('ETH Denver');
    expect(dropCreatePlaceShown('  Neartopia   Hall ')).toBe('Neartopia Hall');
    expect(dropCreatePlaceShown('!!!')).toBeNull();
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
    const renewals = { isTicket: false, requiresAccessEnd: false };
    expect(dropCreateRenewalsApply({ ...renewals, accessEnds: '' })).toBe(
      false
    );
    expect(
      dropCreateRenewalsApply({ ...renewals, accessEnds: '2026-09-08T12:00' })
    ).toBe(true);
    expect(
      dropCreateRenewalsApply({ ...renewals, isTicket: true, accessEnds: '' })
    ).toBe(true);
    expect(
      dropCreateRenewalsApply({
        ...renewals,
        requiresAccessEnd: true,
        accessEnds: '',
      })
    ).toBe(true);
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
    expect(DROP_CREATE_EARLIER_SALE_CLOSE_HINT).toBe(
      "Selling stops here; postponing won't move it."
    );
    expect(dropCreateAccessEarlierCloseHint('coupons')).toBe(
      'Selling stops here; sold coupons last until access ends.'
    );
    expect(dropCreateAccessEarlierCloseHint('passes')).toBe(
      'Selling stops here; sold passes last until access ends.'
    );
    expect(dropCreateAccessEarlierCloseHint('')).toBe(
      'Selling stops here; sold editions last until access ends.'
    );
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
    ).toBe(dropCreateSaleWindowSummary('Now', 'No end'));
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: 'Sep 24, 2026, 9:54 PM',
        eventEndsLabel: '',
      })
    ).toBe('Now · Sep 24, 2026, 9:54 PM');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: true,
        endTimeLabel: '',
        eventEndsLabel: 'Sep 25, 2026, 9:54 PM',
      })
    ).toBe('Now · Sep 25, 2026, 9:54 PM');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: true,
        endTimeLabel: '',
        eventEndsLabel: '',
      })
    ).toBe('Now · Event end');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: 'Sep 30, 2026, 9:54 PM',
      })
    ).toBe('Now · Sep 30, 2026, 9:54 PM');
    expect(
      dropCreateSaleReviewSummary({
        opensLabel: 'Now',
        isTicket: false,
        endTimeLabel: '',
        eventEndsLabel: '',
        accessAnchored: true,
        accessEndsLabel: '',
      })
    ).toBe('Now · Access end');
    expect(dropCreatePerWalletSummary('', 'editions', 'edition')).toBe(
      'No limit'
    );
    expect(dropCreatePerWalletSummary('0', 'editions', 'edition')).toBe(
      'No limit'
    );
    expect(dropCreatePerWalletSummary('1', 'editions', 'edition')).toBe(
      '1 edition'
    );
    expect(dropCreatePerWalletSummary('2', 'editions', 'edition')).toBe(
      '2 editions'
    );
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
    expect(dropCreateUncancellableSummary(false)).toBe('No');
    expect(dropCreateUncancellableSummary(true)).toBe('Yes');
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
      dropRightsFacts({
        transferable: true,
        burnable: false,
        renewable: false,
        uncancellable: false,
      })
    ).toEqual(['Transferable', 'Not burnable']);
    expect(
      dropRightsFacts({
        transferable: true,
        burnable: false,
        renewable: false,
        uncancellable: true,
      })
    ).toEqual(['Transferable', 'Not burnable', 'Uncancellable']);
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
  it('waits on the default 10% until the maker changes it', () => {
    expect(
      dropCreateRoyaltyOpen({
        royaltyBps: DEFAULT_ROYALTY_BPS,
        isCustomRoyalty: false,
      })
    ).toBe(false);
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

describe('dropCreateSupplyInput', () => {
  it('keeps digits and clamps to the cap as typed', () => {
    expect(dropCreateSupplyInput('', 10_000)).toBe('');
    expect(dropCreateSupplyInput('1a2', 10_000)).toBe('12');
    expect(dropCreateSupplyInput('10000', 10_000)).toBe('10000');
    expect(dropCreateSupplyInput('99999', 10_000)).toBe('10000');
    expect(dropCreateSupplyInput('0', 10_000)).toBe('');
    expect(dropCreateSupplyInput('007', 10_000)).toBe('7');
  });
});

describe('dropCreatePriceInput', () => {
  it('refuses whole digits past the cap and keeps decimals', () => {
    expect(dropCreatePriceInput('')).toBe('');
    expect(dropCreatePriceInput('1.25')).toBe('1.25');
    expect(dropCreatePriceInput('99999999999999999')).toBe(
      '9'.repeat(DROP_CREATE_PRICE_MAX_WHOLE_DIGITS)
    );
    expect(dropCreatePriceInput('1234567890.5')).toBe('123456789.5');
    expect(dropCreatePriceInput('12.')).toBe('12.');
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
