import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { OnSocial, PostRow } from '@onsocial/sdk';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { txToastInfo } from '@/lib/transaction-toast-copy';
import {
  assertCanReplyToGuildPost,
  guildReplyDenial,
  peekGuildPostWriteAccess,
  probeGuildPostWriteAccess,
} from '@/features/home/assert-can-reply-to-guild-post';

const resolveGuildViewerAccess = vi.hoisted(() => vi.fn());
const resolveViewerAllowlistSpaceIds = vi.hoisted(() => vi.fn());
const canViewerPostInChannel = vi.hoisted(() => vi.fn());
const parseGuildStructure = vi.hoisted(() => vi.fn(() => ({ spaces: [] })));

vi.mock('@/features/guilds/guild-viewer-access', () => ({
  resolveGuildViewerAccess,
}));
vi.mock('@/features/guilds/guild-space-write', () => ({
  resolveViewerAllowlistSpaceIds,
}));
vi.mock('@/features/guilds/guild-structure', () => ({
  canViewerPostInChannel,
  parseGuildStructure,
}));

function row(extra: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'bob.near',
    postId: 'root',
    blockHeight: 1,
    blockTimestamp: 1,
    value: '',
    groupId: 'guild.near',
    channel: 'general',
    ...extra,
  } as PostRow;
}

function clientWithConfig(raw: unknown): OnSocial {
  return {
    groups: {
      getConfig: vi.fn().mockResolvedValue(raw),
    },
  } as unknown as OnSocial;
}

describe('probeGuildPostWriteAccess', () => {
  beforeEach(() => {
    clearViewerAppCaches();
    resolveGuildViewerAccess.mockReset();
    resolveViewerAllowlistSpaceIds.mockReset();
    canViewerPostInChannel.mockReset();
    parseGuildStructure.mockClear();
  });

  it('passes personal posts without loading a guild', async () => {
    const client = clientWithConfig(null);
    await expect(
      probeGuildPostWriteAccess(
        client,
        'alice.near',
        row({ groupId: undefined })
      )
    ).resolves.toEqual({ ok: true });
    expect(client.groups.getConfig).not.toHaveBeenCalled();
  });

  it('asks the viewer to join when they are not a member', async () => {
    resolveGuildViewerAccess.mockResolvedValue({
      viewer: {
        isMember: false,
        isOwner: false,
        isAdmin: false,
        canModerate: false,
      },
    });
    const probe = await probeGuildPostWriteAccess(
      clientWithConfig({ name: 'Guild' }),
      'alice.near',
      row()
    );
    expect(probe).toEqual({
      ok: false,
      message: txToastInfo.guildJoinToEngage,
      kind: 'join',
    });
  });

  it('blocks when the room does not allow the viewer to post', async () => {
    resolveGuildViewerAccess.mockResolvedValue({
      viewer: {
        isMember: true,
        isOwner: false,
        isAdmin: false,
        canModerate: false,
      },
    });
    resolveViewerAllowlistSpaceIds.mockResolvedValue(new Set());
    canViewerPostInChannel.mockReturnValue(false);
    const probe = await probeGuildPostWriteAccess(
      clientWithConfig({ name: 'Guild' }),
      'alice.near',
      row()
    );
    expect(probe).toEqual({
      ok: false,
      message: txToastInfo.guildCannotReplyInRoom,
      kind: 'room',
    });
  });

  it('passes when membership and room policy allow write', async () => {
    resolveGuildViewerAccess.mockResolvedValue({
      viewer: {
        isMember: true,
        isOwner: false,
        isAdmin: false,
        canModerate: false,
      },
    });
    resolveViewerAllowlistSpaceIds.mockResolvedValue(new Set(['general']));
    canViewerPostInChannel.mockReturnValue(true);
    await expect(
      probeGuildPostWriteAccess(
        clientWithConfig({ name: 'Guild' }),
        'alice.near',
        row()
      )
    ).resolves.toEqual({ ok: true });
  });

  it('reuses a known guild answer', async () => {
    expect(peekGuildPostWriteAccess('alice.near', row())).toBeNull();
    resolveGuildViewerAccess.mockResolvedValue({
      viewer: {
        isMember: false,
        isOwner: false,
        isAdmin: false,
        canModerate: false,
      },
    });
    const client = clientWithConfig({ name: 'Guild' });
    await probeGuildPostWriteAccess(client, 'alice.near', row());
    await probeGuildPostWriteAccess(client, 'alice.near', row());
    expect(resolveGuildViewerAccess).toHaveBeenCalledTimes(1);
    const known = peekGuildPostWriteAccess('alice.near', row());
    expect(known?.ok).toBe(false);
    if (known && !known.ok) {
      expect(guildReplyDenial(known)).toBe(txToastInfo.guildJoinToReply);
    }
  });
});

describe('assertCanReplyToGuildPost', () => {
  beforeEach(() => {
    clearViewerAppCaches();
    resolveGuildViewerAccess.mockReset();
    resolveViewerAllowlistSpaceIds.mockReset();
    canViewerPostInChannel.mockReset();
  });

  it('throws the probe message so submit stays a backstop', async () => {
    resolveGuildViewerAccess.mockResolvedValue({
      viewer: {
        isMember: false,
        isOwner: false,
        isAdmin: false,
        canModerate: false,
      },
    });
    await expect(
      assertCanReplyToGuildPost(
        clientWithConfig({ name: 'Guild' }),
        'alice.near',
        row()
      )
    ).rejects.toThrow(txToastInfo.guildJoinToEngage);
  });
});
