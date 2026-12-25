import type { EventWindow } from '@/features/events/events-catalog';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import type { PassStaffVoice } from '@/features/scarces/ticket-pass-payload';
import type { SavedTicketPassDoorFailure } from '@/features/scarces/ticket-pass-saved-door';

/**
 * Copy vocabulary (Show pass + wallet):
 * - Product chrome: “App access” (account sheet title).
 * - Explain failures: “session key” + “door code”.
 * - Onchain consent control: “Allow access” (same label everywhere).
 */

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

export type TicketPassRecoveryKind =
  | 'owner_key'
  | 'presentation'
  | 'enable_session';

export const TICKET_PASS_RECOVERY_OWNER_KEY =
  'Session key is not on your account. Sign a new door code.';

export const TICKET_PASS_RECOVERY_PRESENTATION =
  'Door code expired. Sign a new door code.';

/** Wallet connected but this device has no signing session yet. The Allow access button names the action. */
export const TICKET_PASS_ENABLE_SESSION = '';

/** Primary control on Show pass — matches wallet App access sheet. */
export const TICKET_PASS_ALLOW_ACCESS = APP_ACCESS_COPY.allowAccessLabel;

export const TICKET_PASS_TRY_AGAIN = 'Try again';

export function ticketPassRecoveryHint(
  kind: TicketPassRecoveryKind
): string {
  switch (kind) {
    case 'owner_key':
      return TICKET_PASS_RECOVERY_OWNER_KEY;
    case 'presentation':
      return TICKET_PASS_RECOVERY_PRESENTATION;
    case 'enable_session':
      return TICKET_PASS_ENABLE_SESSION;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

export function ticketPassRecoveryKindFromDoorFailure(
  reason: SavedTicketPassDoorFailure
): TicketPassRecoveryKind | null {
  if (reason === 'owner_key') return 'owner_key';
  if (reason === 'presentation') return 'presentation';
  return null;
}

export const TICKET_PASS_REGISTER_OFFLINE =
  'Could not save your door QR. Stay online and reopen Show pass, or copy the full pass below for staff to paste.';

/** Eligibility RPC / gateway failed transiently. */
export const TICKET_PASS_VERIFY_FAILED =
  'Could not verify your door code.';

export const TICKET_PASS_CHECKING_DOOR = 'Checking door code…';
export const TICKET_PASS_SAVING_DOOR = 'Saving door code…';
export const TICKET_PASS_PREPARING_CODE = 'Preparing pass code…';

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