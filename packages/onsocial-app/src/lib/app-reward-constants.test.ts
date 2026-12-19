import { describe, expect, it } from 'vitest';
import {
  APP_SOCIAL_EMPTY_HINT,
  APP_SOCIAL_HELP_SUMMARY,
} from '@/lib/app-reward-constants';

describe('SOCIAL wallet copy', () => {
  it('tells an empty wallet the same earn and collect rules as How SOCIAL works', () => {
    expect(APP_SOCIAL_EMPTY_HINT).toMatch(/daily check-in/i);
    expect(APP_SOCIAL_EMPTY_HINT).toMatch(/Collect at 1/i);
    expect(APP_SOCIAL_HELP_SUMMARY).toMatch(/daily check-in/i);
    expect(APP_SOCIAL_HELP_SUMMARY).toMatch(/collect at 1 SOCIAL/i);
  });
});
