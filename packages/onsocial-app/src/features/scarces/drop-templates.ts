/**
 * Drop templates — pick what you're selling and the create form configures
 * itself. Templates preset rights toggles and surface the fields that
 * matter, but never lock anything: More stays editable, so every
 * template is a starting point rather than a straitjacket.
 *
 * Copy bar (hub-create style):
 * - tagline: one product sentence — shown under the kind tabs
 * - hint: use cases + example + defaults — InfoDrawer detail only (no field tours)
 * - helpTitle: InfoDrawer title — e.g. "Art drop", "Ticket drop"
 */

import { DROP_AUDIO_MAX_BYTES } from '@/features/scarces/drop-audio';

export type DropTemplateId =
  | 'art'
  | 'postcard'
  | 'writing'
  | 'audio'
  | 'ticket'
  | 'coupon'
  | 'membership'
  | 'custom';

/** Art and Postcard can carry one optional clip. Kind stays the template. */
export function dropTemplateAllowsOptionalAudio(
  templateId: string | null | undefined
): boolean {
  const id = (templateId ?? '').trim();
  return id === 'art' || id === 'postcard';
}

export interface DropTemplate {
  id: DropTemplateId;
  label: string;
  /** InfoDrawer title — e.g. "Art drop", "Ticket drop". */
  helpTitle: string;
  /** One product sentence — kind lede + InfoDrawer summary. */
  tagline: string;
  /** Use cases, example, and defaults — InfoDrawer detail only. */
  hint: string;
  /** Token provenance kind; null = derive from rights (custom). */
  kind: string | null;
  /** Supply noun — plural and singular. */
  unit: string;
  unitSingular: string;
  /**
   * Rights written when the kind changes.
   * Null is Custom's blank slate (tradable, not renewable, no scan cap),
   * not the previous kind's values.
   */
  presets: {
    transferable: boolean;
    renewable: boolean;
    maxRedeems: string;
  } | null;
  /** Event end required (tickets) — separate from sale close. */
  requiresEventEnd?: boolean;
  /** Access end required (expiring drops). */
  requiresAccessEnd?: boolean;
}

export const DROP_TEMPLATES: DropTemplate[] = [
  {
    id: 'art',
    label: 'Art',
    helpTitle: 'Art drop',
    tagline: 'Limited editions fans collect until they sell out.',
    hint: 'Good for prints, photography, and digital art. One shared image, or a set — upload finished pieces or Generate layers from same-size transparent PNG/WebP. e.g. “Genesis Prints” — 25 at 1 NEAR. Tradable by default.',
    kind: 'art',
    unit: 'editions',
    unitSingular: 'edition',
    presets: { transferable: true, renewable: false, maxRedeems: '' },
  },
  {
    id: 'postcard',
    label: 'Postcard',
    helpTitle: 'Postcard drop',
    tagline: 'A collectible card — picture first, voice note optional.',
    hint: 'Good for notes, invites, and keepsakes. One image, plus an optional voice note fans can play. e.g. “Thanks for coming” — 50 cards at 1 NEAR. Tradable by default.',
    kind: 'postcard',
    unit: 'cards',
    unitSingular: 'card',
    presets: { transferable: true, renewable: false, maxRedeems: '' },
  },
  {
    id: 'writing',
    label: 'Writing',
    helpTitle: 'Writing drop',
    tagline: 'Capped copies of a book or issue.',
    hint: 'Good for books, zines, and ebooks. Upload an issue, or chapters for a book. e.g. “Field Notes Vol. 1” — 100 copies with a cover image. Tradable by default.',
    kind: 'writing',
    unit: 'copies',
    unitSingular: 'copy',
    presets: { transferable: true, renewable: false, maxRedeems: '' },
  },
  {
    id: 'audio',
    label: 'Audio',
    helpTitle: 'Audio drop',
    tagline: 'Music, podcasts, or audiobooks fans can play.',
    hint: `Good for singles, albums, podcasts, and audiobooks. Split long shows into episodes or chapters (≤${DROP_AUDIO_MAX_BYTES / (1024 * 1024)} MB each). Fans play in the app.`,
    kind: 'audio',
    unit: 'editions',
    unitSingular: 'edition',
    presets: { transferable: true, renewable: false, maxRedeems: '' },
  },
  {
    id: 'ticket',
    label: 'Tickets',
    helpTitle: 'Ticket drop',
    tagline: 'Event entry for your show.',
    hint: 'Good for shows, meetups, and conferences. e.g. “Neartopia Night” — 200 tickets, event end after doors close. Postpone stays on so you can push the end if the show moves. The sale window is when tickets can be bought.',
    kind: 'ticket',
    unit: 'tickets',
    unitSingular: 'ticket',
    presets: { transferable: true, renewable: true, maxRedeems: '1' },
    requiresEventEnd: true,
  },
  {
    id: 'coupon',
    label: 'Coupons',
    helpTitle: 'Coupon drop',
    tagline: 'Redeemable perks with an expiry date.',
    hint: 'Good for merch discounts, early access, and partner offers. e.g. “20% off studio gear” until 30 Sep. One redeem. The sale can close earlier.',
    kind: 'coupon',
    unit: 'coupons',
    unitSingular: 'coupon',
    presets: { transferable: true, renewable: true, maxRedeems: '1' },
    requiresAccessEnd: true,
  },
  {
    id: 'membership',
    label: 'Memberships',
    helpTitle: 'Membership drop',
    tagline: 'Passes that stay with the member.',
    hint: 'Good for fan clubs, seasons, and creator subscriptions. e.g. “Season Two Pass” — non-transferable. Set an end date to renew it each season.',
    kind: 'membership',
    unit: 'passes',
    unitSingular: 'pass',
    presets: { transferable: false, renewable: true, maxRedeems: '1' },
  },
  {
    id: 'custom',
    label: 'Custom',
    helpTitle: 'Custom drop',
    tagline: 'Start from scratch — you set the rules.',
    hint: 'Good when no preset fits — bundles, experiments, or mixed media. Set transfer, expiry, allowlist, and sale window yourself.',
    kind: 'custom',
    unit: 'editions',
    unitSingular: 'edition',
    presets: null,
  },
];

/**
 * Kinds whose editions can expire. Collectors keep art, cards, writing, and
 * audio, so those never take an access end. Tickets end with the event.
 */
export function dropTemplateAllowsAccessEnd(
  template: Pick<DropTemplate, 'id' | 'requiresAccessEnd'>
): boolean {
  return (
    Boolean(template.requiresAccessEnd) ||
    template.id === 'membership' ||
    template.id === 'custom'
  );
}

/** Supply noun from medium kind — same vocabulary as create-drop templates. */
export function supplyUnitForMediumKind(
  mediumKind: string | null | undefined
): { unit: string; unitSingular: string } {
  const key = (mediumKind ?? '').trim().toLowerCase();
  const match = DROP_TEMPLATES.find((t) => t.kind === key);
  if (match) return { unit: match.unit, unitSingular: match.unitSingular };
  if (key === 'thought') return { unit: 'copies', unitSingular: 'copy' };
  if (key === 'music') return { unit: 'editions', unitSingular: 'edition' };
  return { unit: 'editions', unitSingular: 'edition' };
}

/** `?template=` on the create page. Unknown values stay unset. */
export function dropTemplateFromQuery(raw: string): DropTemplate | null {
  const id = raw.trim();
  if (!id) return null;
  return DROP_TEMPLATES.find((template) => template.id === id) ?? null;
}
