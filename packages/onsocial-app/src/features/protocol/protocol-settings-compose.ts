import type { ProtocolPolicyActionId } from '@/features/protocol/protocol-policy';

/** Settings task whisper — kind guide + bond, same cadence as Create. */
export function protocolSettingsWhisper(
  actionId: ProtocolPolicyActionId,
  bondLabel: string | null
): string {
  const bond = bondLabel ? ` · ${bondLabel} bond on confirm` : '';

  switch (actionId) {
    case 'update_vote_policy':
      return `Threshold and quorum${bond || ' · confirm to submit'}.`;
    case 'update_permissions':
      return `Public role propose kinds${bond || ' · confirm to submit'}.`;
    case 'update_parameters':
      return `Bond and voting period${bond || ' · confirm to submit'}.`;
    case 'update_config':
      // Not in Settings picker — Edit profile owns ChangeConfig.
      return `Name and purpose${bond || ' · confirm to submit'}.`;
    case 'add_role':
      return `Name and access${bond || ' · confirm to submit'}.`;
    case 'remove_role':
      return `Choose a role to remove${bond || ' · confirm to submit'}.`;
    default:
      return `Fill the form${bond || ' · confirm to submit'}.`;
  }
}

/**
 * Compose Change type hint — empty when the header whisper already guides
 * (matches `protocolCreateComposeKindHint` for most Create kinds).
 */
export function protocolSettingsComposeKindHint(
  _actionId: ProtocolPolicyActionId
): string {
  return '';
}
