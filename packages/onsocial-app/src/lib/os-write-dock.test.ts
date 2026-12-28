import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
  replyWriteFieldUp,
  writeDockCanSend,
  bindWriteDockDraftViewer,
  writeDockDraftKey,
  writeDockInputHeightPx,
  writeDockInputLineHeightPx,
  writeDockInputMaxLines,
  writeDockIsThoughtEnlarge,
  writeDockReplyPreview,
  writeDockReplySpokenName,
  swallowFollowingPointerClick,
  writeDockShouldClearReplyOnDismiss,
  writeDockShouldClearReplyOnFeedScroll,
  writeDockShouldSendOnEnter,
  writeDockFooterOpen,
  writeDockShowCompactBarTools,
  writeDockShowExpand,
  writeDockShowMedia,
  writeDockShowSend,
} from '@/lib/os-write-dock';

const here = dirname(fileURLToPath(import.meta.url));
const writeDockSource = readFileSync(
  join(here, '../components/os/os-write-dock.tsx'),
  'utf8'
);
const globalsCss = readFileSync(join(here, '../app/globals.css'), 'utf8');
const mediaDismissCss = readFileSync(
  join(here, '../../../onsocial-ui/profile-editor-media.css'),
  'utf8'
);

describe('os write dock helpers', () => {
  it('enables send when there is text or media', () => {
    expect(writeDockCanSend('', 0)).toBe(false);
    expect(writeDockCanSend('   ', 0)).toBe(false);
    expect(writeDockCanSend('hi', 0)).toBe(true);
    expect(writeDockCanSend('', 1)).toBe(true);
    expect(writeDockCanSend('hi', 1, true)).toBe(false);
  });

  it('counts stored size for posts and characters for messages', () => {
    const wide = '你'.repeat(2000);
    expect(writeDockCanSend(wide, 0)).toBe(false);
    expect(writeDockCanSend(wide, 0, false, true)).toBe(true);
  });

  it('shows send only when there is something to send or a send is pending', () => {
    expect(writeDockShowSend(false)).toBe(false);
    expect(writeDockShowSend(true)).toBe(true);
    expect(writeDockShowSend(false, true)).toBe(true);
  });

  it('shows expand in the footer once the compose session opens', () => {
    expect(writeDockShowExpand(true, false)).toBe(false);
    expect(writeDockShowExpand(true, true)).toBe(true);
    expect(writeDockShowExpand(false, true)).toBe(false);
  });

  it('shows media in the footer once the compose session opens', () => {
    expect(writeDockShowMedia(false)).toBe(false);
    expect(writeDockShowMedia(true)).toBe(true);
  });

  it('opens footer tools for keyboard or draft, not a sticky empty session', () => {
    const idle = {
      hasContent: false,
      hasError: false,
      pending: false,
      keyboardOpen: false,
    };
    expect(writeDockFooterOpen(idle)).toBe(false);
    expect(writeDockFooterOpen({ ...idle, keyboardOpen: true })).toBe(true);
    expect(writeDockFooterOpen({ ...idle, hasContent: true })).toBe(true);
    expect(writeDockFooterOpen({ ...idle, hasError: true })).toBe(true);
    expect(writeDockFooterOpen({ ...idle, pending: true })).toBe(true);
    /* Empty + keys down folds — media|expand return to the one-line bar. */
    expect(
      writeDockShowCompactBarTools(
        writeDockFooterOpen({ ...idle, keyboardOpen: false, hasContent: false })
      )
    ).toBe(true);
  });

  it('shows compact bar tools only while the footer is closed', () => {
    expect(writeDockShowCompactBarTools(false)).toBe(true);
    expect(writeDockShowCompactBarTools(true)).toBe(false);
  });

  it('does not send on Enter during SSR', () => {
    expect(writeDockShouldSendOnEnter()).toBe(false);
  });

  it('clears an empty reply on dismiss, and keeps a draft', () => {
    expect(writeDockShouldClearReplyOnDismiss({ text: '', fileCount: 0 })).toBe(
      true
    );
    expect(
      writeDockShouldClearReplyOnDismiss({ text: '   ', fileCount: 0 })
    ).toBe(true);
    expect(
      writeDockShouldClearReplyOnDismiss({ text: 'hi', fileCount: 0 })
    ).toBe(false);
    expect(writeDockShouldClearReplyOnDismiss({ text: '', fileCount: 1 })).toBe(
      false
    );
    expect(
      writeDockShouldClearReplyOnDismiss({
        text: '',
        fileCount: 0,
        pending: true,
      })
    ).toBe(false);
    expect(
      writeDockShouldClearReplyOnDismiss({
        text: '',
        fileCount: 0,
        hasError: true,
      })
    ).toBe(false);
    expect(
      writeDockShouldClearReplyOnDismiss({
        text: '',
        fileCount: 0,
        focusInsideDock: true,
      })
    ).toBe(false);
  });

  it('clears an empty reply on feed scroll even when the field stays focused', () => {
    expect(
      writeDockShouldClearReplyOnFeedScroll({ text: '', fileCount: 0 })
    ).toBe(true);
    expect(
      writeDockShouldClearReplyOnFeedScroll({ text: 'draft', fileCount: 0 })
    ).toBe(false);
  });

  it('names a nested reply or falls back', () => {
    expect(WRITE_DOCK_ADD_REPLY_PLACEHOLDER).toBe('Add a reply…');
    expect(writeDockReplySpokenName('alice.testnet')).toBe('Alice');
    expect(writeDockReplySpokenName('alice.testnet', 'Night')).toBe('Night');
    expect(writeDockReplySpokenName('alice.testnet', 'alice.testnet')).toBe(
      'Alice'
    );
  });

  it('keeps reply-field chrome up when retarget probe keeps the chip', () => {
    expect(replyWriteFieldUp(null)).toBe(false);
    expect(
      replyWriteFieldUp({
        accessPending: true,
        placeholder: WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
      })
    ).toBe(false);
    expect(
      replyWriteFieldUp({
        accessPending: true,
        above: { type: 'chip' },
        onClearReply: () => {},
        placeholder: WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
      })
    ).toBe(true);
    expect(
      replyWriteFieldUp({
        accessPending: false,
        onClearReply: () => {},
        placeholder: WRITE_DOCK_ADD_REPLY_PLACEHOLDER,
      })
    ).toBe(true);
  });

  it('previews the answered post as one truncated line', () => {
    expect(writeDockReplyPreview('')).toBe('');
    expect(writeDockReplyPreview('   ')).toBe('');
    expect(writeDockReplyPreview('plain words')).toBe('plain words');
    expect(
      writeDockReplyPreview(JSON.stringify({ text: 'that drop was unreal' }))
    ).toBe('that drop was unreal');
    expect(writeDockReplyPreview('line one\n\nline two')).toBe(
      'line one line two'
    );
    expect(
      writeDockReplyPreview(
        JSON.stringify({
          v: 1,
          text: 'secret ending',
          contentWarning: 'Spoilers',
        }),
        96,
        true
      )
    ).toBe('Spoilers');
    expect(
      writeDockReplyPreview(
        JSON.stringify({ v: 1, text: 'nsfw body', nsfw: true }),
        96,
        true
      )
    ).toBe('Sensitive content');
    const long = writeDockReplyPreview('x'.repeat(140));
    expect(long.endsWith('…')).toBe(true);
    expect(long.length).toBeLessThanOrEqual(97);
  });

  it('cancels the click that follows a reply-close press, then steps aside', () => {
    const handlers = new Map<string, (event: Event) => void>();
    const target = {
      addEventListener: (type: string, fn: (event: Event) => void) => {
        handlers.set(type, fn);
      },
      removeEventListener: (type: string) => {
        handlers.delete(type);
      },
    };
    swallowFollowingPointerClick(target as unknown as EventTarget);

    const click = new Event('click', { cancelable: true });
    const stop = vi.spyOn(click, 'stopPropagation');
    handlers.get('click')!(click);
    expect(click.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalledOnce();
    expect(handlers.has('click')).toBe(false);
  });

  it('lets the next press through after the reply close', () => {
    const handlers = new Map<string, (event: Event) => void>();
    const target = {
      addEventListener: (type: string, fn: (event: Event) => void) => {
        handlers.set(type, fn);
      },
      removeEventListener: (type: string) => {
        handlers.delete(type);
      },
    };
    swallowFollowingPointerClick(target as unknown as EventTarget);
    handlers.get('pointerdown')!(new Event('pointerdown'));
    expect(handlers.has('click')).toBe(false);
  });

  it('namespaces draft keys by surface', () => {
    expect(writeDockDraftKey('post', 'a/1')).toBe('post:a/1');
    expect(writeDockDraftKey('dm', 'alice.near')).toBe('dm:alice.near');
  });

  it('namespaces draft keys by the bound viewer', () => {
    bindWriteDockDraftViewer('alice.near');
    expect(writeDockDraftKey('post', 'a/1')).toBe('post:a/1:alice.near');
    expect(writeDockDraftKey('dm', 'bob.near')).toBe('dm:bob.near:alice.near');
    bindWriteDockDraftViewer(null);
  });

  it('treats thought enlarge as the viewer medium, not listen or read', () => {
    expect(writeDockIsThoughtEnlarge(true, 'viewer')).toBe(true);
    expect(writeDockIsThoughtEnlarge(true, 'audio')).toBe(false);
    expect(writeDockIsThoughtEnlarge(true, 'writing')).toBe(false);
    expect(writeDockIsThoughtEnlarge(false, 'viewer')).toBe(false);
  });

  it('snaps compose height to full lines', () => {
    const line = writeDockInputLineHeightPx(16);
    expect(line).toBe(24);
    expect(writeDockInputMaxLines(false)).toBe(4);
    expect(writeDockInputMaxLines(true)).toBe(3);
    expect(writeDockInputHeightPx(line, 4)).toBe(line);
    expect(writeDockInputHeightPx(line * 2.1, 4)).toBe(line * 3);
    expect(writeDockInputHeightPx(line * 5, 3)).toBe(line * 3);
  });

  it('uses the shared media dismiss chip on attach previews', () => {
    expect(writeDockSource).toContain('OsMediaDismiss');
    expect(writeDockSource).toContain('Remove attached media');
    expect(writeDockSource).not.toContain('os-write-dock-preview-remove');
    expect(globalsCss).not.toMatch(/\.os-write-dock-preview-remove\b/);
    expect(globalsCss).toMatch(
      /\.os-write-dock-preview \{[\s\S]*?position: relative;/
    );
    expect(mediaDismissCss).toMatch(
      /\.os-media-dismiss::after \{[\s\S]*?inset: -0\.6rem;/
    );
  });

  it('folds the footer from keyboard or draft only — no sticky empty session', () => {
    expect(writeDockSource).not.toContain('composeExpanded');
    expect(writeDockSource).not.toContain('collapseComposeSessionIfEmpty');
    expect(writeDockSource).toContain('writeDockFooterOpen({');
    expect(writeDockSource).toContain('keyboardOpen');
    expect(writeDockSource).toContain('showCompactBarTools');
  });

  it('overlays craft under Replying like main; seats in above-shell without it', () => {
    expect(writeDockSource).toContain(
      'const aboveOpen = Boolean(above || chromeError || craftPending)'
    );
    expect(writeDockSource).toContain('craftPending && !above');
    expect(writeDockSource).toContain('craftPending && above');
    expect(writeDockSource).toContain(
      'os-write-dock-craft-status os-write-dock-craft-status--overlay'
    );
    const overlay = globalsCss.match(
      /\.os-write-dock-craft-status--overlay \{[^}]+\}/
    )?.[0];
    expect(overlay).toBeTruthy();
    expect(overlay).toContain('position: absolute');
    expect(overlay).toContain('bottom: calc(100% + 0.05rem)');
    const inBand = globalsCss.match(
      /\.os-write-dock-craft-status \{[^}]+\}/
    )?.[0];
    expect(inBand).toBeTruthy();
    expect(inBand).not.toContain('position: absolute');
  });
});
