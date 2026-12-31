import { describe, expect, it } from 'vitest';
import {
  profileAvatarClassName,
  profileAvatarShapeClassName,
  profileAvatarSizeClassName,
} from './profile-avatar.js';

describe('profileAvatarSizeClassName', () => {
  it('maps size tokens to css modifiers', () => {
    expect(profileAvatarSizeClassName('sm')).toBe('profile-avatar--sm');
    expect(profileAvatarSizeClassName('md')).toBe('profile-avatar--md');
    expect(profileAvatarSizeClassName('lg')).toBe('profile-avatar--lg');
    expect(profileAvatarSizeClassName('face')).toBe('profile-avatar--face');
  });
});

describe('profileAvatarShapeClassName', () => {
  it('keeps circle as the default look', () => {
    expect(profileAvatarShapeClassName('circle')).toBeUndefined();
    expect(profileAvatarShapeClassName('squircle')).toBe(
      'profile-avatar--squircle'
    );
    expect(profileAvatarShapeClassName('square')).toBe(
      'profile-avatar--square'
    );
  });
});

describe('profileAvatarClassName', () => {
  it('is stable', () => {
    expect(profileAvatarClassName).toBe('profile-avatar');
  });
});

describe('profile-avatar.css', () => {
  it('keeps chip chrome in a layer so host frames can own the seat', async () => {
    const { readFileSync } = await import('node:fs');
    const { dirname, join } = await import('node:path');
    const { fileURLToPath } = await import('node:url');
    const css = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../profile-avatar.css'),
      'utf8'
    );
    expect(css).toContain('@layer components');
    expect(css).toContain('.profile-avatar--seat-host');
  });
});
