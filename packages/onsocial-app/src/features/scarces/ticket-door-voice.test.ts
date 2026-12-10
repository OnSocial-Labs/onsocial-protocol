import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  TICKET_PASS_CONNECT_LIVE,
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
