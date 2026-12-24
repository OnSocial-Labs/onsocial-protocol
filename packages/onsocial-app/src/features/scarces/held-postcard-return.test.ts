import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  heldPostcardReturnFaceFor,
  readHeldPostcardReturnRecord,
  rememberHeldPostcardReturn,
  takeHeldPostcardReturn,
} from './held-postcard-return';

function installMemorySession() {
  const data = new Map<string, string>();
  const storage = {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  } satisfies Storage;
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: storage,
  });
}

function setPath(path: string) {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: {
        pathname: path.split('?')[0],
        search: path.includes('?') ? `?${path.split('?')[1]}` : '',
      },
    },
  });
}

describe('held postcard return', () => {
  beforeEach(() => {
    installMemorySession();
    setPath('/@alice.near/collectibles');
  });

  afterEach(() => {
    sessionStorage.clear();
  });

  it('reopens only on the screen that left for the sender', () => {
    expect(rememberHeldPostcardReturn('postcard-note:1', 'back', 'shelf')).toBe(
      '/@alice.near/collectibles'
    );
    expect(
      heldPostcardReturnFaceFor(
        readHeldPostcardReturnRecord(),
        'postcard-note:1',
        'shelf'
      )
    ).toBeNull();
    setPath('/collection/postcard-note');
    expect(takeHeldPostcardReturn('postcard-note:1')).toBeNull();
    setPath('/@alice.near/collectibles');
    expect(takeHeldPostcardReturn('postcard-note:1')).toEqual({ face: 'back' });
    expect(takeHeldPostcardReturn('postcard-note:1')).toBeNull();
  });

  it('reads the saved side without consuming it', () => {
    rememberHeldPostcardReturn('postcard-note:1', 'back', 'drop');
    setPath('/@maya.near');
    expect(readHeldPostcardReturnRecord()?.left).toBe(true);
    setPath('/@alice.near/collectibles');
    const record = readHeldPostcardReturnRecord();
    expect(
      heldPostcardReturnFaceFor(record, 'postcard-note:1', 'shelf')
    ).toBeNull();
    expect(heldPostcardReturnFaceFor(record, 'postcard-note:1', 'drop')).toBe(
      'back'
    );
    expect(heldPostcardReturnFaceFor(record, 'postcard-note:1', 'drop')).toBe(
      'back'
    );
    expect(takeHeldPostcardReturn('postcard-note:1')).toEqual({ face: 'back' });
    expect(
      heldPostcardReturnFaceFor(
        readHeldPostcardReturnRecord(),
        'postcard-note:1',
        'drop'
      )
    ).toBeNull();
  });
});
