import { describe, expect, it } from 'vitest';
import {
  DAO_CREATE_ADD_COVER,
  DAO_CREATE_ADD_CREST,
  DAO_CREATE_CHANGE_COVER,
  DAO_CREATE_CHANGE_CREST,
  DAO_CREATE_CONNECT_CTA,
  DAO_CREATE_CONNECT_HINT,
  DAO_CREATE_DEFAULT_POLICY,
  DAO_CREATE_FORM_ID,
  DAO_CREATE_PUBLISH,
  DAO_CREATE_PUBLISH_HINT,
  DAO_CREATE_REMOVE_COVER,
  DAO_CREATE_REMOVE_CREST,
  DAO_CREATE_TITLE,
  DAO_EDIT_PUBLISH_HINT,
  daoCreateLinksToggle,
  daoCreateNearShortHint,
  daoCreatePurposeToggle,
  daoCreateWhisper,
} from '@/features/protocol/dao-create-voice';
import { APP_DAOS_CREATE_PATH, daosCreateHref } from '@/lib/app-routes';

describe('DAO create Connect voice', () => {
  it('opens Create DAO as a first-class place', () => {
    expect(DAO_CREATE_TITLE).toBe('Create DAO');
    expect(DAO_CREATE_FORM_ID).toBe('dao-create-form');
    expect(APP_DAOS_CREATE_PATH).toBe('/daos/create');
    expect(daosCreateHref()).toBe('/daos/create');
  });
  it('asks Connect, not Connect wallet', () => {
    expect(DAO_CREATE_CONNECT_CTA).toBe('Connect');
    expect(DAO_CREATE_CONNECT_CTA.toLowerCase()).not.toContain('wallet');
  });

  it('hints Connect to create a DAO', () => {
    expect(DAO_CREATE_CONNECT_HINT).toBe('Connect to create a DAO.');
    expect(DAO_CREATE_CONNECT_HINT.toLowerCase()).not.toContain('wallet');
  });

  it('names Default policy, not Advanced', () => {
    expect(DAO_CREATE_DEFAULT_POLICY).toBe('Default policy');
  });

  it('offers Publish OnSocial profile on the same create step', () => {
    expect(DAO_CREATE_PUBLISH).toBe('Publish OnSocial profile');
    expect(DAO_CREATE_PUBLISH.toLowerCase()).not.toContain('call');
    expect(DAO_CREATE_PUBLISH.toLowerCase()).not.toContain('bond');
    expect(DAO_CREATE_PUBLISH_HINT).toBe(
      'Edit Face · purpose can stay longer'
    );
    expect(DAO_CREATE_PUBLISH_HINT.toLowerCase()).toContain('face');
    expect(DAO_CREATE_PUBLISH_HINT.toLowerCase()).toContain('purpose');
  });

  it('hints Edit batch publish as face outcome with two proposals', () => {
    expect(DAO_EDIT_PUBLISH_HINT).toBe('Also write Face · two proposals');
    expect(DAO_EDIT_PUBLISH_HINT.toLowerCase()).not.toContain('wallet');
    expect(DAO_EDIT_PUBLISH_HINT).toMatch(/two proposals/i);
  });

  it('whispers the attach amount without gas or bond', () => {
    expect(daoCreateWhisper('6')).toBe('You start as council · ~6 NEAR');
    expect(daoCreateWhisper('6.1')).toBe('You start as council · ~6.1 NEAR');
    expect(daoCreateWhisper('6').toLowerCase()).not.toContain('gas');
    expect(daoCreateWhisper('6.1').toLowerCase()).not.toContain('bond');
    expect(daoCreateNearShortHint('0.4')).toBe('Need ~0.4 more NEAR');
    expect(daoCreateNearShortHint('4.7817')).toBe('Need ~4.7817 more NEAR');
    expect(daoCreateNearShortHint('0.1').toLowerCase()).not.toContain('bond');
    expect(daoCreateNearShortHint('0.1').toLowerCase()).not.toContain('gas');
    expect(daoCreateNearShortHint('0.1').toLowerCase()).not.toContain('wallet');
    expect(daoCreateNearShortHint('0.1')).not.toMatch(/\.$/);
  });

  it('names Cover and Crest, not Banner or Badge', () => {
    expect(DAO_CREATE_ADD_COVER).toBe('Add cover');
    expect(DAO_CREATE_ADD_CREST).toBe('Add crest');
    expect(DAO_CREATE_CHANGE_COVER).toBe('Change cover');
    expect(DAO_CREATE_CHANGE_CREST).toBe('Change crest');
    expect(DAO_CREATE_REMOVE_COVER).toBe('Remove cover');
    expect(DAO_CREATE_REMOVE_CREST).toBe('Remove crest');
    expect(DAO_CREATE_ADD_COVER.toLowerCase()).not.toContain('banner');
    expect(DAO_CREATE_ADD_CREST.toLowerCase()).not.toContain('badge');
    expect(DAO_CREATE_ADD_CREST.toLowerCase()).not.toContain('logo');
  });

  it('waits purpose behind Add a purpose', () => {
    expect(daoCreatePurposeToggle({ open: false, hasText: false })).toBe(
      'Add a purpose'
    );
    expect(daoCreatePurposeToggle({ open: false, hasText: true })).toBe(
      'Edit purpose'
    );
    expect(daoCreatePurposeToggle({ open: true, hasText: true })).toBe(
      'Hide purpose'
    );
  });

  it('waits links behind Add links', () => {
    expect(daoCreateLinksToggle({ open: false, hasText: false })).toBe(
      'Add links'
    );
    expect(daoCreateLinksToggle({ open: false, hasText: true })).toBe(
      'Edit links'
    );
    expect(daoCreateLinksToggle({ open: true, hasText: true })).toBe(
      'Hide links'
    );
  });
});
