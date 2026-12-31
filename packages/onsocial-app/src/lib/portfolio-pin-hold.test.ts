import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearPinnedDropHoldCacheForTests,
  readPinnedDropHold,
  writePinnedDropHold,
} from './portfolio-pin-hold';

describe('portfolio pin hold cache', () => {
  beforeEach(() => {
    clearPinnedDropHoldCacheForTests();
  });

  it('keeps a known hold for the same page and drop', () => {
    expect(readPinnedDropHold('fan.testnet', 'midnight-ep')).toBeNull();
    writePinnedDropHold('fan.testnet', 'midnight-ep', true);
    expect(readPinnedDropHold('Fan.testnet', 'midnight-ep')).toBe(true);
    writePinnedDropHold('fan.testnet', 'midnight-ep', false);
    expect(readPinnedDropHold('fan.testnet', 'midnight-ep')).toBe(false);
  });
});
