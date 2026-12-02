import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const here = join(__dirname);

describe('hub add roster self', () => {
  it('lets council propose themselves as creator or moderator', () => {
    const add = readFileSync(join(here, 'hub-add-roster-sheet.tsx'), 'utf8');
    const invite = readFileSync(
      join(here, '../../components/profile/profile-invite-hug-sheet.tsx'),
      'utf8'
    );
    expect(add).toContain('allowSelf');
    expect(add).toContain('Propose myself');
    expect(add).toContain('adds you as an approved creator');
    expect(invite).toContain('allowSelf = false');
    expect(invite).toContain('selfBlocked');
    expect(invite).toContain('Hub roster manage may add the viewer');
  });

  it('keeps guild invite on the default self block', () => {
    const guild = readFileSync(
      join(here, '../guilds/guild-add-member-sheet.tsx'),
      'utf8'
    );
    expect(guild).toContain('ProfileInviteHugSheet');
    expect(guild).not.toContain('allowSelf');
  });
});
