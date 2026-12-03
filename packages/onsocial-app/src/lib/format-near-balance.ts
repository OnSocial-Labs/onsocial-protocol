import {
  formatNearCompact as formatNearCompactExact,
  type TokenYocto,
} from '@onsocial/sdk/amount';

/** Balance readout. A value that rounds away is `0`, not `0.00`. */
export function formatNearCompact(yocto: TokenYocto): string {
  return formatNearCompactExact(yocto) ?? '0';
}
