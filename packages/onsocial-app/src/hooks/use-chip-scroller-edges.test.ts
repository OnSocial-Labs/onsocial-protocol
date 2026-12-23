import { describe, expect, it } from 'vitest';
import {
  chipRevealScrollLeft,
  chipScrollerEdges,
} from '@/hooks/use-chip-scroller-edges';

describe('chipScrollerEdges', () => {
  it('stays quiet when every chip fits', () => {
    expect(
      chipScrollerEdges({ scrollWidth: 200, clientWidth: 200, scrollLeft: 0 })
    ).toEqual({ start: false, end: false });
  });

  it('fades the end while later chips are clipped', () => {
    expect(
      chipScrollerEdges({ scrollWidth: 401, clientWidth: 288, scrollLeft: 0 })
    ).toEqual({ start: false, end: true });
  });

  it('fades both edges in the middle of a rail', () => {
    expect(
      chipScrollerEdges({ scrollWidth: 401, clientWidth: 288, scrollLeft: 40 })
    ).toEqual({ start: true, end: true });
  });

  it('fades only the start once the rail is scrolled to the end', () => {
    expect(
      chipScrollerEdges({
        scrollWidth: 401,
        clientWidth: 288,
        scrollLeft: 113,
      })
    ).toEqual({ start: true, end: false });
  });
});

describe('chipRevealScrollLeft', () => {
  const scroller = { left: 16, right: 304, scrollLeft: 0 };

  it('leaves a chip in full view where it is', () => {
    expect(chipRevealScrollLeft(scroller, { left: 100, right: 180 })).toBe(
      null
    );
  });

  it('ignores a sub-pixel overhang at the end of the rail', () => {
    expect(
      chipRevealScrollLeft(
        { ...scroller, scrollLeft: 161 },
        { left: 241.8, right: 304.4 }
      )
    ).toBe(null);
  });

  it('centres a chip cut off at the end', () => {
    expect(chipRevealScrollLeft(scroller, { left: 280, right: 360 })).toBe(160);
  });

  it('centres a chip cut off at the start without going below zero', () => {
    expect(
      chipRevealScrollLeft(
        { ...scroller, scrollLeft: 60 },
        { left: -20, right: 40 }
      )
    ).toBe(0);
  });
});
