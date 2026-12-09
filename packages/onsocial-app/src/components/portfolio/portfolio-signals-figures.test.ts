import { describe, expect, it } from 'vitest';
import { faceSignalFigureClassName } from '@/components/portfolio/portfolio-signals';
import { formatFaceReputation } from '@/lib/profile-display';

describe('faceSignalFigureClassName', () => {
  it('keeps digits in fixed seats; decimal and group marks hug', () => {
    expect(faceSignalFigureClassName('8')).toBe('signal-figure');
    expect(faceSignalFigureClassName('.')).toBe('signal-figure is-dot');
    expect(faceSignalFigureClassName(',')).toBe('signal-figure is-sep');
    expect(faceSignalFigureClassName(' ')).toBe('signal-figure is-sep');
  });

  it('lays out 1000+ locale marks without digit seats for seps', () => {
    const text = formatFaceReputation(12500);
    const classes = Array.from(text).map(faceSignalFigureClassName);
    expect(classes.some((c) => c === 'signal-figure')).toBe(true);
    if (text.includes(',')) {
      expect(classes).toContain('signal-figure is-sep');
    }
    expect(classes.every((c) => c.startsWith('signal-figure'))).toBe(true);
  });
});
