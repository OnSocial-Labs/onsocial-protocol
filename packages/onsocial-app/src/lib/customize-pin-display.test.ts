import { describe, expect, it } from 'vitest';
import {
  customizePinSeatVisible,
  customizePinSummary,
} from '@/lib/customize-pin-display';

describe('customizePinSeatVisible', () => {
  it('keeps a saved pin on first paint before the catalog returns', () => {
    expect(
      customizePinSeatVisible({
        pinnedId: 'album-1',
        choicesReady: false,
        choiceCount: 0,
      })
    ).toBe(true);
  });

  it('hides an empty catalog until choices are ready', () => {
    expect(
      customizePinSeatVisible({
        pinnedId: null,
        choicesReady: false,
        choiceCount: 0,
      })
    ).toBe(false);
    expect(
      customizePinSeatVisible({
        pinnedId: null,
        choicesReady: true,
        choiceCount: 0,
      })
    ).toBe(false);
  });
});

describe('customizePinSummary', () => {
  it('never falls back to Saved', () => {
    expect(
      customizePinSummary({
        noneLabel: 'No song',
        pinnedId: 'album-1',
        title: null,
        eligible: null,
      })
    ).toEqual({ label: '\u00a0', pending: true });
  });

  it('keeps a named pin while eligibility is still unknown', () => {
    expect(
      customizePinSummary({
        noneLabel: 'No song',
        pinnedId: 'album-1',
        title: 'Night Drive',
        eligible: null,
      })
    ).toEqual({ label: 'Night Drive', pending: false });
  });

  it('names an eligible pin and clears an ineligible leftover', () => {
    expect(
      customizePinSummary({
        noneLabel: 'No song',
        pinnedId: 'album-1',
        title: 'Night Drive',
        eligible: true,
      })
    ).toEqual({ label: 'Night Drive', pending: false });
    expect(
      customizePinSummary({
        noneLabel: 'No song',
        pinnedId: 'album-1',
        title: 'Night Drive',
        eligible: false,
      })
    ).toEqual({ label: 'No song', pending: false });
  });
});
