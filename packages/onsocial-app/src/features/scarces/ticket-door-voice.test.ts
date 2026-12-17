import { describe, expect, it } from 'vitest';
import {
  TICKET_PASS_RECOVERY_OWNER_KEY,
  TICKET_PASS_RECOVERY_PRESENTATION,
  TICKET_PASS_ENABLE_SESSION,
  ticketPassRecoveryHint,
  ticketPassRecoveryKindFromDoorFailure,
} from '@/features/scarces/ticket-door-voice';

describe('ticketPassRecoveryHint', () => {
  it('maps each recovery kind to distinct copy', () => {
    expect(ticketPassRecoveryHint('owner_key')).toBe(
      TICKET_PASS_RECOVERY_OWNER_KEY
    );
    expect(ticketPassRecoveryHint('presentation')).toBe(
      TICKET_PASS_RECOVERY_PRESENTATION
    );
    expect(ticketPassRecoveryHint('enable_session')).toBe(
      TICKET_PASS_ENABLE_SESSION
    );
    expect(TICKET_PASS_RECOVERY_OWNER_KEY).not.toContain('Allow access');
    expect(TICKET_PASS_RECOVERY_PRESENTATION).not.toMatch(/removed/i);
    expect(TICKET_PASS_ENABLE_SESSION).toMatch(/Allow access in Account/i);
  });

  it('maps door failures to recovery kinds', () => {
    expect(ticketPassRecoveryKindFromDoorFailure('owner_key')).toBe(
      'owner_key'
    );
    expect(ticketPassRecoveryKindFromDoorFailure('presentation')).toBe(
      'presentation'
    );
    expect(ticketPassRecoveryKindFromDoorFailure('expired')).toBeNull();
  });
});