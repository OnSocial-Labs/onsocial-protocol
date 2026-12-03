import {
  REPUTATION_SCORES_GRAPHQL_FIELDS,
  type ReputationEntry,
} from '@onsocial/sdk';
import {
  formatNearCompact as formatNearCompactExact,
  formatSocialCompact as formatSocialCompactExact,
  type TokenYocto,
} from '@onsocial/sdk/amount';

export type { ReputationEntry };
export { REPUTATION_SCORES_GRAPHQL_FIELDS };

/** Balance readout. A value that rounds away is `0`, not `0.00`. */
export function formatNearCompact(yocto: TokenYocto): string {
  return formatNearCompactExact(yocto) ?? '0';
}

/** Balance readout. A value that rounds away is `0`, not `0.00`. */
export function formatSocialCompact(yocto: TokenYocto): string {
  return formatSocialCompactExact(yocto) ?? '0';
}
