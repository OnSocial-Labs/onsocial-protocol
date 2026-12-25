import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  clearDropFormDraft,
  DROP_FORM_DRAFT_COOKIE,
  dropFormDraftFromCookie,
  dropFormDraftHasContent,
  loadDropFormDraft,
  paintedDraftRest,
  saveDropFormDraft,
  DROP_FORM_DRAFT_TTL_MS,
  type DropFormDraft,
} from './drop-form-draft';
import { DEFAULT_ROYALTY_BPS } from './scarce-royalty';
import { MUSIC_RELEASE_FORMATS } from './drop-audio';

function installMemoryLocalStorage() {
  const store = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
  vi.stubGlobal('window', { localStorage });
  return localStorage;
}

/** One-name cookie jar: `document.cookie` writes set or expire, reads join. */
function installCookieJar() {
  const jar = new Map<string, string>();
  vi.stubGlobal('document', {
    get cookie() {
      return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
    },
    set cookie(line: string) {
      const [pair, ...attrs] = line.split('; ');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at);
      if (attrs.includes('Max-Age=0')) jar.delete(name);
      else jar.set(name, pair.slice(at + 1));
    },
  });
  return jar;
}

function baseDraft(
  overrides: Partial<DropFormDraft> = {}
): Omit<DropFormDraft, 'savedAt'> {
  return {
    accountId: 'alice.near',
    templateId: 'art',
    title: '',
    idSuffix: 'ab12',
    description: '',
    seriesName: '',
    supplyInput: '',
    priceInput: '',
    startTime: '',
    endTime: '',
    eventStarts: '',
    eventEnds: '',
    placeDraft: '',
    accessEnds: '',
    maxPerWallet: '',
    royaltyBps: DEFAULT_ROYALTY_BPS,
    isCustomRoyalty: false,
    customRoyaltyInput: '',
    royaltyShares: [],
    transferable: true,
    burnable: false,
    uncancellable: false,
    renewable: false,
    maxRedeemsInput: '',
    draftAllowlist: [],
    artMode: 'single',
    musicFormat: 'single',
    writingFormat: 'issue',
    facets: [],
    variationSource: 'upload',
    variationsCid: '',
    variationsExt: 'png',
    coverSeatInput: '1',
    traitsCid: '',
    randomAssign: false,
    showAdvanced: false,
    ...overrides,
  };
}

describe('drop-form-draft', () => {
  beforeEach(() => {
    installMemoryLocalStorage().clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('treats empty defaults as no content', () => {
    expect(dropFormDraftHasContent(baseDraft())).toBe(false);
  });

  it('keeps a 25-edition or 1 NEAR draft', () => {
    expect(dropFormDraftHasContent(baseDraft({ supplyInput: '25' }))).toBe(
      true
    );
    expect(dropFormDraftHasContent(baseDraft({ priceInput: '1' }))).toBe(true);
  });

  it('loads an older draft that still carries a slug', () => {
    window.localStorage.setItem(
      'onsocial.drop-form-draft.v2:alice.near',
      JSON.stringify({
        ...baseDraft({ title: 'Old' }),
        slug: '',
        savedAt: Date.now(),
      })
    );
    const draft = loadDropFormDraft('alice.near');
    expect(draft?.title).toBe('Old');
    expect(draft).not.toHaveProperty('slug');
  });

  it('restores a postcard draft', () => {
    saveDropFormDraft(
      baseDraft({
        templateId: 'postcard',
        title: 'Thanks for coming',
        transferable: true,
        renewable: false,
        maxRedeemsInput: '',
      })
    );
    const loaded = loadDropFormDraft('alice.near');
    expect(loaded?.templateId).toBe('postcard');
    expect(loaded?.title).toBe('Thanks for coming');
    expect(loaded?.transferable).toBe(true);
    expect(loaded?.renewable).toBe(false);
    expect(loaded?.maxRedeemsInput).toBe('');
  });

  it('saves and loads a titled draft for the same account', () => {
    saveDropFormDraft(baseDraft({ title: 'Genesis Prints' }));
    const loaded = loadDropFormDraft('alice.near');
    expect(loaded?.title).toBe('Genesis Prints');
    expect(loaded?.idSuffix).toBe('ab12');
    expect(loadDropFormDraft('bob.near')).toBeNull();
  });

  it('clears empty saves and expired drafts', () => {
    saveDropFormDraft(baseDraft());
    expect(loadDropFormDraft('alice.near')).toBeNull();

    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    saveDropFormDraft(baseDraft({ title: 'Old' }));
    vi.setSystemTime(1_000_000 + DROP_FORM_DRAFT_TTL_MS + 1);
    expect(loadDropFormDraft('alice.near')).toBeNull();
  });

  it('keeps a dollar price unit and treats older drafts as NEAR', () => {
    saveDropFormDraft(baseDraft({ title: 'Prints', priceUnit: 'usd' }));
    expect(loadDropFormDraft('alice.near')?.priceUnit).toBe('usd');

    // The per-account draft wins over a single-slot one, so start from none.
    clearDropFormDraft('alice.near');
    const legacy = baseDraft({ title: 'Legacy' });
    delete (legacy as { priceUnit?: string }).priceUnit;
    window.localStorage.setItem(
      'onsocial.drop-form-draft.v1',
      JSON.stringify({ ...legacy, savedAt: Date.now() })
    );
    expect(loadDropFormDraft('alice.near')?.priceUnit).toBe('near');
  });

  it('restores every audio release format', () => {
    for (const musicFormat of MUSIC_RELEASE_FORMATS) {
      saveDropFormDraft(
        baseDraft({ templateId: 'audio', title: 'Show', musicFormat })
      );
      expect(loadDropFormDraft('alice.near')?.musicFormat).toBe(musicFormat);
    }
  });

  it('loads older drafts that omit burnable as No', () => {
    const legacy = baseDraft({ title: 'Legacy' });
    delete (legacy as { burnable?: boolean }).burnable;
    window.localStorage.setItem(
      'onsocial.drop-form-draft.v1',
      JSON.stringify({ ...legacy, savedAt: Date.now() })
    );
    expect(loadDropFormDraft('alice.near')?.burnable).toBe(false);
  });

  it('loads older drafts that omit uncancellable as cancellable', () => {
    const legacy = baseDraft({ title: 'Legacy lock' });
    delete (legacy as { uncancellable?: boolean }).uncancellable;
    window.localStorage.setItem(
      'onsocial.drop-form-draft.v1',
      JSON.stringify({ ...legacy, savedAt: Date.now() })
    );
    expect(loadDropFormDraft('alice.near')?.uncancellable).toBe(false);
  });

  it('clearDropFormDraft removes storage', () => {
    saveDropFormDraft(baseDraft({ title: 'Keep' }));
    clearDropFormDraft('alice.near');
    expect(loadDropFormDraft('alice.near')).toBeNull();
  });

  it('keeps one draft per account', () => {
    saveDropFormDraft(baseDraft({ title: 'Alice prints' }));
    saveDropFormDraft(
      baseDraft({ accountId: 'bob.near', title: 'Bob prints' })
    );
    expect(loadDropFormDraft('alice.near')?.title).toBe('Alice prints');
    expect(loadDropFormDraft('bob.near')?.title).toBe('Bob prints');

    clearDropFormDraft('bob.near');
    expect(loadDropFormDraft('bob.near')).toBeNull();
    expect(loadDropFormDraft('alice.near')?.title).toBe('Alice prints');
  });

  it('reads a single-slot draft for its owner only, then moves it', () => {
    window.localStorage.setItem(
      'onsocial.drop-form-draft.v1',
      JSON.stringify({ ...baseDraft({ title: 'Legacy' }), savedAt: Date.now() })
    );
    expect(loadDropFormDraft('bob.near')).toBeNull();
    expect(loadDropFormDraft('alice.near')?.title).toBe('Legacy');

    saveDropFormDraft(baseDraft({ title: 'Moved' }));
    expect(window.localStorage.getItem('onsocial.drop-form-draft.v1')).toBe(
      null
    );
    expect(loadDropFormDraft('alice.near')?.title).toBe('Moved');
  });

  it('round-trips optional generative rarity and ignores a bad payload', () => {
    saveDropFormDraft(
      baseDraft({
        title: 'Prints',
        generativeRarity: {
          supply: 3,
          layers: [
            {
              name: 'Background',
              traits: [{ name: 'Night', count: 2, pct: 66.7 }],
            },
          ],
        },
      })
    );
    expect(loadDropFormDraft('alice.near')?.generativeRarity?.supply).toBe(3);

    saveDropFormDraft(
      baseDraft({
        title: 'Prints',
        generativeRarity: { supply: 0, layers: [] } as never,
      })
    );
    expect(loadDropFormDraft('alice.near')?.generativeRarity).toBeUndefined();
  });

  it('mirrors the draft into a cookie the server reads for its owner only', () => {
    const jar = installCookieJar();
    saveDropFormDraft(baseDraft({ title: 'Neartopia Night' }));
    const value = jar.get(DROP_FORM_DRAFT_COOKIE);
    expect(value).toBeTruthy();

    expect(dropFormDraftFromCookie(value, 'alice.near')?.title).toBe(
      'Neartopia Night'
    );
    expect(
      dropFormDraftFromCookie(decodeURIComponent(value!), 'alice.near')?.title
    ).toBe('Neartopia Night');
    expect(dropFormDraftFromCookie(value, 'bob.near')).toBeNull();
    expect(dropFormDraftFromCookie(value, null)).toBeNull();
    expect(
      dropFormDraftFromCookie(
        value,
        'alice.near',
        Date.now() + DROP_FORM_DRAFT_TTL_MS + 1
      )
    ).toBeNull();
    expect(dropFormDraftFromCookie('not json', 'alice.near')).toBeNull();
  });

  it('keeps another account’s cookie and drops one too big to send', () => {
    const jar = installCookieJar();
    saveDropFormDraft(baseDraft({ title: 'Alice prints' }));
    clearDropFormDraft('bob.near');
    expect(jar.has(DROP_FORM_DRAFT_COOKIE)).toBe(true);

    saveDropFormDraft(
      baseDraft({ title: 'Long', seriesName: 'x'.repeat(4000) })
    );
    expect(jar.has(DROP_FORM_DRAFT_COOKIE)).toBe(false);
    expect(loadDropFormDraft('alice.near')?.title).toBe('Long');

    saveDropFormDraft(baseDraft({ title: 'Short again' }));
    clearDropFormDraft('alice.near');
    expect(jar.has(DROP_FORM_DRAFT_COOKIE)).toBe(false);
  });

  it('moves a single-slot draft into the cookie on first read', () => {
    const jar = installCookieJar();
    window.localStorage.setItem(
      'onsocial.drop-form-draft.v1',
      JSON.stringify({ ...baseDraft({ title: 'Legacy' }), savedAt: Date.now() })
    );
    expect(loadDropFormDraft('alice.near')?.title).toBe('Legacy');
    expect(window.localStorage.getItem('onsocial.drop-form-draft.v1')).toBe(
      null
    );
    expect(
      dropFormDraftFromCookie(jar.get(DROP_FORM_DRAFT_COOKIE), 'alice.near')
        ?.title
    ).toBe('Legacy');
  });

  it('paints a long allowlist draft without the list, then fills it', () => {
    const jar = installCookieJar();
    const draftAllowlist = Array.from({ length: 120 }, (_, i) => ({
      account_id: `collector-${i}.testnet`,
      allocation: 1,
    }));
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    saveDropFormDraft(baseDraft({ title: 'Members', draftAllowlist }));

    const painted = dropFormDraftFromCookie(
      jar.get(DROP_FORM_DRAFT_COOKIE),
      'alice.near'
    );
    expect(painted?.title).toBe('Members');
    expect(painted?.draftAllowlist).toEqual([]);
    expect(paintedDraftRest(painted!)?.draftAllowlist).toHaveLength(120);

    vi.setSystemTime(2_000_000);
    saveDropFormDraft(baseDraft({ title: 'Members', draftAllowlist }));
    expect(paintedDraftRest(painted!)).toBeNull();
  });

  it('paints a long-description draft without it, then fills it', () => {
    const jar = installCookieJar();
    const description = '🎟️'.repeat(400);
    vi.useFakeTimers();
    vi.setSystemTime(1_000_000);
    saveDropFormDraft(baseDraft({ title: 'Long', description }));

    const painted = dropFormDraftFromCookie(
      jar.get(DROP_FORM_DRAFT_COOKIE),
      'alice.near'
    );
    expect(painted?.title).toBe('Long');
    expect(painted?.description).toBe('');
    expect(paintedDraftRest(painted!)?.description).toBe(description);
  });

  it('has nothing to fill when the cookie carried the whole draft', () => {
    const jar = installCookieJar();
    saveDropFormDraft(baseDraft({ title: 'Short', description: 'One line.' }));
    const painted = dropFormDraftFromCookie(
      jar.get(DROP_FORM_DRAFT_COOKIE),
      'alice.near'
    );
    expect(painted?.description).toBe('One line.');
    expect(paintedDraftRest(painted!)).toBeNull();
  });
});
