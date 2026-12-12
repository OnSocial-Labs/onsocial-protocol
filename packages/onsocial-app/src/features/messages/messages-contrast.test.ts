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

function bubbleDecls(mode: Mode, kind: BubbleKind): Record<string, string> {
  const merged = { ...ruleDecls('.messages-bubble') };
  if (kind === 'mine') {
    Object.assign(merged, ruleDecls('.messages-bubble.is-mine'));
  }
  if (mode === 'light') {
    Object.assign(
      merged,
      ruleDecls(":root[data-theme='light'] .messages-bubble")
    );
    if (kind === 'mine') {
      Object.assign(
        merged,
        ruleDecls(":root[data-theme='light'] .messages-bubble.is-mine")
      );
    }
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
  const match = value.match(
    /var\(--signal-endorse\s*,\s*var\(--protocol-gold\)\)\s*([\d.]+)\s*%/
  );
  return match ? Number(match[1]) : null;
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
  const endorse = endorsePercent(flattened);
  if (endorse !== null) {
    const mixed = mix(
      endorseSignal(moodId, mode),
      endorse / 100,
      theme.surface
    );
    return opaque(mixed, page);
  }
  const fgMix = fgMixPercent(flattened);
  if (fgMix !== null) {
    const mixed = mix(theme.fg, fgMix / 100, theme.surface);
    return opaque(mixed, page);
  }
  if (
    flattened.includes('var(--surface-solid)') ||
    flattened.includes('var(--glass-surface-solid)')
  ) {
    return opaque(theme.surface, page);
  }
  return opaque(theme.surface, page);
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

function bubbleFillContrast(
  moodId: PageMoodId,
  mode: Mode,
  kind: BubbleKind
): number {
  const paint = bubbleDecls(mode, kind);
  const background = resolveBackground(paint.background, mode, moodId);
  return contrast(background, moodBackground(moodId, mode));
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

  it('keeps muted stamps and the media download ink', () => {
    expect(ruleDecls('.messages-bubble time').color).toBe(
      'var(--os-surface-muted-strong)'
    );
    expect(ruleDecls('.messages-device-badge').color).toBe(
      'var(--os-surface-muted-strong)'
    );
    const download = ruleDecls('.messages-media-download');
    expect(download.color).toBe('var(--protocol-blue-ink)');
    expect(download['min-height']).toBe('24px');
  });

  it('gives light bubbles a visible fill and 4.5:1 text on every mood', () => {
    for (const preset of presets) {
      for (const kind of ['theirs', 'mine'] as const) {
        expect(
          bubbleTextContrast(preset.id, 'light', kind),
          `${preset.id} light ${kind} text`
        ).toBeGreaterThanOrEqual(4.5);
      }
      const fill = bubbleFillContrast(preset.id, 'light', 'theirs');
      expect(fill, `${preset.id} light theirs fill`).toBeGreaterThan(1.04);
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

  it('caps mine bubbles at an 8% light and 16% dark endorse tint', () => {
    const light = bubbleDecls('light', 'mine').background ?? '';
    const dark = bubbleDecls('dark', 'mine').background ?? '';
    const lightPercent = endorsePercent(light);
    const darkPercent = endorsePercent(dark);
    expect(lightPercent).not.toBeNull();
    expect(darkPercent).not.toBeNull();
    expect(lightPercent ?? 0).toBeGreaterThan(0);
    expect(lightPercent ?? 0).toBeLessThanOrEqual(8);
    expect(darkPercent ?? 0).toBeGreaterThan(0);
    expect(darkPercent ?? 0).toBeLessThanOrEqual(16);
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
      '.messages-composer .glass-sheet-icon-action:focus-visible',
      '.messages-composer .messages-composer-send:focus-visible',
      '.messages-composer-block .os-media-dismiss:focus-visible',
      '.messages-composer textarea.messages-composer-input:focus-visible',
      '.messages-devices .os-surface-row:focus-visible',
      '.messages-devices .os-sheet-actions.os-sheet-actions--borderless .os-sheet-action:focus-visible',
      '.messages-backup .os-surface-row:focus-visible',
      '.messages-backup .os-sheet-actions.os-sheet-actions--borderless .os-sheet-action:focus-visible',
      '.messages-backup textarea:focus-visible',
      '.messages-backup input:focus-visible',
      'a.os-chrome-subject.messages-thread-subject:focus-visible',
      '.messages-media-download:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-hashtag:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-mention:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-ticker:focus-visible',
      '.messages-bubble .messages-bubble-text a.os-link:focus-visible',
      '.messages-send-retry:focus-visible',
      '.messages-private-info:focus-visible',
    ]) {
      expect(selectors).toContain(name);
    }
    const composerRing = rules.find((rule) =>
      rule.selectors.some(
        (selector) =>
          selector.includes('.messages-composer') &&
          selector.includes(':focus-visible')
      )
    );
    expect(composerRing?.body ?? '').toContain(
      'var(--os-surface-emphasis, var(--fg))'
    );
    expect(composerRing?.body ?? '').not.toContain('protocol-blue-ink');
    expect(composerRing?.body ?? '').toMatch(/outline-offset:\s*2px/);
    const armed = ruleDecls('.messages-composer-send:not(:disabled)');
    expect(armed.background).toBe('rgb(var(--fg-rgb))');
    expect(armed.color).toBe('var(--bg)');
    expect(ruleDecls('.messages-composer-send')['min-width'] ?? '').toContain(
      'var(--os-control-primary'
    );
    expect(ruleDecls('.messages-composer-send')['border-radius']).toBe('999px');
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
    expect(bubbleFocus?.body ?? '').toContain('var(--portfolio-dock-clearance');
    expect(bubbleFocus?.body ?? '').toContain('var(--messages-composer-height');
    expect(bubbleFocus?.body ?? '').toContain('var(--os-screen-footer-band');
  });

  it('keeps the composer opaque and bubbles from stretching edge to edge', () => {
    expect(ruleDecls('.messages-bubble')['max-width']).toBe('min(85%, 28rem)');
    const block = ruleDecls('.messages-composer-block');
    expect(block.background).toBe(
      'var(--glass-surface-solid, var(--surface-solid))'
    );
    expect(block['padding-inline']).toBe('var(--os-gutter)');
    expect(block['padding-block']).toBe('var(--os-gutter)');
    expect(block['border-top'] ?? '').toContain('rgb(var(--fg-rgb)');
    const threadPad = ruleDecls('.messages-thread')['padding-bottom'] ?? '';
    expect(threadPad).toContain('var(--portfolio-dock-clearance');
    expect(threadPad).toContain('var(--messages-composer-height');
    expect(threadPad).toContain('var(--os-screen-footer-band');
    expect(ruleDecls('.messages-composer')['box-sizing']).toBe('border-box');
    expect(ruleDecls('.messages-attach-preview')['padding-inline']).toBe(
      'var(--os-gutter)'
    );
    expect(ruleDecls('.messages-composer-block').gap).toBe('var(--os-gutter)');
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

  it('gives the failed-send retry a 24px target and 4.5:1 ink', () => {
    const retry = ruleDecls('.messages-send-retry');
    expect(retry['min-width']).toBe('24px');
    expect(retry['min-height']).toBe('24px');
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
