import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createDeferredChunk } from '@/lib/deferred-chunk';

const source = (path: string) =>
  readFileSync(join(__dirname, '..', path), 'utf8');

describe('deferred chunks', () => {
  it('loads once and tells waiting screens', async () => {
    const Panel = () => null;
    const importer = vi.fn(async () => Panel);
    const chunk = createDeferredChunk(importer);
    const listener = vi.fn();
    chunk.subscribe(listener);
    expect(chunk.loaded()).toBeNull();
    await Promise.all([chunk.load(), chunk.load()]);
    expect(importer).toHaveBeenCalledTimes(1);
    expect(chunk.loaded()).toBe(Panel);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('retries after a failed load', async () => {
    const Panel = () => null;
    const importer = vi
      .fn<() => Promise<typeof Panel>>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(Panel);
    const chunk = createDeferredChunk(importer);
    await expect(chunk.load()).rejects.toThrow('offline');
    await expect(chunk.load()).resolves.toBe(Panel);
  });

  it('keeps the Account screens and rich-text editor out of the first bundle', () => {
    const account = source('contexts/app-account-sheet-context.tsx');
    expect(account).not.toContain('@/components/wallet/app-account-sheet');
    expect(account).toContain('useDeferredChunk(');
    const editor = source('components/wallet/profile-bio-rich-textarea.tsx');
    expect(editor).not.toMatch(/import \{[^}]*OsRichTextField/);
    expect(editor).toContain('useDeferredChunk(richTextFieldChunk, !failed');
    expect(source('../../onsocial-ui/src/index.ts')).toContain(
      "export type { OsRichTextTool } from './os-rich-text-field.js';"
    );
    expect(source('features/home/home-feed.tsx')).toContain(
      'warmAccountChunks()'
    );
  });
});
