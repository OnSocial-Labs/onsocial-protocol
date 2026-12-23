// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ShowPassScheduleAhead } from '@/features/scarces/show-pass-ahead';

const painted = vi.hoisted(() => ({
  last: null as { title: string; cover: string | null } | null,
}));
const schedule = vi.hoisted(() => ({
  value: null as ShowPassScheduleAhead | null,
}));

vi.mock('@/features/scarces/ticket-show-pass-sheet', () => ({
  TicketShowPassSheet: (props: { title: string; cover?: string | null }) => {
    painted.last = { title: props.title, cover: props.cover ?? null };
    return null;
  },
}));

vi.mock('@/features/scarces/show-pass-ahead', () => ({
  peekShowPassSchedule: () => schedule.value,
  prefetchShowPass: () => new Promise(() => {}),
}));

const { OwnedShowPassSheet } = await import(
  '@/features/scarces/owned-show-pass-sheet'
);

const variationDrop: ShowPassScheduleAhead = {
  title: 'Egg Night',
  cover: 'https://cdn.example/egg/1.png',
  isVariations: true,
  variationMediaTemplate: 'https://cdn.example/egg/{seat_number}.png',
  eventEndsAtMs: null,
  when: null,
  place: null,
  kind: 'ticket',
};

function open(props: { title: string; cover: string | null }) {
  render(
    <OwnedShowPassSheet
      open
      onClose={() => {}}
      collectionId="egg-1"
      tokenId="egg-1:3"
      {...props}
    />
  );
  return painted.last;
}

afterEach(() => {
  cleanup();
  painted.last = null;
  schedule.value = null;
});

describe('OwnedShowPassSheet art and name', () => {
  it('paints the held edition, not the drop cover, when the drop is cached', () => {
    schedule.value = variationDrop;
    expect(
      open({ title: 'Egg Night #3', cover: 'https://cdn.example/egg/3.png' })
    ).toEqual({
      title: 'Egg Night #3',
      cover: 'https://cdn.example/egg/3.png',
    });
  });

  it('paints the same edition whether or not the drop has loaded', () => {
    const held = {
      title: 'Egg Night #3',
      cover: 'https://cdn.example/egg/3.png',
    };
    const cold = open(held);
    cleanup();
    schedule.value = variationDrop;
    expect(open(held)).toEqual(cold);
  });

  it('falls back to this seat of the set, then the drop, when the holding has none', () => {
    schedule.value = variationDrop;
    expect(open({ title: '', cover: null })?.cover).toContain('/egg/3.png');
    expect(painted.last?.title).toBe('Egg Night');
    cleanup();
    schedule.value = { ...variationDrop, isVariations: false };
    expect(open({ title: '', cover: null })?.cover).toBe(
      'https://cdn.example/egg/1.png'
    );
  });
});
