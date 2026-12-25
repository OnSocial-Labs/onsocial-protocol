import { describe, expect, it } from 'vitest';
import { MARKET_MEDIUM_FILTERS } from '@/features/market/market-medium';
import {
  DROP_TEMPLATES,
  dropTemplateAllowsAccessEnd,
  dropTemplateAllowsOptionalAudio,
  dropTemplateFromQuery,
  supplyUnitForMediumKind,
} from './drop-templates';

describe('DROP_TEMPLATES', () => {
  it('has unique ids and complete copy', () => {
    const ids = DROP_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const template of DROP_TEMPLATES) {
      expect(template.label.trim()).not.toBe('');
      expect(template.helpTitle.trim()).not.toBe('');
      expect(template.tagline.trim()).not.toBe('');
      expect(template.hint.trim()).not.toBe('');
      expect(template.unit.trim()).not.toBe('');
      expect(template.unitSingular.trim()).not.toBe('');
    }
  });

  it('keeps kind help readable (one-liner + enriched detail)', () => {
    for (const template of DROP_TEMPLATES) {
      expect(template.tagline.length).toBeLessThanOrEqual(80);
      expect(template.hint.length).toBeLessThanOrEqual(320);
      expect(template.tagline.includes('\n')).toBe(false);
      expect(template.hint.includes('\n')).toBe(false);
      expect(template.helpTitle.toLowerCase()).toMatch(/ drop$/);
      expect(template.helpTitle.toLowerCase()).not.toContain('drops');
    }
  });

  it('every template kind is filterable in the market medium menu', () => {
    const filterIds = new Set(MARKET_MEDIUM_FILTERS.map((f) => f.id));
    for (const template of DROP_TEMPLATES) {
      if (template.kind != null) {
        expect(filterIds.has(template.kind as never)).toBe(true);
      }
    }
  });

  it('uses the same shelf name as Market', () => {
    for (const template of DROP_TEMPLATES) {
      if (template.kind == null) continue;
      const market = MARKET_MEDIUM_FILTERS.find(
        (entry) => entry.id === template.kind
      );
      const marketLabel = market?.label;
      expect(template.label).toBe(
        marketLabel === 'Postcards' ? 'Postcard' : marketLabel
      );
    }
  });

  it('templates that require an access end preset renewable on', () => {
    // The access-end field only submits when renewable is enabled, so a
    // template demanding an expiry must switch renewals on for the creator.
    for (const template of DROP_TEMPLATES) {
      if (template.requiresAccessEnd) {
        expect(template.presets?.renewable).toBe(true);
      }
    }
  });

  it('tickets preset allow date changes and stamp access from event end', () => {
    const ticket = DROP_TEMPLATES.find((t) => t.id === 'ticket');
    expect(ticket?.presets?.renewable).toBe(true);
    expect(ticket?.requiresEventEnd).toBe(true);
    expect(ticket?.requiresAccessEnd).toBeUndefined();
  });

  it('audio and ticket taglines say what the kind is for', () => {
    const audio = DROP_TEMPLATES.find((t) => t.id === 'audio');
    const ticket = DROP_TEMPLATES.find((t) => t.id === 'ticket');
    expect(audio?.tagline).toBe(
      'Music, podcasts, or audiobooks fans can play.'
    );
    expect(ticket?.tagline).toBe('Event entry for your show.');
    expect(ticket?.tagline.toLowerCase()).not.toContain('redeem');
  });

  it('coupon example names the access date apart from the sale', () => {
    const coupon = DROP_TEMPLATES.find((t) => t.id === 'coupon');
    expect(coupon?.hint).toContain('until 30 Sep');
    expect(coupon?.hint).toContain('The sale can close earlier.');
    expect(coupon?.hint.toLowerCase()).not.toContain('when the offer does');
  });

  it('art hint covers one vs set and generate; audio omits product names', () => {
    const art = DROP_TEMPLATES.find((t) => t.id === 'art');
    const audio = DROP_TEMPLATES.find((t) => t.id === 'audio');
    expect(art?.hint).toMatch(/One shared image/);
    expect(art?.hint).toMatch(/Generate layers/);
    expect(art?.hint).toMatch(/same-size transparent PNG\/WebP/);
    expect(audio?.hint).toContain('Fans play in the app');
    for (const template of DROP_TEMPLATES) {
      expect(template.hint).not.toMatch(/OnSocial/i);
      expect(template.tagline).not.toMatch(/OnSocial/i);
    }
  });

  it('tickets require an event end, not sale close', () => {
    const ticket = DROP_TEMPLATES.find((t) => t.id === 'ticket');
    expect(ticket?.requiresEventEnd).toBe(true);
    expect(ticket?.requiresAccessEnd).toBeUndefined();
    expect(ticket?.hint.toLowerCase()).not.toContain('sale close to the event');
  });

  it('presets max redeems as empty or a positive whole number', () => {
    for (const template of DROP_TEMPLATES) {
      const raw = template.presets?.maxRedeems ?? '';
      if (raw !== '') {
        const parsed = Number.parseInt(raw, 10);
        expect(Number.isSafeInteger(parsed) && parsed >= 1).toBe(true);
      }
    }
  });

  it('pass kinds preset one check-in so a blank is never unlimited', () => {
    for (const id of ['ticket', 'coupon', 'membership'] as const) {
      expect(DROP_TEMPLATES.find((t) => t.id === id)?.presets?.maxRedeems).toBe(
        '1'
      );
    }
  });

  it('reads a create-page template query', () => {
    expect(dropTemplateFromQuery('postcard')?.id).toBe('postcard');
    expect(dropTemplateFromQuery('ticket')?.id).toBe('ticket');
    expect(dropTemplateFromQuery(' coupon ')?.id).toBe('coupon');
    expect(dropTemplateFromQuery('membership')?.id).toBe('membership');
    expect(dropTemplateFromQuery('custom')?.presets).toBeNull();
    expect(dropTemplateFromQuery('')).toBeNull();
    expect(dropTemplateFromQuery('nope')).toBeNull();
  });

  it('postcard is a tradable one-shot card', () => {
    const postcard = DROP_TEMPLATES.find((t) => t.id === 'postcard');
    expect(postcard?.kind).toBe('postcard');
    expect(postcard?.label).toBe('Postcard');
    expect(postcard?.presets).toEqual({
      transferable: true,
      renewable: false,
      maxRedeems: '',
    });
    expect(dropTemplateAllowsOptionalAudio('postcard')).toBe(true);
    expect(dropTemplateAllowsOptionalAudio('art')).toBe(true);
    expect(dropTemplateAllowsOptionalAudio('ticket')).toBe(false);
    expect(dropTemplateAllowsOptionalAudio('writing')).toBe(false);
    expect(dropTemplateAllowsOptionalAudio('custom')).toBe(false);
    expect(dropTemplateAllowsOptionalAudio('coupon')).toBe(false);
    expect(dropTemplateAllowsOptionalAudio('membership')).toBe(false);
    expect(dropTemplateAllowsOptionalAudio('audio')).toBe(false);
  });

  it('custom leaves rights presets untouched and stamps kind custom', () => {
    const custom = DROP_TEMPLATES.find((t) => t.id === 'custom');
    expect(custom?.presets).toBeNull();
    expect(custom?.kind).toBe('custom');
  });
});

describe('supplyUnitForMediumKind', () => {
  it('uses tickets for conference passes, copies for writing', () => {
    expect(supplyUnitForMediumKind('ticket').unit).toBe('tickets');
    expect(supplyUnitForMediumKind('writing').unit).toBe('copies');
    expect(supplyUnitForMediumKind('art').unit).toBe('editions');
    expect(supplyUnitForMediumKind('postcard')).toEqual({
      unit: 'cards',
      unitSingular: 'card',
    });
  });
});

describe('kind rules', () => {
  const byId = (id: string) => DROP_TEMPLATES.find((entry) => entry.id === id)!;

  it('only coupons, memberships, and custom take an access end', () => {
    expect(
      DROP_TEMPLATES.filter(dropTemplateAllowsAccessEnd).map((t) => t.id)
    ).toEqual(['coupon', 'membership', 'custom']);
    expect(dropTemplateAllowsAccessEnd(byId('art'))).toBe(false);
  });
});
