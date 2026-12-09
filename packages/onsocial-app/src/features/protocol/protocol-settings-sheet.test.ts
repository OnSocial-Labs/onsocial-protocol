import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { seedProtocolSettingsPolicyFields } from '@/features/protocol/protocol-settings-sheet';
import { retainProtocolDaoPolicy } from '@/features/protocol/dao-workspace-panel';
import type { ProtocolDaoPolicy } from '@/features/protocol/types';

const here = dirname(fileURLToPath(import.meta.url));
const settingsSrc = readFileSync(join(here, 'protocol-settings-sheet.tsx'), 'utf8');

describe('ProtocolSettingsSheet open lifecycle', () => {
  it('does not remount the form on soft daoPolicy identity churn', () => {
    expect(settingsSrc).toContain(
      '// Face + daoPolicy are open-commit snapshots — soft refresh must not remount.'
    );
    expect(settingsSrc).toContain(
      '}, [open, daoAccountId, accountId, initialAction]);'
    );
    expect(settingsSrc).not.toMatch(
      /\[open, daoAccountId, accountId, daoPolicy, initialAction\]/
    );
    // Duplicate availableActions clamp was deleted — only one remains.
    expect(
      settingsSrc.split('availableActions.some((option) => option.id === current)')
        .length - 1
    ).toBe(1);
  });

  it('matches Create compose hierarchy (whisper, compact change type, no empty copy)', () => {
    expect(settingsSrc).toContain('protocolSettingsWhisper(actionId, composeBondLabel)');
    expect(settingsSrc).toContain('protocolSettingsComposeKindHint(actionId)');
    expect(settingsSrc).not.toContain('Fill the fields, then confirm bond and submit.');
    expect(settingsSrc).not.toContain('No changes yet.');
    expect(settingsSrc).not.toContain('protocol-policy-summary');
    expect(settingsSrc).toContain('removeRoleTouched');
    expect(settingsSrc).toContain('setRemoveRoleTouched(true)');
    expect(settingsSrc).toContain('ProtocolPermissionToggles');
    expect(settingsSrc).toContain('ProtocolPolicyDescriptionField');
    expect(settingsSrc).toContain('protocolPolicyDescriptionReady');
    expect(settingsSrc).toContain('normalizeBoundedNote(description)');
    expect(settingsSrc).not.toContain('placeholder="Optional rationale"');
    expect(settingsSrc).not.toContain('placeholder="reviewers"');
  });

  it('keeps Permissions public-only and hides toggles when none editable', () => {
    expect(settingsSrc).toContain(
      'Public propose kinds only. Council vote rights stay with'
    );
    expect(settingsSrc).toContain(
      'No public roles to edit. Council vote rights stay with'
    );
    expect(settingsSrc).toMatch(
      /editableRoles\.length === 0 \? \([\s\S]*No public roles to edit/
    );
    expect(settingsSrc).not.toContain('No editable roles.');
    expect(settingsSrc).toContain('PROTOCOL_PROPOSE_ALL_PERMISSIONS');
    expect(settingsSrc).toContain('Propose all');
  });

  it('stays ready when face eligibility is already known', () => {
    expect(settingsSrc).toContain(
      'face && !(face.isLoading && !face.eligibility)'
    );
    expect(settingsSrc).toContain('setLoadState(\'ready\')');
  });

  it('uses AmountField for proposal bond money (mono seat)', () => {
    expect(settingsSrc).toContain('Proposal bond (NEAR)');
    expect(settingsSrc).toContain('<AmountField');
    expect(settingsSrc).toContain('PROTOCOL_BOND_NEAR_INPUT_DECIMALS');
    expect(settingsSrc).not.toMatch(
      /Proposal bond \(NEAR\)[\s\S]*?inputMode="decimal"/
    );
  });

  it('seeds vote / bond / period from policy without network', () => {
    const policy: ProtocolDaoPolicy = {
      proposal_bond: '100000000000000000000000',
      proposal_period: '604800000000000',
      default_vote_policy: {
        weight_kind: 'RoleWeight',
        quorum: '0',
        threshold: [1, 2],
      },
    };
    const seeded = seedProtocolSettingsPolicyFields(policy);
    expect(seeded.bondNear).toBe('0.1');
    expect(seeded.periodDays).toBe('7');
    expect(seeded.voteThresholdPresetId).toBe('pct_50');
  });
});

describe('retainProtocolDaoPolicy', () => {
  it('keeps the previous ref when soft feed returns equal facts', () => {
    const prev: ProtocolDaoPolicy = {
      proposal_bond: '1',
      proposal_period: '2',
      roles: [{ name: 'council', kind: { Group: ['a.near'] } }],
    };
    const next: ProtocolDaoPolicy = {
      proposal_bond: '1',
      proposal_period: '2',
      roles: [{ name: 'council', kind: { Group: ['a.near'] } }],
    };
    expect(retainProtocolDaoPolicy(prev, next)).toBe(prev);
    expect(retainProtocolDaoPolicy(prev, { ...next, proposal_bond: '9' })).toEqual({
      ...next,
      proposal_bond: '9',
    });
  });
});
