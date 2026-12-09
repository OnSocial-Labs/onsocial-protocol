import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'live-guild-post-panel.tsx'), 'utf8');
const composer = readFileSync(
  join(here, '../home/use-personal-composer.tsx'),
  'utf8'
);

describe('guild post page join gate', () => {
  it('keeps membership join on the guild page, not in the thread column', () => {
    expect(source).not.toContain('GuildMembershipJoinButton');
    expect(source).not.toContain('guild-thread-join-dock');
    expect(source).not.toContain('needsJoinToReply');
    expect(source).toContain('gateGuildWrite');
    expect(source).toContain('txToastInfo.guildJoinToReply');
    expect(source).toContain('txToastInfo.guildCannotReplyInRoom');
    expect(source).toContain('dockBlockedMessage');
  });

  it('locks join and room in the dock — no toast or auto-navigate', () => {
    const deny = source.match(
      /const denyGuildWrite = useCallback\([\s\S]*?\n  \);/
    )?.[0];
    expect(deny).toBeTruthy();
    expect(deny).toContain('txToastInfo.guildJoinToReply');
    expect(deny).toContain('txToastInfo.guildCannotReplyInRoom');
    expect(deny).toContain('setDockBlockedMessage');
    expect(deny).toContain('setDockTarget(post)');
    expect(deny).not.toContain('setTxResult');
    expect(deny).not.toContain('router.push');
    expect(deny).not.toContain('guildPath');

    expect(composer).toContain("mode === 'reply'");
    expect(composer).toContain('txToastInfo.guildJoinToReply');
    expect(composer).toContain('probe.kind === \'join\'');
    expect(composer).not.toMatch(
      /probe\.kind === 'join'[\s\S]*?router\.push\(guildPath/
    );
  });
});
