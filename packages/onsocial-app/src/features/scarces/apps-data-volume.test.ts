import { describe, expect, it } from 'vitest';
import { appVolumeNearLabel } from './apps-data';

const YOCTO = '12400000000000000000000000';

describe('appVolumeNearLabel', () => {
  it('formats a stringified sales volume above 2^53 as exact NEAR', () => {
    const row = JSON.parse(`{"salesVolume":"${YOCTO}"}`) as {
      salesVolume: string;
    };
    expect(row.salesVolume).toBe(YOCTO);
    expect(appVolumeNearLabel(row.salesVolume)).toBe('12.4');
  });

  it('hides a zero volume', () => {
    expect(appVolumeNearLabel('0')).toBe('0');
  });

  it('prints 4 NEAR without a trailing zero', () => {
    expect(appVolumeNearLabel('4000000000000000000000000')).toBe('4');
  });

  it('labels a flag-off JSON number above 2^53 as non-zero NEAR', () => {
    const row = JSON.parse('{"salesVolume":1.24e25}') as {
      salesVolume: number;
    };
    expect(appVolumeNearLabel(row.salesVolume)).toBe('12.4');
    expect(appVolumeNearLabel(row.salesVolume)).not.toBe('0');
  });
});
