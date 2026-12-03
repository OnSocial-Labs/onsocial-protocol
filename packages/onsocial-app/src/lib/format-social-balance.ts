import {
  formatSocialCompact as formatSocialCompactExact,
  yoctoToSocial,
  type TokenYocto,
} from '@onsocial/sdk/amount';

export { yoctoToSocial, type TokenYocto as SocialYocto };

/**
 * Balance readout. A value that rounds away is `0`, not `0.00`.
 * Activity and push use {@link formatSocialCompactExact} and omit the label.
 */
export function formatSocialCompact(yocto: TokenYocto): string {
  return formatSocialCompactExact(yocto) ?? '0';
}
