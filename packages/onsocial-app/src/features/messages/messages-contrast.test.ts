import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PAGE_MOOD_PRESETS,
  PREMIUM_PAGE_MOOD_PRESETS,
  pageMoodSignalsFor,
  type PageMoodId,
} from '@onsocial/sdk';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'messages.css'),
  'utf8'
);

type Rgba = { r: number; g: number; b: number; a: number };
type Mode = 'light' | 'dark';
type BubbleKind = 'theirs' | 'mine';

const presets = [
  ...Object.values(PAGE_MOOD_PRESETS),
  ...Object.values(PREMIUM_PAGE_MOOD_PRESETS),
];

const WORST = ['journal', 'gold', 'terminal', 'autumn'] as const;

function parseColor(value: string): Rgba {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const raw = Number.parseInt(hex[1], 16);
    return {
      r: (raw >> 16) & 255,
      g: (raw >> 8) & 255,
      b: raw & 255,
      a: 1,
    };
  }
  const rgb = value
    .trim()
    .match(
      /^rgba?\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/i
    );
  if (!rgb) {
    throw new Error(`unparsed color: ${value}`);
  }
  return {
    r: Number(rgb[1]),
    g: Number(rgb[2]),
    b: Number(rgb[3]),
    a: rgb[4] === undefined ? 1 : Number(rgb[4]),
  };
}

function composite(fg: Rgba, bg: Rgba): Rgba {
  const a = fg.a + bg.a * (1 - fg.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
    a,
  };
}

function mix(a: Rgba, weightA: number, b: Rgba): Rgba {
  const wb = 1 - weightA;
  const alpha = a.a * weightA + b.a * wb;
  if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (a.r * a.a * weightA + b.r * b.a * wb) / alpha,
    g: (a.g * a.a * weightA + b.g * b.a * wb) / alpha,
    b: (a.b * a.a * weightA + b.b * b.a * wb) / alpha,
    a: alpha,
  };
}

function opaque(color: Rgba, over: Rgba): Rgba {
  const flat = composite(color, { ...over, a: 1 });
  return { ...flat, a: 1 };
}

function luminance(color: Rgba): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(color.r) +
    0.7152 * channel(color.g) +
    0.0722 * channel(color.b)
  );
}

function contrast(a: Rgba, b: Rgba): number {
  const left = luminance(a);
  const right = luminance(b);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

const THEME: Record<
  Mode,
  {
    fg: Rgba;
    canvas: Rgba;
    surface: Rgba;
    blueInk: Rgba;
    redInk: Rgba;
    gold: Rgba;
  }
> = {
  light: {
    fg: { r: 17, g: 19, b: 24, a: 1 },
    canvas: { r: 255, g: 255, b: 255, a: 1 },
    surface: { r: 255, g: 255, b: 255, a: 0.98 },
    blueInk: parseColor('#1d6fd8'),
    redInk: parseColor('#dc2626'),
    gold: parseColor('#b8924a'),
  },
  dark: {
    fg: { r: 255, g: 255, b: 255, a: 1 },
    canvas: { r: 0, g: 0, b: 0, a: 1 },
    surface: { r: 12, g: 13, b: 16, a: 0.98 },
    blueInk: parseColor('#60a5fa'),
    redInk: parseColor('#f25c5c'),
    gold: parseColor('#dab872'),
  },
};

const RAW_RED = parseColor('#f25c5c');
const PROTOCOL_BLUE = parseColor('#60a5fa');

function moodBackground(moodId: PageMoodId, mode: Mode): Rgba {
  const preset = presets.find((item) => item.id === moodId);
  if (!preset) throw new Error(`missing mood ${moodId}`);
  const token =
    mode === 'light' ? preset.theme.backgroundLight : preset.theme.background;
  const amount = mode === 'light' ? 0.3 : 0.25;
  return opaque(
    mix(parseColor(token), amount, THEME[mode].canvas),
    THEME[mode].canvas
  );
}

function endorseSignal(moodId: PageMoodId, mode: Mode): Rgba {
  const preset = presets.find((item) => item.id === moodId);
  if (!preset) throw new Error(`missing mood ${moodId}`);
  const raw = parseColor(
    pageMoodSignalsFor(moodId, preset.theme.accent).endorse
  );
  if (mode === 'dark') return raw;
  return mix(raw, 0.68, THEME.light.fg);
}

function frostFill(
  accent: Rgba,
  accentWeight: number,
  page: Rgba,
  mode: Mode,
  outerShare = 1 - accentWeight
): Rgba {
  const frostBase = { ...THEME[mode].canvas, a: 0.72 };
  const tint = { ...accent, a: accentWeight };
  const mixed = mix(frostBase, outerShare, tint);
  return opaque(mixed, page);
}

interface CssRule {
  selectors: string[];
  body: string;
}

function parseRules(source: string): CssRule[] {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  let index = 0;
  while (index < clean.length) {
    const open = clean.indexOf('{', index);
    if (open < 0) break;
    const selector = clean.slice(index, open).trim();
    let depth = 1;
    let cursor = open + 1;
    while (cursor < clean.length && depth > 0) {
      if (clean[cursor] === '{') depth += 1;
      else if (clean[cursor] === '}') depth -= 1;
      cursor += 1;
    }
    const body = clean.slice(open + 1, cursor - 1);
    if (selector.startsWith('@')) {
      rules.push(...parseRules(body));
    } else if (selector) {
      rules.push({
        selectors: selector
          .split(',')
          .map((item) => item.trim())
          .filter(Boolean),
        body,
      });
    }
    index = cursor;
  }
  return rules;
}

function declarations(body: string): Record<string, string> {
  const out: Record<string, string> = {};
  let current = '';
  let depth = 0;
  const flush = () => {
    const text = current.trim();
    current = '';
    if (!text) return;
    const split = text.indexOf(':');
    if (split < 0) return;
    out[text.slice(0, split).trim()] = text.slice(split + 1).trim();
  };
  for (const char of body) {
    if (char === '(') depth += 1;
    else if (char === ')') depth = Math.max(0, depth - 1);
    if (char === ';' && depth === 0) flush();
    else current += char;
  }
  flush();
  return out;
}

const rules = parseRules(css);

function ruleDecls(selector: string): Record<string, string> {
  const match = rules.find((rule) => rule.selectors.includes(selector));
  return match ? declarations(match.body) : {};
}

function bubbleDecls(_mode: Mode, kind: BubbleKind): Record<string, string> {
  const merged = { ...ruleDecls('.messages-bubble') };
  if (kind === 'mine') {
    Object.assign(merged, ruleDecls('.messages-bubble.is-mine'));
  }
  return merged;
}

function undefinedFg(value: string | undefined): boolean {
  return Boolean(value && /var\(--fg\)(?![\w-])/.test(value));
}

function rawProtocolRed(value: string | undefined): boolean {
  return Boolean(value && /var\(--protocol-red\)(?![\w-])/.test(value));
}

function endorsePercent(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.match(/--signal-endorse[\s\S]*?([\d.]+)\s*%/);
  return match ? Number(match[1]) : null;
}

function moodSurface(moodId: PageMoodId): Rgba {
  const preset = presets.find((item) => item.id === moodId);
  if (!preset) throw new Error(`missing mood ${moodId}`);
  return parseColor(preset.theme.surface);
}

function fgMixPercent(value: string | undefined): number | null {
  if (!value) return null;
  const match = value.match(/rgb\(\s*var\(--fg-rgb\)\s*\)\s*([\d.]+)\s*%/);
  return match ? Number(match[1]) : null;
}

function resolveBackground(
  value: string | undefined,
  mode: Mode,
  moodId: PageMoodId
): Rgba {
  const theme = THEME[mode];
  const page = moodBackground(moodId, mode);
  if (!value) return opaque(theme.surface, page);
  const flattened = value.replace(/\s+/g, ' ');
  if (flattened.includes('rgb(var(--bg-rgb) / 0.72)')) {
    const endorse = endorsePercent(flattened);
    if (endorse !== null) {
      return frostFill(
        endorseSignal(moodId, mode),
        endorse / 100,
        page,
        mode,
        0.78
      );
    }
    return opaque({ ...THEME[mode].canvas, a: 0.72 }, page);
  }
  const endorse = endorsePercent(flattened);
  if (endorse !== null) {
    const mixed = mix(endorseSignal(moodId, mode), endorse / 100, page);
    return opaque(mixed, page);
  }
  if (flattened.includes('var(--mood-surface')) {
    const mixed = mix(moodSurface(moodId), 0.72, page);
    return opaque(mixed, page);
  }
  const fgMix = fgMixPercent(flattened);
  if (fgMix !== null) {
    const mixed = mix(theme.fg, fgMix / 100, page);
    return opaque(mixed, page);
  }
  if (
    flattened.includes('var(--surface-solid)') ||
    flattened.includes('var(--glass-surface-solid)')
  ) {
    return opaque(theme.surface, page);
  }
  return page;
}

function textInk(
  value: string | undefined,
  mode: Mode,
  background: Rgba
): Rgba | null {
  if (!value || undefinedFg(value)) return null;
  const theme = THEME[mode];
  if (/rgb\(\s*var\(--fg-rgb\)\s*\/\s*0\.96\s*\)/.test(value)) {
    return opaque({ ...theme.fg, a: 0.96 }, background);
  }
  if (value.includes('var(--protocol-red-ink)')) {
    return opaque(theme.redInk, background);
  }
  if (rawProtocolRed(value)) {
    return opaque(RAW_RED, background);
  }
  return null;
}

function bubbleTextContrast(
  moodId: PageMoodId,
  mode: Mode,
  kind: BubbleKind
): number {
  const paint = bubbleDecls(mode, kind);
  const background = resolveBackground(paint.background, mode, moodId);
  const ink = textInk(paint.color, mode, background);
  if (!ink) return 1;
  return contrast(ink, background);
}

function focusRingColor(mode: Mode, adjacent: Rgba): Rgba {
  const focus = rules
    .filter((rule) =>
      rule.selectors.some((selector) => selector.includes(':focus-visible'))
    )
    .map((rule) => rule.body)
    .join('\n');
  if (/var\(--os-focus-ring\)(?![\w-])/.test(focus)) {
    const washed = mix(PROTOCOL_BLUE, 0.35, { r: 0, g: 0, b: 0, a: 0 });
    return opaque(washed, adjacent);
  }
  if (focus.includes('var(--protocol-blue-ink)')) {
    return THEME[mode].blueInk;
  }
  return opaque(mix(PROTOCOL_BLUE, 0.35, { r: 0, g: 0, b: 0, a: 0 }), adjacent);
}

describe('DM message contrast', () => {
  it('covers all 19 mood presets', () => {
    expect(presets).toHaveLength(19);
    for (const id of WORST) {
      expect(presets.some((preset) => preset.id === id)).toBe(true);
    }
  });

  it('keeps bubble, backup, and word-list ink on --fg-rgb', () => {
    for (const selector of [
      '.messages-bubble',
      '.messages-backup-title',
      '.messages-word-list',
    ]) {
      const color = ruleDecls(selector).color ?? '';
      expect(color).toMatch(/rgb\(\s*var\(--fg-rgb\)\s*\/\s*0\.96\s*\)/);
      expect(color).not.toMatch(/var\(--fg\)(?![\w-])/);
    }
  });

  it('uses --protocol-red-ink for backup errors and revoke badges', () => {
    expect(css).not.toMatch(/var\(--protocol-red\)(?![\w-])/);
    for (const selector of [
      '.messages-backup-error',
      '.messages-devices .messages-revoke-badge',
    ]) {
      expect(ruleDecls(selector).color ?? '').toContain(
        'var(--protocol-red-ink)'
      );
    }
  });

  it('keeps muted stamps and drops the photo download line', () => {
    expect(ruleDecls('.messages-bubble time').color).toBe(
      'var(--os-surface-muted-strong)'
    );
    expect(ruleDecls('.messages-device-badge').color).toBe(
      'var(--os-surface-muted-strong)'
    );
    expect(css).not.toContain('.messages-media-download');
    expect(css).toMatch(
      /\.messages-media-face-el \{[\s\S]*?border-radius: 0\.85rem;/
    );
  });

  it('keeps light bubble text at 4.5:1 on every mood', () => {
    for (const preset of presets) {
      for (const kind of ['theirs', 'mine'] as const) {
        expect(
          bubbleTextContrast(preset.id, 'light', kind),
          `${preset.id} light ${kind} text`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('keeps dark bubble text at 4.5:1 on every mood', () => {
    for (const preset of presets) {
      for (const kind of ['theirs', 'mine'] as const) {
        expect(
          bubbleTextContrast(preset.id, 'dark', kind),
          `${preset.id} dark ${kind} text`
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('paints frosted bubbles with the composer frost, lip, and no glass border', () => {
    const theirs = ruleDecls('.messages-bubble');
    const mine = ruleDecls('.messages-bubble.is-mine');
    expect(theirs.border === '0' || theirs.border === undefined).toBe(true);
    expect(theirs['border-radius']).toBe('1.05rem');
    expect(theirs.padding).toBe('0.48rem 0.7rem');
    expect(theirs['max-width']).toBe('78%');
    expect(theirs.background).toBe('rgb(var(--bg-rgb) / 0.72)');
    expect(theirs.background).not.toContain('--mood-accent');
    expect(theirs['backdrop-filter']).toBe('blur(20px) saturate(1.3)');
    expect(theirs['backdrop-filter']).not.toContain('-webkit-');
    expect(css).not.toMatch(
      /\.messages-bubble[^{]*\{[^}]*-webkit-backdrop-filter/
    );
    expect(theirs['box-shadow']).toBe(
      'inset 0 1px 0 rgb(var(--fg-rgb) / 0.12)'
    );
    expect(theirs['box-shadow']).not.toContain('--os-chrome-elev-shadow');
    expect(theirs['box-shadow']).not.toContain('--mood-accent');
    expect(mine.background).toContain('rgb(var(--bg-rgb) / 0.72)');
    expect(mine.background).toContain('78%');
    expect(mine.background).toContain('16%');
    expect(mine.background).toContain(
      'var(--signal-endorse, var(--mood-accent-chrome, var(--mood-accent)))'
    );
    expect(mine['box-shadow']).toContain('inset 0 1px 0');
    expect(mine['box-shadow']).toContain('--signal-endorse');
    expect(mine['box-shadow']).not.toContain(
      '--mood-accent-chrome, var(--mood-accent)) 14%'
    );
    expect(mine.background).not.toContain('84%');
    expect(mine.background).not.toContain('var(--glass-surface-solid');
    expect(css).not.toContain(":root[data-theme='light'] .messages-bubble");
    const light = bubbleDecls('light', 'mine').background ?? '';
    const dark = bubbleDecls('dark', 'mine').background ?? '';
    expect(endorsePercent(light)).toBe(16);
    expect(endorsePercent(dark)).toBe(16);
  });

  it('sticks a frosted day pill below the thread header', () => {
    const rule = ruleDecls('.messages-day-rule.is-stuck');
    const day = ruleDecls('.messages-day');
    expect(rule.position).toBe('sticky');
    expect(rule.top).toBe('0');
    expect(rule.transform).toBe(
      'translateY(var(--messages-day-stick-shift, 0px))'
    );
    expect(rule.height).toBeUndefined();
    expect(ruleDecls('.messages-day-rule').position).toBeUndefined();
    expect(day['border-radius']).toBe('999px');
    expect(day['font-size']).toBe('var(--os-stamp-size)');
    expect(day.background).toContain('rgb(var(--bg-rgb) / 0.72)');
    expect(day['backdrop-filter']).toBe('blur(20px) saturate(1.3)');
    expect(day['box-shadow']).toContain('inset 0 1px 0');
  });

  it('drops bubble and day blur under reduced transparency and keeps the lip', () => {
    const reduced = css.slice(
      css.indexOf('@media (prefers-reduced-transparency: reduce)')
    );
    expect(reduced).toContain('backdrop-filter: none');
    expect(reduced).toContain(
      'background: var(--glass-surface-solid, rgb(var(--bg-rgb) / 0.94))'
    );
    expect(reduced).toContain('.messages-bubble.is-mine');
    expect(reduced).toContain(
      'var(--signal-endorse, var(--mood-accent-chrome, var(--mood-accent))) 16%'
    );
    expect(ruleDecls('.messages-bubble')['box-shadow']).toContain(
      'inset 0 1px 0'
    );
    expect(ruleDecls('.messages-day')['box-shadow']).toContain('inset 0 1px 0');
  });

  it('clears 4.5:1 on journal, gold, terminal, and autumn bubbles', () => {
    for (const id of WORST) {
      for (const mode of ['light', 'dark'] as const) {
        for (const kind of ['theirs', 'mine'] as const) {
          expect(
            bubbleTextContrast(id, mode, kind),
            `${id} ${mode} ${kind}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('clears 4.5:1 for red ink on light mood washes', () => {
    const error = ruleDecls('.messages-backup-error').color;
    for (const preset of presets) {
      const page = moodBackground(preset.id, 'light');
      const ink = textInk(error, 'light', page);
      expect(ink, `${preset.id} backup error ink`).not.toBeNull();
      expect(
        contrast(ink ?? page, page),
        `${preset.id} backup error`
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('replaces --os-focus-ring with a 3:1 ring on DM controls', () => {
    expect(css).not.toMatch(/var\(--os-focus-ring\)(?![\w-])/);
    const selectors = rules.flatMap((rule) =>
      rule.selectors.map((selector) => selector.replace(/\s+/g, ' ').trim())
    );
    for (const name of [
      '.messages-devices .os-surface-row:focus-visible',
      '.messages-devices .os-sheet-actions.os-sheet-actions--borderless .os-sheet-action:focus-visible',
      '.messages-backup .os-surface-row:focus-visible',
      '.messages-backup .os-sheet-actions.os-sheet-actions--borderless .os-sheet-action:focus-visible',
      '.messages-backup textarea:focus-visible',
      '.messages-backup input:focus-visible',
      'a.os-chrome-subject.messages-thread-subject:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-hashtag:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-mention:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-ticker:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-link:focus-visible',
      '.messages-send-retry:focus-visible',
      '.messages-private-info:focus-visible',
      '.messages-bubble-reply:focus-visible',
      'button.messages-bubble-quote:focus-visible',
      '.messages-reaction-pick:focus-visible',
    ]) {
      expect(selectors).toContain(name);
    }
    for (const preset of presets) {
      for (const mode of ['light', 'dark'] as const) {
        const page = moodBackground(preset.id, mode);
        const ring = focusRingColor(mode, page);
        expect(
          contrast(ring, page),
          `${preset.id} ${mode} focus on page`
        ).toBeGreaterThanOrEqual(3);
        for (const kind of ['theirs', 'mine'] as const) {
          const bubble = resolveBackground(
            bubbleDecls(mode, kind).background,
            mode,
            preset.id
          );
          expect(
            contrast(focusRingColor(mode, bubble), bubble),
            `${preset.id} ${mode} ${kind} focus on bubble`
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it('keeps a footer scroll margin on focusable bubbles', () => {
    const bubbleFocus = rules.find((rule) =>
      rule.selectors.some(
        (selector) =>
          selector.includes('.messages-bubble') &&
          selector.includes(':focus-visible')
      )
    );
    expect(bubbleFocus?.body ?? '').toMatch(/scroll-margin-bottom\s*:/);
    expect((bubbleFocus?.body ?? '').replace(/\s+/g, ' ')).toContain(
      '--messages-composer-height'
    );
  });

  it('keeps the reply arrow and a one-line quote', () => {
    const reply = ruleDecls('.messages-bubble-reply');
    const preview = ruleDecls('.messages-bubble-quote-preview');
    const quote = ruleDecls('.messages-bubble-quote');
    expect(reply.width).toBe('var(--os-icon-hit, 3.25rem)');
    expect(reply.height).toBe('var(--os-icon-hit, 3.25rem)');
    expect(reply.background).toBe('transparent');
    expect(css).toContain(
      'left: calc(100% + var(--os-media-copy-gap, 0.55rem))'
    );
    expect(css).toContain(
      'right: calc(100% + var(--os-media-copy-gap, 0.55rem))'
    );
    expect(quote.background).toBe('transparent');
    expect(quote['border-left']).toBeUndefined();
    expect(preview['white-space']).toBe('nowrap');
    expect(preview['text-overflow']).toBe('ellipsis');
    expect(css).not.toMatch(/\.messages-bubble-react(?:\s|,|\{|:)/);
    expect(css).not.toContain('.messages-bubble-row:focus-within');
    expect(css).toContain('.messages-bubble:focus .messages-bubble-reply');
    expect(ruleDecls('.messages-reaction-picks')['flex-wrap']).toBe('wrap');
    expect(ruleDecls('.messages-reaction-block')['margin-bottom']).toBe(
      'var(--os-gutter)'
    );
    const pick = ruleDecls('.messages-reaction-pick');
    expect(pick.display).toBe('inline-flex');
    expect(pick['align-items']).toBe('center');
    expect(pick['justify-content']).toBe('center');
    expect(pick.padding).toBe('0');
    expect(ruleDecls('.messages-reaction-pick:hover').background).toBe(
      'var(--os-surface-fill-hover, rgb(var(--fg-rgb) / 0.06))'
    );
    expect(ruleDecls('.messages-reaction-pick.is-mine').background).toBe(
      'rgb(var(--fg-rgb) / 0.08)'
    );
    expect(ruleDecls('.messages-reaction-more')['grid-template-rows']).toBe(
      '0fr'
    );
    expect(
      ruleDecls('.messages-reaction-more.is-open')['grid-template-rows']
    ).toBe('1fr');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.messages-reaction-more,[\s\S]*?transition: none;/
    );
  });

  it('keeps reply rows from stretching edge to edge', () => {
    expect(ruleDecls('.messages-bubble-row')['width']).toBe('100%');
    expect(ruleDecls('.messages-bubble-row > .messages-bubble')['width']).toBe(
      'fit-content'
    );
    expect(
      ruleDecls('.messages-bubble-row > .messages-bubble')['max-width']
    ).toBe('78%');
    const threadPad = (
      ruleDecls('.messages-thread')['padding-bottom'] ?? ''
    ).replace(/\s+/g, ' ');
    expect(threadPad).toContain('--messages-composer-height');
  });

  it('keeps a hanging reaction clear of the bubble time', () => {
    expect(
      ruleDecls('.messages-bubble:has(.messages-bubble-reactions)')[
        'padding-bottom'
      ]
    ).toBe('calc(var(--os-gutter) + var(--os-gutter) / 2)');
    expect(ruleDecls('.messages-bubble-reaction')['min-height']).toBe('1.5rem');
  });

  it('gives the thread subject a 24px target', () => {
    const subject = ruleDecls('a.messages-thread-subject');
    expect(subject['min-height'] ?? '').toContain(
      'var(--os-app-screen-nav-row-height'
    );
    expect(subject['min-width'] ?? '').toContain('var(--os-avatar-nav');
  });

  it('underlines rich chips in protocol green ink', () => {
    for (const selector of [
      '.messages-bubble .messages-bubble-text a.os-hashtag',
      '.messages-bubble .messages-bubble-text a.os-mention',
      '.messages-bubble .messages-bubble-text a.os-ticker',
      '.messages-bubble .messages-bubble-text a.os-link',
    ]) {
      const paint = ruleDecls(selector);
      expect(paint.color).toContain('var(--protocol-green-ink');
      expect(paint.color).not.toContain('--signal-reputation');
      expect(paint['text-decoration-line']).toBe('underline');
      expect(paint['background-color']).toContain('var(--glass-surface-solid');
    }
  });

  function surfaceOn(mode: Mode, under: Rgba): Rgba {
    return opaque(THEME[mode].surface, under);
  }

  it('keeps chip ink at 4.5:1 on every mood bubble', () => {
    const protocol = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        '../../../../onsocial-ui/protocol.css'
      ),
      'utf8'
    );
    const green = protocol.match(/--protocol-green:\s*(#[0-9a-f]{6})/i)?.[1];
    const lightInk = protocol.match(
      /--protocol-green-ink:\s*(#[0-9a-f]{6})/i
    )?.[1];
    if (!green || !lightInk) throw new Error('missing protocol green ink');
    const ink = {
      light: parseColor(lightInk),
      dark: parseColor(green),
    };
    for (const preset of presets) {
      for (const mode of ['light', 'dark'] as const) {
        for (const kind of ['theirs', 'mine'] as const) {
          const bubble = resolveBackground(
            bubbleDecls(mode, kind).background,
            mode,
            preset.id
          );
          const background = surfaceOn(mode, bubble);
          expect(
            contrast(ink[mode], background),
            `${preset.id} ${mode} ${kind} chip`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('gives the failed-send retry a shared hit target and 4.5:1 ink', () => {
    const retry = ruleDecls('.messages-send-retry');
    expect(retry['min-width']).toBe('var(--os-icon-hit, 3.25rem)');
    expect(retry['min-height']).toBe('var(--os-icon-hit, 3.25rem)');
    expect(retry.color).toContain('var(--protocol-red-ink)');
    expect(retry.background).toContain('var(--glass-surface-solid');
    for (const preset of presets) {
      for (const mode of ['light', 'dark'] as const) {
        for (const kind of ['theirs', 'mine'] as const) {
          const bubble = resolveBackground(
            bubbleDecls(mode, kind).background,
            mode,
            preset.id
          );
          const background = surfaceOn(mode, bubble);
          const color = textInk(retry.color, mode, background);
          expect(color, `${preset.id} ${mode} ${kind} retry`).not.toBeNull();
          expect(
            contrast(color ?? background, background),
            `${preset.id} ${mode} ${kind} retry`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    }
  });

  it('paints the unread pip with protocol green ink and no name', () => {
    const pip = ruleDecls('.messages-unread-pip');
    expect(pip.background).toContain('var(--protocol-green-ink');
    expect(pip).not.toHaveProperty('aria-label');
  });
});
