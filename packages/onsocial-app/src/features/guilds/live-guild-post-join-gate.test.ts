import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'live-guild-post-panel.tsx'), 'utf8');
const panel = readFileSync(join(here, '../home/post-thread-panel.tsx'), 'utf8');
const composer = readFileSync(
  join(here, '../home/use-personal-composer.tsx'),
  'utf8'
);

describe('guild post page join gate', () => {
  it('keeps membership join on the guild page, not in the thread column', () => {
    expect(source).not.toContain('GuildMembershipJoinButton');
    expect(source).not.toContain('guild-thread-join-dock');
    expect(source).not.toContain('needsJoinToReply');
    expect(panel).not.toContain('GuildMembershipJoinButton');
    expect(panel).toContain('gateWrite');
    expect(source).toContain('txToastInfo.guildJoinToReply');
    expect(source).toContain('txToastInfo.guildCannotReplyInRoom');
    expect(panel).toContain('dockBlockedMessage');
  });

  it('locks join and room in the dock — no toast or auto-navigate', () => {
    const denial = source.match(
      /denial: \(post\) => \{[\s\S]*?\n        \},/
    )?.[0];
    expect(denial).toBeTruthy();
    expect(denial).toContain('txToastInfo.guildJoinToReply');
    expect(denial).toContain('txToastInfo.guildCannotReplyInRoom');
    expect(denial).not.toContain('guildPath');
    const deny = panel.match(
      /const gateWrite = useCallback\([\s\S]*?\n  \}, \[\]\);/
    )?.[0];
    expect(deny).toBeTruthy();
    expect(deny).toContain('setDockBlockedMessage');
    expect(deny).toContain('setDockTarget(target)');
    expect(deny).not.toContain('setTxResult');
    expect(deny).not.toContain('router.push');

    expect(composer).toContain("mode === 'reply'");
    expect(composer).toContain('guildReplyDenial');
    expect(composer).not.toMatch(
      /probe\.kind === 'join'[\s\S]*?router\.push\(guildPath/
    );
  });
});
