import { describe, expect, it } from 'vitest';
import { COMPOSE_CRAFT_FAN_MODES } from '@/components/os/compose-craft-fan';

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
