import { describe, expect, it, vi } from 'vitest';
import { parseArticleSnapshot } from '@/lib/article-post-payload';
import {
  parsePostCollectionEmbed,
  parsePostPollEmbed,
} from '@/lib/post-display';
import {
  submitPersonalPost,
  submitPersonalRepost,
  submitPersonalPostDelete,
  submitPersonalUnrepost,
  viewerRepostWritePath,
} from '@/features/home/submit-personal-post';
import type { OnSocial, PostRow } from '@onsocial/sdk';

vi.mock('@/features/home/assert-can-reply-to-guild-post', () => ({
  assertCanReplyToGuildPost: vi.fn().mockResolvedValue(undefined),
}));

const verifyPersonalPostScarceClear = vi.hoisted(() =>
  vi.fn().mockResolvedValue(true)
);

vi.mock('@/features/home/personal-post-delete-verify', () => ({
  verifyPersonalPostScarceClear: (...args: unknown[]) =>
    verifyPersonalPostScarceClear(...args),
  postValueHasScarceMarker: () => false,
}));

function mockClient(overrides: {
  create?: ReturnType<typeof vi.fn>;
  reply?: ReturnType<typeof vi.fn>;
  quote?: ReturnType<typeof vi.fn>;
  repost?: ReturnType<typeof vi.fn>;
  replyToPost?: ReturnType<typeof vi.fn>;
  quotePost?: ReturnType<typeof vi.fn>;
  repostPost?: ReturnType<typeof vi.fn>;
  socialSet?: ReturnType<typeof vi.fn>;
}): OnSocial {
  return {
    social: {
      set: overrides.socialSet ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
      getOne: vi.fn().mockResolvedValue({
        deleted: false,
        value: '{"v":1}',
      }),
    },
    posts: {
      create: overrides.create ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
      reply: overrides.reply ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
      quote: overrides.quote ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
      repost: overrides.repost ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
    },
    groups: {
      quotePost:
        overrides.quotePost ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
      replyToPost:
        overrides.replyToPost ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
      repostPost:
        overrides.repostPost ?? vi.fn().mockResolvedValue({ txHash: 'tx1' }),
    },
  } as unknown as OnSocial;
}

describe('submitPersonalPost', () => {
  it('creates a Drop reference post with collection embed + paint', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'drop-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'listen up',
        drop: {
          collectionId: 'drop-1',
          tokenId: 'drop-1:2',
          title: 'Night',
          mediaUrl: 'https://ipfs.io/ipfs/bafy',
          mediumKind: 'audio',
        },
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.embeds?.[0]).toMatchObject({
      kind: 'collection',
      chain: 'near',
      collectionId: 'drop-1',
      tokenId: 'drop-1:2',
    });
    expect(postData.x?.onsocial?.drop).toMatchObject({
      collectionId: 'drop-1',
      title: 'Night',
      mediumKind: 'audio',
    });
    expect(result.optimisticPost?.kind).toBe('audio');
    const collection = parsePostCollectionEmbed(result.optimisticPost!.value);
    expect(collection?.collectionId).toBe('drop-1');
    expect(collection?.tokenId).toBe('drop-1:2');
  });

  it('creates a poll post with embed + optimistic kind', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'poll-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'Favorite color?',
        poll: { options: ['Red', 'Blue'], durationMs: 86_400_000 },
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.embeds?.[0]).toMatchObject({
      kind: 'poll',
      question: 'Favorite color?',
      options: ['Red', 'Blue'],
    });
    expect(postData.embeds?.[0].closesAt).toEqual(expect.any(Number));

    expect(result.confirmed).toBe(true);
    expect(result.optimisticPost?.kind).toBe('poll');
    expect(result.optimisticPost?.isGroupContent).toBe(false);
    const poll = parsePostPollEmbed(result.optimisticPost!.value);
    expect(poll?.question).toBe('Favorite color?');
    expect(poll?.options).toEqual(['Red', 'Blue']);
  });

  it('creates a titled article with longform kind and metadata', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'article-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'The river at night.',
        article: { title: 'Night drive', align: 'justify' },
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.kind).toBe('longform');
    expect(postData.contentType).toBe('md');
    expect(postData.x?.onsocial?.article).toEqual({
      title: 'Night drive',
      align: 'justify',
      cover: {
        mood: 'thought-night',
        format: 'thought',
        markShape: 'rule',
        markColor: 'auto',
      },
    });
    expect(result.optimisticPost?.kind).toBe('longform');
    expect(parseArticleSnapshot(result.optimisticPost!.value)).toEqual({
      title: 'Night drive',
      align: 'justify',
      cover: {
        mood: 'thought-night',
        format: 'thought',
        markShape: 'rule',
        markColor: 'auto',
      },
    });
  });

  it('pins the picked article cover mood', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'article-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'The river at night.',
        article: { title: 'Night drive', cover: { mood: 'journal-sky' } },
      },
      trackTransaction,
    });

    const [postData] = create.mock.calls[0]!;
    expect(postData.x?.onsocial?.article).toEqual({
      title: 'Night drive',
      cover: {
        mood: 'journal-sky',
        format: 'journal',
        markShape: 'rule',
        markColor: 'auto',
      },
    });
  });

  it('replies on the personal path without guild checks', async () => {
    const reply = vi.fn().mockResolvedValue({ txHash: 'reply-tx' });
    const client = mockClient({ reply });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '42',
      value: '{"v":1,"text":"hi"}',
      blockHeight: 1,
      blockTimestamp: 1,
      isGroupContent: false,
    };

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'reply',
      target,
      payload: { text: 'nice' },
      trackTransaction,
    });

    expect(reply).toHaveBeenCalledWith(
      { author: 'bob.testnet', postId: '42' },
      expect.objectContaining({ text: 'nice' }),
      expect.any(String),
      { wait: true }
    );
    expect(result.optimisticPost?.parentAuthor).toBe('bob.testnet');
    expect(result.optimisticPost?.parentPath).toBe('bob.testnet/post/42');
  });

  it('returns no optimistic row when chain confirm fails', async () => {
    const client = mockClient({});
    const trackTransaction = vi.fn().mockResolvedValue(false);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: { text: 'gm' },
      trackTransaction,
    });

    expect(result).toEqual({
      confirmed: false,
      optimisticPost: null,
      txHashes: ['tx1'],
    });
  });

  it('creates a media-only post with files + optimistic kind', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'media-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const imageFile = new File([new Uint8Array([1, 2, 3])], 'photo.png', {
      type: 'image/png',
    });

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: { text: '', files: [imageFile] },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.text).toBe('');
    expect(postData.files).toEqual([imageFile]);

    expect(result.confirmed).toBe(true);
    expect(result.optimisticPost?.kind).toBe('image');
    const body = JSON.parse(result.optimisticPost!.value) as {
      media?: Array<{ previewUrl?: string; mime?: string }>;
    };
    expect(body.media?.[0]?.mime).toBe('image/png');
    expect(body.media?.[0]?.previewUrl).toEqual(expect.any(String));
  });

  it('overrides inherited parent kind when replying with media', async () => {
    const reply = vi.fn().mockResolvedValue({ txHash: 'media-reply-tx' });
    const client = mockClient({ reply });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const videoFile = new File([new Uint8Array([1, 2, 3, 4])], 'clip.mp4', {
      type: 'video/mp4',
    });
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '42',
      value: '{"v":1,"text":"hi"}',
      blockHeight: 1,
      blockTimestamp: 1,
      isGroupContent: false,
      kind: 'text',
    };

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'reply',
      target,
      payload: { text: 'clip', files: [videoFile] },
      trackTransaction,
    });

    expect(reply).toHaveBeenCalledWith(
      { author: 'bob.testnet', postId: '42' },
      expect.objectContaining({
        text: 'clip',
        files: [videoFile],
        kind: 'video',
      }),
      expect.any(String),
      { wait: true }
    );
    expect(result.optimisticPost?.kind).toBe('video');
  });

  it('extracts hashtags from body text into create payload', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'tag-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: '#NEAR is the chain.',
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.hashtags).toEqual(['near']);
    expect(result.optimisticPost?.value).toContain('"hashtags":["near"]');
  });

  it('extracts $tickers from body text into create payload', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'ticker-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'Collecting $SOCIAL today.',
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.tickers).toEqual(['social']);
    expect(result.optimisticPost?.value).toContain('"tickers":["social"]');
  });

  it('extracts @mentions from body text into create payload', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'mention-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'hey @Bob.Testnet check this',
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.mentions).toEqual(['bob.testnet']);
    expect(result.optimisticPost?.value).toContain(
      '"mentions":["bob.testnet"]'
    );
  });

  it('persists contentWarning + nsfw on create and optimistic post', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'nsfw-tx' });
    const client = mockClient({ create });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'behind the curtain',
        contentWarning: 'Spoilers',
        nsfw: true,
      },
      trackTransaction,
    });

    expect(create).toHaveBeenCalledOnce();
    const [postData] = create.mock.calls[0]!;
    expect(postData.contentWarning).toBe('Spoilers');
    expect(postData.nsfw).toBe(true);
    expect(result.optimisticPost?.value).toContain(
      '"contentWarning":"Spoilers"'
    );
    expect(result.optimisticPost?.value).toContain('"nsfw":true');
  });

  it('persists labels on personal reply and quote', async () => {
    const reply = vi.fn().mockResolvedValue({ txHash: 'reply-label-tx' });
    const quote = vi.fn().mockResolvedValue({ txHash: 'quote-label-tx' });
    const client = mockClient({ reply, quote });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '42',
      value: '{"v":1,"text":"hi"}',
      blockHeight: 1,
      blockTimestamp: 1,
      isGroupContent: false,
    };

    const replyResult = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'reply',
      target,
      payload: {
        text: 'reply with warning',
        contentWarning: 'Spoilers',
      },
      trackTransaction,
    });
    expect(reply).toHaveBeenCalledOnce();
    expect(reply.mock.calls[0]![1]).toMatchObject({
      text: 'reply with warning',
      contentWarning: 'Spoilers',
    });
    expect(replyResult.optimisticPost?.value).toContain(
      '"contentWarning":"Spoilers"'
    );

    const quoteResult = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'quote',
      target,
      payload: {
        text: 'quote nsfw',
        nsfw: true,
      },
      trackTransaction,
    });
    expect(quote).toHaveBeenCalledOnce();
    expect(quote.mock.calls[0]![1]).toMatchObject({
      text: 'quote nsfw',
      nsfw: true,
    });
    expect(quoteResult.optimisticPost?.value).toContain('"nsfw":true');
  });

  it('persists labels on guild reply path', async () => {
    const replyToPost = vi.fn().mockResolvedValue({ txHash: 'guild-reply-tx' });
    const client = mockClient({ replyToPost });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '7',
      value: '{"v":1,"text":"guild"}',
      blockHeight: 1,
      blockTimestamp: 1,
      groupId: 'builders',
      isGroupContent: true,
    };

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'reply',
      target,
      payload: {
        text: 'guild reply',
        contentWarning: 'Spoilers',
        nsfw: true,
      },
      trackTransaction,
    });

    expect(replyToPost).toHaveBeenCalledOnce();
    const [, , postData] = replyToPost.mock.calls[0]!;
    expect(postData).toMatchObject({
      text: 'guild reply',
      contentWarning: 'Spoilers',
      nsfw: true,
      groupId: 'builders',
    });
    expect(result.optimisticPost?.value).toContain(
      '"contentWarning":"Spoilers"'
    );
    expect(result.optimisticPost?.value).toContain('"nsfw":true');
  });
});

describe('submitPersonalRepost', () => {
  it('writes personal empty-text repost with target feed meta', async () => {
    const repost = vi.fn().mockResolvedValue({ txHash: 'repost-tx' });
    const client = mockClient({ repost });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '9',
      value: '{"v":1,"text":"hi"}',
      blockHeight: 1,
      blockTimestamp: 1,
      channel: 'general',
      kind: 'text',
    };

    const result = await submitPersonalRepost({
      client,
      accountId: 'alice.testnet',
      target,
      trackTransaction,
    });

    expect(repost).toHaveBeenCalledOnce();
    const [ref, postData] = repost.mock.calls[0]!;
    expect(ref).toEqual({ author: 'bob.testnet', postId: '9' });
    expect(postData).toMatchObject({
      text: '',
      channel: 'general',
      kind: 'text',
    });
    expect(result.optimisticPost?.refType).toBe('repost');
    expect(result.optimisticPost?.groupId).toBeUndefined();
  });

  it('writes guild repost with access, groupId, and inherited feed meta', async () => {
    const repostPost = vi.fn().mockResolvedValue({ txHash: 'guild-repost-tx' });
    const client = mockClient({ repostPost });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '11',
      value: '{"v":1,"text":"guild"}',
      blockHeight: 1,
      blockTimestamp: 1,
      groupId: 'builders',
      isGroupContent: true,
      channel: 'announcements',
      kind: 'text',
      audiences: 'members',
    };

    const result = await submitPersonalRepost({
      client,
      accountId: 'alice.testnet',
      target,
      trackTransaction,
    });

    expect(repostPost).toHaveBeenCalledOnce();
    const [groupId, ref, postData] = repostPost.mock.calls[0]!;
    expect(groupId).toBe('builders');
    expect(ref).toEqual({
      author: 'bob.testnet',
      groupId: 'builders',
      postId: '11',
    });
    expect(postData).toMatchObject({
      text: '',
      access: 'group',
      groupId: 'builders',
      channel: 'announcements',
      kind: 'text',
      audiences: 'members',
    });
    expect(result.optimisticPost?.refType).toBe('repost');
    expect(result.optimisticPost?.groupId).toBe('builders');
    expect(result.optimisticPost?.isGroupContent).toBe(true);
  });

  it('publishes a text thread as one social.set', async () => {
    const socialSet = vi.fn().mockResolvedValue({ txHash: 'thread-tx' });
    const create = vi.fn();
    const reply = vi.fn();
    const client = mockClient({ socialSet, create, reply });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'one',
        thread: [{ text: 'two' }],
      },
      trackTransaction,
    });

    expect(create).not.toHaveBeenCalled();
    expect(reply).not.toHaveBeenCalled();
    expect(socialSet).toHaveBeenCalledOnce();
    const [entries] = socialSet.mock.calls[0]!;
    const paths = Object.keys(entries as Record<string, unknown>);
    expect(paths).toHaveLength(2);
    expect(JSON.stringify(entries)).toContain('one');
    expect(JSON.stringify(entries)).toContain('two');
    expect(result.confirmed).toBe(true);
    expect(result.postedCount).toBe(2);
    expect(result.totalCount).toBe(2);
    expect(result.optimisticPost?.value).toContain('one');
    expect(result.optimisticPosts).toHaveLength(2);
    expect(result.optimisticPosts?.[1]?.parentPath).toBe(
      `${result.optimisticPost?.accountId}/post/${result.optimisticPost?.postId}`
    );
    expect(trackTransaction).toHaveBeenCalledOnce();
    const finalToast = trackTransaction.mock.calls.at(-1)?.[0];
    expect(finalToast?.successMessage).toBe('Thread posted.');
    expect(finalToast?.actionLabel).toBeUndefined();
    expect(finalToast?.actionHref).toBeUndefined();
    expect(finalToast?.silent).toBeUndefined();
    expect(finalToast?.txHashes).toEqual(['thread-tx']);
    expect(finalToast?.describeFailure('Smart contract panicked', false)).toBe(
      'Could not post.'
    );
    expect(result.txHashes).toEqual(['thread-tx']);
  });

  it('falls back to create then reply when a beat has files', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'root-tx' });
    const reply = vi.fn().mockResolvedValue({ txHash: 'reply-tx' });
    const socialSet = vi.fn();
    const client = mockClient({ create, reply, socialSet });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'one',
        thread: [
          {
            text: 'two',
            files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
          },
        ],
      },
      trackTransaction,
    });

    expect(socialSet).not.toHaveBeenCalled();
    expect(create).toHaveBeenCalledOnce();
    expect(reply).toHaveBeenCalledOnce();
    expect(result.confirmed).toBe(true);
    expect(result.postedCount).toBe(2);
    const silentCalls = trackTransaction.mock.calls.filter(
      (call) => call[0]?.silent
    );
    expect(silentCalls.length).toBeGreaterThanOrEqual(2);
    const finalToast = trackTransaction.mock.calls.at(-1)?.[0];
    expect(finalToast?.successMessage).toBe('Thread posted.');
    expect(finalToast?.toastKind).toBe('success');
    expect(finalToast?.txHashes).toEqual([]);
    expect(finalToast?.explorerHash).toBe('reply-tx');
  });

  it('keeps the reason when the first sequential beat fails', async () => {
    const create = vi
      .fn()
      .mockRejectedValue(new Error('Required: 10, available: 2'));
    const client = mockClient({ create, reply: vi.fn() });
    const trackTransaction = vi.fn().mockResolvedValue(false);

    await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'one',
        thread: [
          {
            text: 'two',
            files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
          },
        ],
      },
      trackTransaction,
    });

    expect(trackTransaction.mock.calls.at(-1)?.[0]?.failureMessage).toBe(
      'Not enough storage. Add storage to post.'
    );
  });

  it('says posted N of M when a later sequential beat fails', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'root-tx' });
    const reply = vi.fn().mockRejectedValue(new Error('nope'));
    const client = mockClient({ create, reply });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'one',
        thread: [
          {
            text: 'two',
            files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
          },
        ],
      },
      trackTransaction,
    });

    expect(result.confirmed).toBe(false);
    expect(result.postedCount).toBe(1);
    expect(result.totalCount).toBe(2);
    expect(result.optimisticPosts).toHaveLength(1);
    const lastToast = trackTransaction.mock.calls.at(-1)?.[0];
    expect(lastToast?.toastKind).toBe('error');
    expect(lastToast?.failureMessage).toBe('Posted 1 of 2.');
    expect(lastToast?.explorerHash).toBe('root-tx');
    expect(result.txHashes).toEqual(['root-tx']);
  });

  it('keeps poll embeds on a sequential file extra', async () => {
    const create = vi.fn().mockResolvedValue({ txHash: 'root-tx' });
    const reply = vi.fn().mockResolvedValue({ txHash: 'reply-tx' });
    const client = mockClient({ create, reply });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'one',
        thread: [
          {
            text: 'vote',
            poll: { options: ['yes', 'no'] },
            files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
          },
        ],
      },
      trackTransaction,
    });

    expect(reply).toHaveBeenCalledOnce();
    expect(reply.mock.calls[0]![1]).toMatchObject({
      text: 'vote',
      embeds: [
        expect.objectContaining({
          kind: 'poll',
          question: 'vote',
          options: ['yes', 'no'],
        }),
      ],
    });
  });

  it('batches the text run then replies the file beat', async () => {
    const socialSet = vi.fn().mockResolvedValue({ txHash: 'batch-tx' });
    const create = vi.fn();
    const reply = vi.fn().mockResolvedValue({ txHash: 'file-tx' });
    const client = mockClient({ socialSet, create, reply });
    const trackTransaction = vi.fn().mockResolvedValue(true);

    const result = await submitPersonalPost({
      client,
      accountId: 'alice.testnet',
      mode: 'post',
      target: null,
      payload: {
        text: 'one',
        thread: [
          { text: 'two' },
          {
            text: 'pic',
            files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })],
          },
        ],
      },
      trackTransaction,
    });

    expect(create).not.toHaveBeenCalled();
    expect(socialSet).toHaveBeenCalledOnce();
    expect(JSON.stringify(socialSet.mock.calls[0]![0])).toContain('one');
    expect(JSON.stringify(socialSet.mock.calls[0]![0])).toContain('two');
    expect(reply).toHaveBeenCalledOnce();
    expect(result.confirmed).toBe(true);
    expect(result.postedCount).toBe(3);
    expect(result.optimisticPosts).toHaveLength(3);
    const finalToast = trackTransaction.mock.calls.at(-1)?.[0];
    expect(finalToast?.successMessage).toBe('Thread posted.');
    expect(finalToast?.silent).toBeUndefined();
  });
});

describe('viewerRepostWritePath', () => {
  it('uses the personal post key', () => {
    expect(viewerRepostWritePath({ postId: '9' })).toBe('post/9');
  });

  it('uses the guild content key', () => {
    expect(viewerRepostWritePath({ postId: '9', groupId: 'builders' })).toBe(
      'groups/builders/content/post/9'
    );
  });
});

describe('submitPersonalUnrepost', () => {
  it('deletes the viewer share post', async () => {
    const socialSet = vi.fn().mockResolvedValue({ txHash: 'undo-tx' });
    const client = mockClient({ socialSet });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const target: PostRow = {
      accountId: 'bob.testnet',
      postId: '9',
      value: '{"v":1,"text":"hi"}',
      blockHeight: 1,
      blockTimestamp: 1,
    };

    const result = await submitPersonalUnrepost({
      client,
      accountId: 'alice.testnet',
      target,
      viewerRepost: { postId: '88' },
      trackTransaction,
    });

    expect(socialSet).toHaveBeenCalledWith('post/88', null, { wait: true });
    expect(result.confirmed).toBe(true);
    expect(result.optimisticPost).toBeNull();
  });
});

describe('submitPersonalPostDelete', () => {
  it('nulls the author personal post path', async () => {
    const socialSet = vi.fn().mockResolvedValue({ txHash: 'del-tx' });
    const client = mockClient({ socialSet });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    const post: PostRow = {
      accountId: 'alice.testnet',
      postId: '42',
      value: '{"v":1,"text":"bye"}',
      blockHeight: 1,
      blockTimestamp: 1,
    };

    const result = await submitPersonalPostDelete({
      client,
      post,
      viewerAccountId: 'alice.testnet',
      trackTransaction,
    });

    expect(socialSet).toHaveBeenCalledWith('post/42', null, { wait: true });
    expect(result.confirmed).toBe(true);
  });

  it('refuses a writing article unless allowArticles is set', async () => {
    const socialSet = vi.fn().mockResolvedValue({ txHash: 'del-tx' });
    const article: PostRow = {
      accountId: 'alice.testnet',
      postId: 'print',
      value: JSON.stringify({
        v: 1,
        text: 'Walking the Tagus.',
        x: { onsocial: { article: { title: 'Quiet print' } } },
      }),
      blockHeight: 1,
      blockTimestamp: 1,
    };
    await expect(
      submitPersonalPostDelete({
        client: mockClient({ socialSet }),
        post: article,
        viewerAccountId: 'alice.testnet',
        trackTransaction: vi.fn(),
      })
    ).rejects.toThrow(/cannot be deleted/);
    expect(socialSet).not.toHaveBeenCalled();

    const trackTransaction = vi.fn().mockResolvedValue(true);
    const result = await submitPersonalPostDelete({
      client: mockClient({ socialSet }),
      post: article,
      viewerAccountId: 'alice.testnet',
      trackTransaction,
      allowArticles: true,
    });
    expect(socialSet).toHaveBeenCalledWith('post/print', null, { wait: true });
    expect(result.confirmed).toBe(true);
    expect(trackTransaction).toHaveBeenCalledWith(
      expect.objectContaining({
        submittedMessage: 'Confirming delete…',
        successMessage: 'Article deleted.',
        failureMessage: 'Could not delete this article.',
      })
    );
  });

  it('nulls the author guild post path', async () => {
    const socialSet = vi.fn().mockResolvedValue({ txHash: 'del-tx' });
    const trackTransaction = vi.fn().mockResolvedValue(true);
    await submitPersonalPostDelete({
      client: mockClient({ socialSet }),
      post: {
        accountId: 'alice.testnet',
        postId: '42',
        value: '{"v":1,"text":"bye"}',
        blockHeight: 1,
        blockTimestamp: 1,
        groupId: 'builders',
      },
      viewerAccountId: 'alice.testnet',
      trackTransaction,
    });
    expect(socialSet).toHaveBeenCalledWith(
      'groups/builders/content/post/42',
      null,
      { wait: true }
    );
  });

  it('refuses a delegate viewer before signing', async () => {
    const socialSet = vi.fn();
    await expect(
      submitPersonalPostDelete({
        client: mockClient({ socialSet }),
        post: {
          accountId: 'alice.testnet',
          postId: '42',
          value: '{"v":1,"text":"bye"}',
          blockHeight: 1,
          blockTimestamp: 1,
        },
        viewerAccountId: 'bob.testnet',
        trackTransaction: vi.fn(),
      })
    ).rejects.toThrow(/Only the author/);
    expect(socialSet).not.toHaveBeenCalled();
  });

  it('aborts before signing when the fresh scarce verifier is not clear', async () => {
    verifyPersonalPostScarceClear.mockResolvedValueOnce(false);
    const socialSet = vi.fn();
    await expect(
      submitPersonalPostDelete({
        client: mockClient({ socialSet }),
        post: {
          accountId: 'alice.testnet',
          postId: '42',
          value: '{"v":1,"text":"bye"}',
          blockHeight: 1,
          blockTimestamp: 1,
        },
        viewerAccountId: 'alice.testnet',
        trackTransaction: vi.fn(),
      })
    ).rejects.toThrow(/cannot be deleted/);
    expect(socialSet).not.toHaveBeenCalled();
  });
});
