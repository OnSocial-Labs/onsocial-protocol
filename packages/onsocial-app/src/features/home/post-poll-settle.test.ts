import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PostPollEmbedCard } from '@/features/home/post-poll-embed';
import type { PostPollEmbed } from '@/lib/post-display';

const closed: PostPollEmbed = {
  kind: 'poll',
  question: 'What is your favourite colour?',
  options: ['Blue', 'Green'],
  closesAt: 1,
};

function markup(tally?: {
  counts: number[];
  total: number;
  viewerOptionIndex: number | null;
}) {
  return renderToStaticMarkup(
    createElement(PostPollEmbedCard, {
      poll: closed,
      tally,
    })
  );
}

describe('closed poll percents', () => {
  it('shows no percent and no vote count while the tally is pending', () => {
    const html = markup(undefined);

    expect(html).toContain('Blue');
    expect(html).toContain('Green');
    expect(html).toContain('Closed');
    expect(html).not.toMatch(/\d+%/);
    expect(html).not.toContain('No votes yet');
  });

  it('shows the tally once it is in', () => {
    const html = markup({
      counts: [1, 1],
      total: 2,
      viewerOptionIndex: null,
    });

    expect(html).toContain('50%');
    expect(html).toContain('2 votes');
    expect(html).toContain('Closed');
  });

  it('does not ask a quote to vote when the poll is read-only', () => {
    const html = renderToStaticMarkup(
      createElement(PostPollEmbedCard, {
        poll: {
          kind: 'poll',
          question: '',
          options: ['Love', 'Money'],
        },
      })
    );
    expect(html).toContain('Love');
    expect(html).not.toContain('Vote to see results');
    expect(html).not.toContain('Vote for Love');
  });

  it('shows quoted poll results before this viewer votes', () => {
    const html = renderToStaticMarkup(
      createElement(PostPollEmbedCard, {
        poll: {
          kind: 'poll',
          question: '',
          options: ['Love', 'Money'],
        },
        tally: { counts: [2, 1], total: 3, viewerOptionIndex: null },
        revealResults: true,
      })
    );
    expect(html).toContain('67%');
    expect(html).toContain('3 votes');
    expect(html).not.toContain('Vote to see results');
  });
});
