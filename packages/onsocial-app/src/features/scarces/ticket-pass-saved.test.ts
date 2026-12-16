import { describe, expect, it } from 'vitest';
import {
  TICKET_PASS_EVENT_GRACE_MS,
  TICKET_PASS_SAVED_MAX_ENTRIES,
  TICKET_PASS_SAVED_MAX_TTL_MS,
  clearSavedTicketPass,
  compactSavedTicketPasses,
  readSavedTicketPass,
  ticketPassSavedTtlMs,
  writeSavedTicketPass,
  type SavedTicketPass,
} from '@/features/scarces/ticket-pass-saved';

function memoryStore() {
  const data = new Map<string, string>();
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
  };
}

const sample: SavedTicketPass = {
  tokenId: 'night-drive:3',
  ownerId: 'alice.testnet',
  payload: 'os2|night-drive|night-drive:3|1|pk|nonce|sig',
  expMs: 1_700_000_000_000,
};

describe('ticket-pass-saved', () => {
  it('keeps a pass through the show, then caps at the session window', () => {
    const nowMs = 1_700_000_000_000;
    expect(ticketPassSavedTtlMs({ nowMs })).toBe(TICKET_PASS_SAVED_MAX_TTL_MS);
    const inTwoDays = nowMs + 2 * 24 * 60 * 60 * 1000;
    expect(ticketPassSavedTtlMs({ nowMs, eventEndsAtMs: inTwoDays })).toBe(
      2 * 24 * 60 * 60 * 1000 + TICKET_PASS_EVENT_GRACE_MS
    );
    expect(
      ticketPassSavedTtlMs({
        nowMs,
        eventEndsAtMs: nowMs + 200 * 24 * 60 * 60 * 1000,
      })
    ).toBe(TICKET_PASS_SAVED_MAX_TTL_MS);
    expect(
      ticketPassSavedTtlMs({
        nowMs,
        eventEndsAtMs: nowMs - 3 * 24 * 60 * 60 * 1000,
      })
    ).toBe(TICKET_PASS_SAVED_MAX_TTL_MS);
  });

  it('stores one code per seat and drops it when cleared', () => {
    const storage = memoryStore();
    expect(readSavedTicketPass(sample.tokenId, storage)).toBeNull();
    writeSavedTicketPass(sample, storage);
    expect(readSavedTicketPass(sample.tokenId, storage)).toEqual(sample);
    writeSavedTicketPass(
      {
        ...sample,
        payload: 'os2|night-drive|night-drive:3|2|pk|nonce|sig',
        presentationId: 'door-1',
        qrValue: 'os4|door-1',
      },
      storage
    );
    const withQr = readSavedTicketPass(sample.tokenId, storage);
    expect(withQr?.qrValue).toBe('os4|door-1');
    expect(withQr?.presentationId).toBe('door-1');
    writeSavedTicketPass(
      { ...sample, payload: 'os2|night-drive|night-drive:3|2|pk|nonce|sig' },
      storage
    );
    expect(readSavedTicketPass('other:1', storage)).toBeNull();
    expect(readSavedTicketPass(sample.tokenId, storage)?.payload).toContain(
      '|2|'
    );
    clearSavedTicketPass(sample.tokenId, storage);
    expect(readSavedTicketPass(sample.tokenId, storage)).toBeNull();
  });

  it('ignores damaged stored rows', () => {
    const storage = memoryStore();
    storage.setItem(
      'onsocial.ticket-pass.v1',
      JSON.stringify({
        'night-drive:3': { tokenId: 'night-drive:3', payload: 'os1:nope' },
      })
    );
    expect(readSavedTicketPass('night-drive:3', storage)).toBeNull();
  });

  it('drops expired passes and caps stored seats', () => {
    const nowMs = 1_700_000_000_000;
    const baseRow = (tokenId: string, expMs: number): SavedTicketPass => ({
      tokenId,
      ownerId: 'alice.testnet',
      payload: `os2|night-drive|${tokenId}|1|pk|nonce|sig`,
      expMs,
    });
    const raw: Record<string, SavedTicketPass> = {
      'gone:1': baseRow('gone:1', nowMs - 1),
      'soon:1': baseRow('soon:1', nowMs + 1_000),
      'later:1': baseRow('later:1', nowMs + 9_000),
    };
    const pruned = compactSavedTicketPasses(raw, nowMs);
    expect(Object.keys(pruned)).toEqual(['later:1', 'soon:1']);

    const many: Record<string, SavedTicketPass> = {};
    for (let i = 0; i < TICKET_PASS_SAVED_MAX_ENTRIES + 5; i += 1) {
      const id = `show:${i}`;
      many[id] = baseRow(id, nowMs + i * 1_000);
    }
    const pinnedId = 'show:0';
    const capped = compactSavedTicketPasses(many, nowMs, pinnedId);
    expect(Object.keys(capped)).toHaveLength(TICKET_PASS_SAVED_MAX_ENTRIES);
    expect(capped[pinnedId]).toBeDefined();
    expect(capped['show:1']).toBeUndefined();
    expect(capped['show:52']).toBeDefined();
  });

  it('prunes on write so storage does not grow without bound', () => {
    const storage = memoryStore();
    const nowMs = 2_000_000_000_000;
    for (let i = 0; i < TICKET_PASS_SAVED_MAX_ENTRIES + 2; i += 1) {
      writeSavedTicketPass(
        {
          tokenId: `cap:${i}`,
          ownerId: 'alice.testnet',
          payload: `os2|night-drive|cap:${i}|1|pk|nonce|sig`,
          expMs: nowMs + i * 60_000,
        },
        storage
      );
    }
    const raw = storage.getItem('onsocial.ticket-pass.v1');
    expect(raw).toBeTruthy();
    const parsed = JSON.parse(raw!) as Record<string, unknown>;
    expect(Object.keys(parsed).length).toBe(TICKET_PASS_SAVED_MAX_ENTRIES);
    expect(readSavedTicketPass('cap:0', storage)).toBeNull();
    expect(readSavedTicketPass('cap:49', storage)).not.toBeNull();
  });
});
