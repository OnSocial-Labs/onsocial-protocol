import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMPOSE_CRAFT_FAN_MODES } from '@/components/os/compose-craft-fan';

const fan = readFileSync(join(__dirname, 'compose-craft-fan.tsx'), 'utf8');
const writeDock = readFileSync(join(__dirname, 'os-write-dock.tsx'), 'utf8');

describe('COMPOSE_CRAFT_FAN_MODES', () => {
  it('keeps Tighten beside Stars on both placements', () => {
    expect(COMPOSE_CRAFT_FAN_MODES.dock).toEqual([
      'tighten',
      'sharpen',
      'clarify',
    ]);
    expect(COMPOSE_CRAFT_FAN_MODES.composer).toEqual([
      'clarify',
      'sharpen',
      'tighten',
    ]);
  });
});

describe('craft fan keyboard hold', () => {
  it('prevents default on chip pointerdown so the field keeps focus', () => {
    expect(fan).toContain('onPointerDown={(event) => event.preventDefault()}');
  });

  it('treats the Stars wrap (fan chips included) as compose chrome on empty reply dismiss', () => {
    expect(writeDock).toContain(
      "target.closest('.portfolio-summon-tighten-wrap')"
    );
    expect(writeDock).not.toContain(
      "target.closest('.portfolio-summon-tighten')"
    );
  });

  it('keeps the write field enabled while craft is pending', () => {
    expect(writeDock).toContain(
      'const fieldLocked = disabled || pending || accessPending;'
    );
    expect(writeDock).not.toMatch(
      /fieldLocked = disabled \|\| pending \|\| accessPending \|\| tightenBusy/
    );
  });
});
