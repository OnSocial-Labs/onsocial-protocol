/**
 * Server-registered Show pass presentation (`os4|passId` in the QR).
 * The signed live payload (`os2` / `os3`) stays on the gateway + device.
 */

export const TICKET_PASS_PRESENT_PREFIX = 'os4';

export function encodeTicketPassPresentQr(passId: string): string {
  const id = passId.trim();
  if (!id || id.includes('|')) return '';
  return `${TICKET_PASS_PRESENT_PREFIX}|${id}`;
}

export function parseTicketPassPresentScan(raw: string): string | null {
  const value = raw.trim();
  if (!value.startsWith(`${TICKET_PASS_PRESENT_PREFIX}|`)) return null;
  const passId = value.slice(TICKET_PASS_PRESENT_PREFIX.length + 1).trim();
  if (!passId || passId.includes('|') || passId.length > 128) return null;
  return passId;
}

export function isTicketPassDoorScan(raw: string): boolean {
  const value = raw.trim();
  return (
    value.startsWith('os2|') ||
    value.startsWith('os3|') ||
    value.startsWith(`${TICKET_PASS_PRESENT_PREFIX}|`)
  );
}

export function ticketPassQrDisplayValue(livePayload: string): string {
  return livePayload.trim();
}

export function isTicketPassPresentQr(value: string): boolean {
  return parseTicketPassPresentScan(value.trim()) != null;
}