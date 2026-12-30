import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  feedOriginatedReplyThreadHref,
  openFeedOriginatedReplyThread,
} from '@/features/home/feed-reply-open';

function row(
  accountId: string,
  postId: string,
  extra: Partial<PostRow> = {}
): PostRow {
  return {
    accountId,
    postId,
    blockHeight: 1,
    blockTimestamp: 1,
    value: '',
    ...extra,
  } as PostRow;
}

describe('feedOriginatedReplyThreadHref', () => {
  it('opens the parent thread with the new reply focused', () => {
    const parent = row('bob.near', 'root');
    const reply = row('alice.near', 'r1', {
      parentPath: 'bob.near/post/root',
      parentAuthor: 'bob.near',
    });
    expect(feedOriginatedReplyThreadHref(parent, reply)).toBe(
      '/@bob.near/posts/root?reply=r1'
    );
  });

  it('keeps guild parents on the guild post path', () => {
    const parent = row('bob.near', 'root', { groupId: 'guild.near' });
    const reply = row('alice.near', 'r1', { groupId: 'guild.near' });
    expect(feedOriginatedReplyThreadHref(parent, reply)).toContain('reply=r1');
    expect(feedOriginatedReplyThreadHref(parent, reply)).toContain(
      'guild.near'
    );
  });
});

describe('openFeedOriginatedReplyThread', () => {
  it('seeds the parent and reply into openPostThread', () => {
    const openPostThread = vi.fn(() => true);
    const parent = row('bob.near', 'root');
    const reply = row('alice.near', 'r1');
    expect(openFeedOriginatedReplyThread(openPostThread, parent, reply)).toBe(
      true
    );
    expect(openPostThread).toHaveBeenCalledWith({
      href: '/@bob.near/posts/root?reply=r1',
      root: parent,
      seedReplies: [reply],
    });
  });

  it('stays put when a place sheet already covers the feed', () => {
    const openPostThread = vi.fn(() => true);
    const parent = row('bob.near', 'root');
    const reply = row('alice.near', 'r1');
    expect(
      openFeedOriginatedReplyThread(openPostThread, parent, reply, null, 1)
    ).toBe(false);
    expect(openPostThread).not.toHaveBeenCalled();
  });
});

describe('feed reply open wiring', () => {
  it('home and profile open from composer only — not the global reply event', () => {
    const home = readFileSync(join(__dirname, 'home-feed.tsx'), 'utf8');
    const profile = readFileSync(
      join(__dirname, 'profile-feed-client.tsx'),
      'utf8'
    );
    expect(home).toContain('openFeedOriginatedReplyThread');
    expect(home).toContain('placeDepth');
    expect(home).not.toContain('subscribePersonalReplyConfirmed');
    expect(profile).toContain('openFeedOriginatedReplyThread');
    expect(profile).toContain('placeDepth');
    expect(profile).not.toContain('subscribePersonalReplyConfirmed');
    const guild = readFileSync(
      join(__dirname, '../guilds/live-guild-panel.tsx'),
      'utf8'
    );
    expect(guild).toContain('openFeedOriginatedReplyThread');
    expect(guild).toContain('onConfirmed: landGuildReply');
    expect(guild).toContain('dispatchPersonalReplyConfirmed');
    expect(guild).toContain('clearReply();');
  });

  it('the shared thread keeps feed seeds in localReplies', () => {
    const data = readFileSync(join(__dirname, 'use-thread-data.ts'), 'utf8');
    expect(data).toContain('feedOriginSeedLocalReplies');
    expect(data).toContain('withConfirmedLocalsInThreadPage');
  });

  it('open thread panels insert when placeDepth stays put', () => {
    const panel = readFileSync(
      join(__dirname, 'post-thread-panel.tsx'),
      'utf8'
    );
    const data = readFileSync(join(__dirname, 'use-thread-data.ts'), 'utf8');
    expect(panel).toContain('subscribePersonalReplyConfirmed');
    expect(data).toContain('replyBelongsToThread');
  });

  it('feed composer gates guild write in the dock field seat', () => {
    const composer = readFileSync(
      join(__dirname, 'use-personal-composer.tsx'),
      'utf8'
    );
    const dock = readFileSync(
      join(__dirname, '../../hooks/use-feed-reply-write-dock.tsx'),
      'utf8'
    );
    const writeDock = readFileSync(
      join(__dirname, '../../components/os/os-write-dock.tsx'),
      'utf8'
    );
    const pill = readFileSync(
      join(__dirname, '../../components/wallet/os-dock-pill.tsx'),
      'utf8'
    );
    const portfolioDock = readFileSync(
      join(__dirname, '../../components/portfolio/portfolio-summon-dock.tsx'),
      'utf8'
    );
    expect(composer).toContain('probeGuildPostWriteAccess');
    expect(composer).toContain('accessPending: true');
    expect(composer).toContain('setReplyAccessPending(true)');
    expect(composer).toContain('retarget');
    expect(composer).toContain('blockedMessage');
    expect(composer).toContain('guildReplyDenial');
    expect(composer).toContain('joinGroupId');
    expect(composer).toContain('onReplySending');
    expect(composer).toContain('peekGuildPostWriteAccess');
    expect(composer).toContain('returnComposerDraft');
    expect(composer).not.toMatch(
      /probe\.kind === 'join'[\s\S]*?router\.push\(guildPath/
    );
    expect(composer).toContain(
      'Dock open already passed the guild write probe'
    );
    expect(dock).toContain('accessPending');
    expect(dock).toContain('keepChipWhilePending');
    expect(dock).toContain('blockedMessage');
    expect(dock).toContain('GuildReplyJoinSeat');
    expect(dock).toContain('useReplyDockHistory');
    expect(dock).toContain('onSending');
    expect(dock).toContain('scheduleOpenedPostAboveWriteDock');
    expect(dock).not.toContain('clearWriteDockDraft');
    expect(writeDock).toContain('accessPending');
    expect(writeDock).toContain('useWriteDockEmptyReplyScrollDismiss');
    const scrollDismiss = readFileSync(
      join(
        __dirname,
        '../../hooks/use-write-dock-empty-reply-scroll-dismiss.ts'
      ),
      'utf8'
    );
    expect(scrollDismiss).toContain('usePageContentDrawerOptional');
    expect(writeDock).toContain('os-write-dock-access-pending');
    expect(writeDock).toContain('PulsingDots');
    expect(pill).not.toContain('writeAccessPending');
    expect(pill).not.toContain('os-dock-pill-swap-out');
    expect(pill).toContain('setLanding(true)');
    expect(portfolioDock).toContain('accessPending={write.accessPending}');
    expect(portfolioDock).toContain('onClearReply={write.onClearReply}');
    expect(portfolioDock).not.toContain('writeAccessPending');
  });

  it('keeps the write dock registered across reply target swaps', () => {
    const register = readFileSync(
      join(__dirname, '../../contexts/compose-launcher-context.tsx'),
      'utf8'
    );
    const summon = readFileSync(
      join(__dirname, '../../components/os/summon-launcher.tsx'),
      'utf8'
    );
    expect(register).toContain('Upsert in place on chip/draft/target swaps');
    expect(register).toContain('return () => popCompose(id)');
    expect(register).not.toMatch(
      /upsertCompose\(\{[\s\S]*?return \(\) => popCompose\(id\);[\s\S]*?\}, \[id, key/
    );
    expect(summon).toContain('key="write"');
    expect(summon).toContain('replyWriteFieldUp');
    expect(summon).toContain('open || writing');
    expect(summon).toContain('autoHide && !writing');
    expect(summon).not.toContain('open || writePinned');
  });
});
