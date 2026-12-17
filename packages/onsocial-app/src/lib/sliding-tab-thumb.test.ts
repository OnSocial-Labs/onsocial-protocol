import { describe, expect, it } from 'vitest';
import {
  positionSlidingTabThumb,
  positionSlidingTabThumbLerp,
} from '@/lib/sliding-tab-thumb';

function mockEl(box: {
  offsetLeft: number;
  offsetTop: number;
  offsetWidth: number;
  offsetHeight: number;
}): HTMLElement {
  return box as unknown as HTMLElement;
}

function mockThumb(): HTMLElement {
  const style: Record<string, string> = {};
  return { style } as unknown as HTMLElement;
}

describe('sliding tab thumb', () => {
  it('positions the thumb on the active tab box', () => {
    const thumb = mockThumb();
    const tab = mockEl({
      offsetLeft: 12,
      offsetTop: 4,
      offsetWidth: 80,
      offsetHeight: 28,
    });
    positionSlidingTabThumb(thumb, tab);
    expect(thumb.style.width).toBe('80px');
    expect(thumb.style.height).toBe('28px');
    expect(thumb.style.transform).toBe('translate3d(12px, 4px, 0)');
  });

  it('lerps between two tab boxes', () => {
    const thumb = mockThumb();
    const first = mockEl({
      offsetLeft: 0,
      offsetTop: 2,
      offsetWidth: 100,
      offsetHeight: 24,
    });
    const second = mockEl({
      offsetLeft: 110,
      offsetTop: 2,
      offsetWidth: 60,
      offsetHeight: 24,
    });
    positionSlidingTabThumbLerp(thumb, first, second, 0.5);
    expect(thumb.style.width).toBe('80px');
    expect(thumb.style.transform).toBe('translate3d(55px, 2px, 0)');
  });
});