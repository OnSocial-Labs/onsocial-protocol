import { describe, expect, it } from 'vitest';
import {
  protocolSettingsComposeKindHint,
  protocolSettingsWhisper,
} from '@/features/protocol/protocol-settings-compose';
import { PROTOCOL_POLICY_ACTION_OPTIONS } from '@/features/protocol/protocol-policy';

describe('protocolSettingsWhisper', () => {
  it('guides each action with bond on confirm', () => {
    expect(protocolSettingsWhisper('update_vote_policy', '0.1 NEAR')).toBe(
      'Threshold and quorum · 0.1 NEAR bond on confirm.'
    );
    expect(protocolSettingsWhisper('update_permissions', '0.1 NEAR')).toBe(
      'Public role propose kinds · 0.1 NEAR bond on confirm.'
    );
    expect(protocolSettingsWhisper('remove_role', null)).toBe(
      'Choose a role to remove · confirm to submit.'
    );
    expect(protocolSettingsWhisper('update_parameters', '0.1 NEAR')).toBe(
      'Bond and voting period · 0.1 NEAR bond on confirm.'
    );
  });

  it('covers every settings action id', () => {
    for (const option of PROTOCOL_POLICY_ACTION_OPTIONS) {
      expect(protocolSettingsWhisper(option.id, '0.1 NEAR')).toMatch(
        /bond on confirm\.$/
      );
      expect(protocolSettingsComposeKindHint(option.id)).toBe('');
    }
  });
});
