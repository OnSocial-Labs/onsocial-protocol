import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import {
  clearDropPinDraft,
  clipPinFingerprint,
  dropPinDraftTemplateId,
  dropPinSyncStep,
  fileFingerprint,
  loadDropPinDraft,
  musicPinFingerprint,
  pinFileOnce,
  pinFilesOnce,
  pinOptionalFilesOnce,
  saveDropPinDraft,
  DROP_PIN_DRAFT_TTL_MS,
} from './drop-pin-draft';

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

describe('drop-pin-draft', () => {
  beforeEach(() => {
    installMemoryLocalStorage().clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('fingerprints files by name, size, and lastModified', () => {
    const file = new File(['x'], 'cover.png', { type: 'image/png' });
    expect(fileFingerprint(file)).toContain('cover.png');
    expect(fileFingerprint(file)).toContain(String(file.size));
  });

  it('saves and loads a music draft for the same account', () => {
    const cover = new File(['c'], 'cover.png', { type: 'image/png' });
    const track = new File(['t'], 'song.mp3', { type: 'audio/mpeg' });
    const fingerprint = musicPinFingerprint({
      format: 'single',
      tracks: [track],
      lyrics: [''],
      cover,
    });
    saveDropPinDraft({
      kind: 'music',
      templateId: 'audio',
      musicFormat: 'single',
      accountId: 'alice.near',
      fingerprint,
      savedAt: Date.now(),
      pinned: {
        playable: [{ cid: 'bafyTrack', mime: 'audio/mpeg', title: 'song' }],
        coverCid: 'bafyCover',
        coverHash: 'hash',
      },
    });
    const loaded = loadDropPinDraft('alice.near');
    expect(loaded?.kind).toBe('music');
    if (loaded?.kind === 'music') {
      expect(loaded.templateId).toBe('audio');
      expect(loaded.musicFormat).toBe('single');
      expect(loaded.pinned.coverCid).toBe('bafyCover');
      expect(loaded.fingerprint).toBe(fingerprint);
    }
    expect(loadDropPinDraft('bob.near')).toBeNull();
  });

  it('requires templateId and pieceCount for large-set drafts', () => {
    saveDropPinDraft({
      kind: 'large-set',
      templateId: 'art',
      accountId: 'alice.near',
      fingerprint: 'large-set::a',
      savedAt: Date.now(),
      pinned: { cid: 'bafySet', ext: 'png', pieceCount: 120 },
    });
    const loaded = loadDropPinDraft('alice.near');
    expect(loaded?.kind).toBe('large-set');
    if (loaded?.kind === 'large-set') {
      expect(loaded.templateId).toBe('art');
      expect(loaded.pinned.pieceCount).toBe(120);
    }

    // Missing templateId is rejected by the v2 reader.
    window.localStorage.setItem(
      'onsocial.drop-pin-draft.v2',
      JSON.stringify({
        kind: 'large-set',
        accountId: 'alice.near',
        fingerprint: 'large-set::b',
        savedAt: Date.now(),
        pinned: { cid: 'bafySet', ext: 'png', pieceCount: 3 },
      })
    );
    expect(loadDropPinDraft('alice.near')).toBeNull();
  });

  it('saves and loads a generate-job draft', () => {
    saveDropPinDraft({
      kind: 'generate-job',
      templateId: 'art',
      accountId: 'alice.near',
      fingerprint: 'generate-job::job-1',
      savedAt: Date.now(),
      jobId: 'job-1',
    });
    const loaded = loadDropPinDraft('alice.near');
    expect(loaded?.kind).toBe('generate-job');
    if (loaded?.kind === 'generate-job') {
      expect(loaded.jobId).toBe('job-1');
      expect(loaded.templateId).toBe('art');
    }

    window.localStorage.setItem(
      'onsocial.drop-pin-draft.v2',
      JSON.stringify({
        kind: 'generate-job',
        templateId: 'art',
        accountId: 'alice.near',
        fingerprint: 'generate-job::empty',
        savedAt: Date.now(),
        jobId: '   ',
      })
    );
    expect(loadDropPinDraft('alice.near')).toBeNull();
  });

  it('restores an art or postcard clip without becoming audio', () => {
    const clip = new File(['a'], 'note.mp3', { type: 'audio/mpeg' });
    const fingerprint = clipPinFingerprint(clip);
    saveDropPinDraft({
      kind: 'clip',
      templateId: 'postcard',
      accountId: 'alice.near',
      fingerprint,
      savedAt: Date.now(),
      pinned: {
        playable: [{ cid: 'bafyNote', mime: 'audio/mpeg', title: 'note' }],
      },
    });
    const loaded = loadDropPinDraft('alice.near');
    expect(loaded?.kind).toBe('clip');
    if (loaded?.kind === 'clip') {
      expect(loaded.templateId).toBe('postcard');
      expect(loaded.pinned.playable).toEqual([
        { cid: 'bafyNote', mime: 'audio/mpeg', title: 'note' },
      ]);
      expect(loaded.fingerprint).toBe(fingerprint);
    }
  });

  it('expires drafts past the TTL', () => {
    vi.useFakeTimers();
    saveDropPinDraft({
      kind: 'large-set',
      templateId: 'custom',
      accountId: 'alice.near',
      fingerprint: 'large-set::a',
      savedAt: Date.now(),
      pinned: { cid: 'bafySet', ext: 'png', pieceCount: 50 },
    });
    vi.advanceTimersByTime(DROP_PIN_DRAFT_TTL_MS + 1);
    expect(loadDropPinDraft('alice.near')).toBeNull();
  });

  it('clears drafts', () => {
    saveDropPinDraft({
      kind: 'writing',
      templateId: 'writing',
      writingFormat: 'book',
      accountId: 'alice.near',
      fingerprint: 'writing::a',
      savedAt: Date.now(),
      pinned: {
        writingManifestCid: 'bafyMan',
        writingFormat: 'book',
        chapterCount: 2,
        coverCid: 'bafyCover',
        coverHash: 'hash',
        hasBookPdf: true,
      },
    });
    const loaded = loadDropPinDraft('alice.near');
    expect(loaded?.kind).toBe('writing');
    if (loaded?.kind === 'writing') {
      expect(loaded.pinned.hasBookPdf).toBe(true);
    }
    clearDropPinDraft();
    expect(loadDropPinDraft('alice.near')).toBeNull();
  });
});

describe('dropPinDraftTemplateId', () => {
  it('names the kind a stored pin resumes', () => {
    expect(dropPinDraftTemplateId({ kind: 'music', templateId: 'art' })).toBe(
      'audio'
    );
    expect(
      dropPinDraftTemplateId({ kind: 'writing', templateId: 'writing' })
    ).toBe('writing');
    expect(
      dropPinDraftTemplateId({ kind: 'clip', templateId: 'postcard' })
    ).toBe('postcard');
    expect(dropPinDraftTemplateId({ kind: 'clip', templateId: 'art' })).toBe(
      'art'
    );
    expect(
      dropPinDraftTemplateId({ kind: 'large-set', templateId: 'custom' })
    ).toBe('custom');
    expect(
      dropPinDraftTemplateId({ kind: 'generate-job', templateId: 'art' })
    ).toBe('art');
  });
});

describe('dropPinSyncStep', () => {
  const music = { kind: 'music' as const, fingerprint: 'a' };

  it('writes a live pin back once its stored copy is gone', () => {
    expect(dropPinSyncStep('music', 'a', 'a', null)).toBe('save');
    expect(dropPinSyncStep('music', 'a', 'a', music)).toBeNull();
  });

  it('never overwrites another pin in the one slot', () => {
    expect(
      dropPinSyncStep('clip', 'c', 'c', { kind: 'music', fingerprint: 'a' })
    ).toBeNull();
  });

  it('resumes a stored pin the picked files match', () => {
    expect(dropPinSyncStep('music', null, 'a', music)).toBe('revive');
    expect(dropPinSyncStep('music', 'old', 'a', music)).toBe('revive');
  });

  it('clears a stored pin of this kind the files no longer match', () => {
    expect(dropPinSyncStep('music', null, 'b', music)).toBe('clear');
    expect(dropPinSyncStep('music', 'a', 'b', music)).toBe('clear');
  });

  it('leaves the slot alone with no files or another kind stored', () => {
    expect(dropPinSyncStep('music', 'a', null, music)).toBeNull();
    expect(dropPinSyncStep('writing', null, 'b', music)).toBeNull();
  });
});

describe('pinFilesOnce', () => {
  const pinned = (name: string) => ({ cid: `bafy-${name}`, size: 1, mime: '' });

  it('keeps files that landed before a cancel and uploads only the rest', async () => {
    const a = new File(['a'], 'a');
    const b = new File(['b'], 'b');
    const cache = new WeakMap();
    const batches: string[][] = [];
    let cancel = true;
    const storage = {
      upload: vi.fn(),
      async uploadMany(
        files: Blob[],
        opts?: {
          onUploaded?: (r: ReturnType<typeof pinned>, i: number) => void;
        }
      ) {
        const names = files.map((f) => (f as File).name);
        batches.push(names);
        if (cancel) {
          opts?.onUploaded?.(pinned(names[0]!), 0);
          throw new DOMException('Aborted', 'AbortError');
        }
        return names.map(pinned);
      },
    };
    await expect(pinFilesOnce(storage, cache, [a, b])).rejects.toThrow();

    cancel = false;
    const out = await pinFilesOnce(storage, cache, [a, b]);
    expect(batches).toEqual([['a', 'b'], ['b']]);
    expect(out.map((r) => r.cid)).toEqual(['bafy-a', 'bafy-b']);
  });

  it('reuses a pinned single file', async () => {
    const cover = new File(['c'], 'c');
    const cache = new WeakMap();
    const storage = {
      upload: vi.fn(async () => pinned('c')),
      uploadMany: vi.fn(),
    };
    await pinFileOnce(storage, cache, cover);
    await pinFileOnce(storage, cache, cover);
    expect(storage.upload).toHaveBeenCalledTimes(1);
  });
});

describe('pinOptionalFilesOnce', () => {
  const pinned = (name: string) => ({ cid: `bafy-${name}`, size: 1, mime: '' });

  it('pins present files and keeps empty slots in place', async () => {
    const a = new File(['a'], 'a');
    const c = new File(['c'], 'c');
    const storage = {
      upload: vi.fn(),
      uploadMany: vi.fn(async (files: Blob[]) =>
        files.map((f) => pinned((f as File).name))
      ),
    };
    const out = await pinOptionalFilesOnce(storage, new WeakMap(), [
      a,
      null,
      c,
    ]);
    expect(out.map((r) => r?.cid ?? null)).toEqual(['bafy-a', null, 'bafy-c']);
    expect(storage.uploadMany).toHaveBeenCalledTimes(1);
  });

  it('uploads nothing when every slot is empty', async () => {
    const storage = { upload: vi.fn(), uploadMany: vi.fn() };
    const out = await pinOptionalFilesOnce(storage, new WeakMap(), [
      null,
      null,
    ]);
    expect(out).toEqual([null, null]);
    expect(storage.uploadMany).not.toHaveBeenCalled();
  });
});
