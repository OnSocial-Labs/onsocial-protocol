import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const form = readFileSync(join(__dirname, 'scarce-list-form.tsx'), 'utf8');

describe('ScarceListForm consumer from-post commerce', () => {
  it('is Drop-only — no Market lazy listing path', () => {
    expect(form).not.toContain('List on Market');
    expect(form).not.toContain('fromPost.list');
    expect(form).not.toContain('Edition type');
    expect(form).not.toContain('commerceMode');
    expect(form).not.toContain('Attach Drop');
    expect(form).not.toContain('attachCollectionId');
    expect(form).toContain('Create Drop');
    expect(form).toContain('fromPost.createDrop');
  });
});