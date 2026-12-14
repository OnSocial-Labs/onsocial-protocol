import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TICKET_PASS_CONNECT_LIVE,
  dropDoorFaceAction,
  dropDoorFaceLabel,
  ticketStaffConnectError,
  ticketStaffConnectHint,
} from '@/features/scarces/ticket-door-voice';

const doorPage = readFileSync(
  join(__dirname, 'ticket-door-page-panel.tsx'),
  'utf8'
);

describe('ticket door / redeem Connect voice', () => {
  it('asks staff to Connect, not Connect wallet', () => {
    expect(ticketStaffConnectHint('admit')).toBe('Connect to admit guests.');
    expect(ticketStaffConnectHint('redeem')).toBe(
      'Connect to redeem coupons.'
    );
    expect(ticketStaffConnectError('admit')).toBe('Connect to admit.');
    expect(ticketStaffConnectError('redeem')).toBe('Connect to redeem.');
    expect(TICKET_PASS_CONNECT_LIVE).toBe('Connect once to save this pass.');
  });
});

describe('ticket door dock back', () => {
  it('pops the soft-open place trail like other catalog children', () => {
    expect(doorPage).toContain('useCatalogDockBack');
    expect(doorPage).toContain('onDockBack={onDockBack}');
    expect(doorPage).toContain('stopCamera()');
  });
});

describe('ticket door scans chrome', () => {
  it('opens the door log from Scans — not an Event facts hop', () => {
    expect(doorPage).toContain('Scans');
    expect(doorPage).toContain('CollectionDoorLogSheet');
    expect(doorPage).toContain('ticket-door-scans-action');
    expect(doorPage).not.toContain('TicketDoorEventSheet');
    expect(doorPage).not.toContain('ticket-door-event-action');
    expect(doorPage).not.toMatch(/>\s*Event\s*</);
  });
});

describe('drop door face action', () => {
  it('keeps Admit live and swaps to Scans after the show', () => {
    expect(dropDoorFaceAction('upcoming')).toBe('admit');
    expect(dropDoorFaceAction('now')).toBe('admit');
    expect(dropDoorFaceAction('past')).toBe('scans');
    expect(dropDoorFaceLabel('admit', 'admit')).toBe('Admit');
    expect(dropDoorFaceLabel('admit', 'redeem')).toBe('Redeem');
    expect(dropDoorFaceLabel('scans', 'admit')).toBe('Door log');
    expect(dropDoorFaceLabel('scans', 'redeem')).toBe('Redeem log');
  });
});
