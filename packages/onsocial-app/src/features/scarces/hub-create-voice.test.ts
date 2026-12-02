import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  HUB_CREATE_ADD_BANNER,
  HUB_CREATE_ADD_LOGO,
  HUB_CREATE_CHANGE_BANNER,
  HUB_CREATE_CHANGE_LOGO,
  HUB_CREATE_PROPOSE,
  hubCreateAboutToggle,
} from '@/features/scarces/hub-create-voice';

const here = join(__dirname);

describe('hubCreateAboutToggle', () => {
  it('says Add, Edit, or Hide — one name, About', () => {
    expect(hubCreateAboutToggle({ open: false, hasText: false })).toBe(
      'Add about'
    );
    expect(hubCreateAboutToggle({ open: false, hasText: true })).toBe(
      'Edit about'
    );
    expect(hubCreateAboutToggle({ open: true, hasText: false })).toBe(
      'Hide about'
    );
    expect(hubCreateAboutToggle({ open: true, hasText: true })).toBe(
      'Hide about'
    );
  });

  it('names look tools Banner and Logo, not Cover or Crest', () => {
    expect(HUB_CREATE_ADD_BANNER).toBe('Add banner');
    expect(HUB_CREATE_ADD_LOGO).toBe('Add logo');
    expect(HUB_CREATE_CHANGE_BANNER).toBe('Change banner');
    expect(HUB_CREATE_CHANGE_LOGO).toBe('Change logo');
  });

  it('keeps Propose hub for As DAO create', () => {
    expect(HUB_CREATE_PROPOSE).toBe('Propose hub');
    const panel = readFileSync(join(here, 'create-app-panel.tsx'), 'utf8');
    expect(panel).toContain('buildDaoHubRegisterProposalPayload');
    expect(panel).toContain('HUB_CREATE_PROPOSE');
    expect(panel).toContain('Propose hub as DAO?');
    expect(panel).toContain('COMPOSER_AUTHOR_DAO');
  });

  it('routes DAO-owned hub manage through Propose on the same sheets', () => {
    const page = readFileSync(join(here, 'app-page-panel.tsx'), 'utf8');
    expect(page).toContain('useHubDaoOwnerPropose');
    expect(page).toContain('canProposeAsOwner');
    expect(page).toContain('daoPropose={hubDaoPropose}');
    const manage = readFileSync(join(here, 'hub-manage-sheets.tsx'), 'utf8');
    expect(manage).toContain('Propose changes');
    expect(manage).toContain('submitHubDaoProposal');
  });
});

