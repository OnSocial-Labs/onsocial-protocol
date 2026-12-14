import type { EventWindow } from '@/features/events/events-catalog';
import type { PassStaffVoice } from '@/features/scarces/ticket-pass-payload';

/** Logged-out staff door / redeem empty state. */
export function ticketStaffConnectHint(voice: PassStaffVoice): string {
  return voice === 'redeem'
    ? 'Connect to redeem coupons.'
    : 'Connect to admit guests.';
}

/** Admit / Redeem tap without a session. */
export function ticketStaffConnectError(voice: PassStaffVoice): string {
  return voice === 'redeem' ? 'Connect to redeem.' : 'Connect to admit.';
}

/** Guest Show pass when no wallet is connected and nothing is saved yet. */
export const TICKET_PASS_CONNECT_LIVE = 'Connect once to save this pass.';

export type DropDoorFaceAction = 'admit' | 'scans';

/**
 * Past shows: audit Scans on the drop. Live / upcoming: Admit on the staff page.
 */
export function dropDoorFaceAction(window: EventWindow): DropDoorFaceAction {
  return window === 'past' ? 'scans' : 'admit';
}

export function dropDoorFaceLabel(
  action: DropDoorFaceAction,
  voice: PassStaffVoice
): string {
  if (action === 'scans') {
    return voice === 'redeem' ? 'Redeem log' : 'Door log';
  }
  return voice === 'redeem' ? 'Redeem' : 'Admit';
}
