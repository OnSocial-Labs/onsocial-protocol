import { describe, expect, it } from 'vitest';
import { profileEditorLoadErrorBody } from './profile-editor-load-error-copy';

describe('profileEditorLoadErrorBody', () => {
  it('uses connection guidance for generic load failures', () => {
    expect(profileEditorLoadErrorBody('')).toBe(
      'Check your connection and try again.'
    );
    expect(profileEditorLoadErrorBody('Could not load profile.')).toBe(
      'Check your connection and try again.'
    );
  });

  it('keeps specific server messages', () => {
    expect(profileEditorLoadErrorBody('Profile not found.')).toBe(
      'Profile not found.'
    );
  });
});