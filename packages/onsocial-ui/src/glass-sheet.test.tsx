/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  GLASS_SHEET_PEEK_RATIO,
  GlassSheet,
  SheetBackButton,
  SheetCloseButton,
  SheetHeader,
  sheetPresenceCloseShouldFinish,
  sheetPresenceInitialState,
  sheetPresenceNeedsSwapReveal,
  hugEnterNeedsArming,
  hugEnterShouldArm,
  isTopmostVisibleGlassSheet,
  slideOverCoversGlassSheet,
  nextHugEnterStableSample,
  resolveGlassPortalNode,
  latchGlassPortalTarget,
  glassSheetNeedsPortalTarget,
  glassSheetShouldProbeHost,
  portalHostShouldYield,
  GLASS_SHEET_MEDIA_FACE_LIFT,
  resolveBackdropEnterStyle,
  resolveBackdropPresentation,
  resolveGlassSheetZIndex,
  resolvePanelPresentation,
  resolveSheetCoverProgress,
  resolveSheetOffsetPx,
  resolveSheetPeekOffsetPx,
  pageTransitionScrimActive,
  sheetBackdropCoverProgress,
} from './glass-sheet.js';

const here = dirname(fileURLToPath(import.meta.url));

describe('GlassSheet', () => {
  it('exports sheet primitives', () => {
    expect(typeof GlassSheet).toBe('function');
    expect(typeof SheetHeader).toBe('function');
    expect(typeof SheetBackButton).toBe('function');
    expect(typeof SheetCloseButton).toBe('function');
    expect(GLASS_SHEET_PEEK_RATIO).toBe(0.62);
  });

  it('does not treat a parked place sheet as overlay top (no focus trap)', () => {
    const source = readFileSync(join(here, 'glass-sheet.tsx'), 'utf8');
    expect(source).toContain('const parkedPlace = Boolean(');
    expect(source).toContain(
      'const overlayTop = overlayActive && overlay.top && !parkedPlace'
    );
  });

  it('skips phone overflow freeze when lockScroll is false (parked place hop)', () => {
    const source = readFileSync(join(here, 'glass-sheet.tsx'), 'utf8');
    expect(source).toContain('useScrollLock(open && lockScroll && !band)');
    expect(source).toContain('useKeyboardDrawerFrame(');
    expect(source).toContain("open && lockScroll && sizing !== 'band'");
  });

  it('holds the portal until after hydration so an SSR-open sheet matches', () => {
    const source = readFileSync(join(here, 'glass-sheet.tsx'), 'utf8');
    expect(source).toContain('if (!body) {');
    expect(source).toContain('setBody(document.body)');
  });
});

describe('sheet presence close', () => {
  it('mounts already open for post-card menus', () => {
    expect(
      sheetPresenceInitialState({ open: true, presentation: 'enter' })
    ).toEqual({ mounted: true, visible: false });
    expect(
      sheetPresenceInitialState({ open: true, presentation: 'swap' })
    ).toEqual({ mounted: true, visible: true });
    expect(
      sheetPresenceInitialState({ open: true, presentation: 'appear' })
    ).toEqual({ mounted: true, visible: true });
    expect(
      sheetPresenceInitialState({ open: false, presentation: 'enter' })
    ).toEqual({ mounted: false, visible: false });
  });

  it('does not finish while the sheet is opening', () => {
    expect(
      sheetPresenceCloseShouldFinish({
        open: true,
        mounted: true,
        visible: false,
      })
    ).toBe(false);
  });

  it('finishes only after a close has been requested', () => {
    expect(
      sheetPresenceCloseShouldFinish({
        open: false,
        mounted: true,
        visible: false,
      })
    ).toBe(true);
    expect(
      sheetPresenceCloseShouldFinish({
        open: false,
        mounted: false,
        visible: false,
      })
    ).toBe(false);
  });

  it('reveals a swap or appear that was claimed after the open render', () => {
    expect(
      sheetPresenceNeedsSwapReveal({
        open: true,
        presentation: 'swap',
        visible: false,
      })
    ).toBe(true);
    expect(
      sheetPresenceNeedsSwapReveal({
        open: true,
        presentation: 'appear',
        visible: false,
      })
    ).toBe(true);
    expect(
      sheetPresenceNeedsSwapReveal({
        open: true,
        presentation: 'enter',
        visible: false,
      })
    ).toBe(false);
    expect(
      sheetPresenceNeedsSwapReveal({
        open: true,
        presentation: 'swap',
        visible: true,
      })
    ).toBe(false);
  });
});

describe('hug enter', () => {
  it('arms only for hug enter/appear presentations', () => {
    expect(hugEnterNeedsArming('hug', 'enter')).toBe(true);
    expect(hugEnterNeedsArming('hug', 'appear')).toBe(true);
    expect(hugEnterNeedsArming('hug', 'swap')).toBe(false);
    expect(hugEnterNeedsArming('full', 'enter')).toBe(false);
  });

  it('arms after consecutive equal height samples', () => {
    const first = nextHugEnterStableSample(
      { lastHeightPx: 0, matches: 0 },
      480
    );
    expect(first.armed).toBe(false);
    const second = nextHugEnterStableSample(first.state, 480);
    expect(second.armed).toBe(true);
    expect(second.state.lastHeightPx).toBe(480);
  });

  it('slides in once the arming wait has run long enough', () => {
    expect(hugEnterShouldArm(false, 79)).toBe(false);
    expect(hugEnterShouldArm(false, 80)).toBe(true);
    expect(hugEnterShouldArm(true, 0)).toBe(true);
  });

  it('resets when height changes mid-settle', () => {
    const first = nextHugEnterStableSample(
      { lastHeightPx: 0, matches: 0 },
      520
    );
    const changed = nextHugEnterStableSample(first.state, 480);
    expect(changed.armed).toBe(false);
    expect(changed.state.matches).toBe(1);
    const settled = nextHugEnterStableSample(changed.state, 480);
    expect(settled.armed).toBe(true);
  });
});

describe('resolveGlassSheetZIndex', () => {
  it('keeps a sheet that opened with no media face on its own band', () => {
    expect(resolveGlassSheetZIndex(60, false)).toBe(60);
  });

  it('lifts a sheet that opened while a media face was already up', () => {
    expect(resolveGlassSheetZIndex(60, true)).toBe(
      60 + GLASS_SHEET_MEDIA_FACE_LIFT
    );
    expect(resolveGlassSheetZIndex(50, true)).toBe(130);
  });
});

describe('resolveSheetCoverProgress', () => {
  it('maps offset to 0–1 cover progress', () => {
    expect(resolveSheetCoverProgress(0, 720)).toBe(0);
    expect(resolveSheetCoverProgress(360, 720)).toBe(0.5);
    expect(resolveSheetCoverProgress(720, 720)).toBe(1);
    expect(resolveSheetCoverProgress(900, 720)).toBe(1);
  });

  it('returns 0 when panel height is unknown', () => {
    expect(resolveSheetCoverProgress(120, 0)).toBe(0);
  });
});

describe('resolveSheetPeekOffsetPx', () => {
  it('returns 0 when content fits within the peek window', () => {
    expect(resolveSheetPeekOffsetPx(320, 0.46, 800)).toBe(0);
  });

  it('offsets tall content to reveal a peek window', () => {
    expect(resolveSheetPeekOffsetPx(720, 0.62, 800)).toBe(224);
  });
});

describe('resolveSheetOffsetPx', () => {
  it('uses drag position when dragging', () => {
    expect(
      resolveSheetOffsetPx(180, 'full', 720, GLASS_SHEET_PEEK_RATIO, false, 800)
    ).toBe(180);
  });

  it('uses drag position on desktop while dragging', () => {
    expect(
      resolveSheetOffsetPx(180, 'full', 720, GLASS_SHEET_PEEK_RATIO, true, 800)
    ).toBe(180);
  });

  it('returns 0 on desktop and at full detent', () => {
    expect(
      resolveSheetOffsetPx(null, 'full', 720, GLASS_SHEET_PEEK_RATIO, true, 800)
    ).toBe(0);
    expect(
      resolveSheetOffsetPx(
        null,
        'full',
        720,
        GLASS_SHEET_PEEK_RATIO,
        false,
        800
      )
    ).toBe(0);
  });

  it('skips peek offset when content is shorter than the peek window', () => {
    expect(resolveSheetOffsetPx(null, 'peek', 320, 0.46, false, 800)).toBe(0);
  });
});

describe('sheetBackdropCoverProgress', () => {
  it('stays presented while an incoming replace waits on enter frames', () => {
    expect(
      sheetBackdropCoverProgress({
        visible: false,
        coverProgressWhenVisible: 0,
        keepsColumnDim: true,
      })
    ).toBe(0);
  });

  it('clears the scrim when invisible and not in a replace handoff', () => {
    expect(
      sheetBackdropCoverProgress({
        visible: false,
        coverProgressWhenVisible: 0,
        keepsColumnDim: false,
      })
    ).toBe(1);
  });
});

describe('pageTransitionScrimActive', () => {
  it('dims under opaque pages while appear is running', () => {
    expect(
      pageTransitionScrimActive({
        opaquePage: true,
        presentation: 'appear',
        visible: true,
        enterAnimationDone: false,
      })
    ).toBe(true);
  });

  it('drops the scrim once the page has finished appearing', () => {
    expect(
      pageTransitionScrimActive({
        opaquePage: true,
        presentation: 'appear',
        visible: true,
        enterAnimationDone: true,
      })
    ).toBe(false);
  });

  it('does not scrim glass portfolio pages', () => {
    expect(
      pageTransitionScrimActive({
        opaquePage: false,
        presentation: 'appear',
        visible: true,
        enterAnimationDone: false,
      })
    ).toBe(false);
  });
});

describe('resolveBackdropEnterStyle', () => {
  const presented = { opacity: 1, filter: 'blur(16px) saturate(1.12)' };
  const transition = 'opacity 320ms linear';

  it('keeps the page clear while a hug drawer is still arming', () => {
    expect(
      resolveBackdropEnterStyle({
        holdScrim: true,
        showEnterAnimation: false,
        presented,
        transition,
      })
    ).toEqual({ opacity: 0, filter: 'blur(0px)', transition: 'none' });
  });

  it('drops the leaving drawer scrim so a second blur does not stack', () => {
    expect(
      resolveBackdropEnterStyle({
        holdScrim: false,
        handoffScrim: true,
        suppressScrim: true,
        showEnterAnimation: false,
        presented,
        transition,
      })
    ).toEqual({ opacity: 0, filter: 'blur(0px)', transition: 'none' });
  });

  it('keeps the dim during a drawer replace handoff', () => {
    expect(
      resolveBackdropEnterStyle({
        holdScrim: true,
        handoffScrim: true,
        showEnterAnimation: false,
        presented,
        transition,
      })
    ).toEqual({
      opacity: presented.opacity,
      filter: presented.filter,
      transition: 'none',
    });
  });

  it('lets the enter animation fade the scrim once', () => {
    expect(
      resolveBackdropEnterStyle({
        holdScrim: false,
        showEnterAnimation: true,
        presented,
        transition,
      })
    ).toEqual({ filter: presented.filter });
  });

  it('follows the presented scrim after the animation', () => {
    expect(
      resolveBackdropEnterStyle({
        holdScrim: false,
        showEnterAnimation: false,
        presented: { opacity: 0.5, filter: 'blur(8px)' },
        transition,
      })
    ).toEqual({
      opacity: 0.5,
      filter: 'blur(8px)',
      transition,
    });
  });
});

describe('resolveBackdropPresentation', () => {
  it('is strongest when fully presented (dim + blur under the sheet)', () => {
    const presented = resolveBackdropPresentation(0);
    expect(presented.opacity).toBe(1);
    expect(presented.filter).toContain('blur(16px)');
    expect(presented.filter).toContain('saturate(');
  });

  it('clears when fully covered down', () => {
    const dismissed = resolveBackdropPresentation(1);
    expect(dismissed.opacity).toBe(0);
    expect(dismissed.filter).toBe('blur(0px)');
  });

  it('interpolates mid drag opacity and blur', () => {
    const mid = resolveBackdropPresentation(0.5);
    expect(mid.opacity).toBe(0.5);
    expect(mid.filter).toContain('blur(8px)');
  });

  it('stays dim-only when reduced transparency is preferred', () => {
    const presented = resolveBackdropPresentation(0, {
      reduceTransparency: true,
    });
    expect(presented.opacity).toBe(1);
    expect(presented.filter).toBe('blur(0px)');
  });
});

describe('resolveGlassPortalNode', () => {
  const registered = {} as HTMLElement;
  const probed = {} as HTMLElement;
  const body = {} as HTMLElement;

  it('keeps a live registered card', () => {
    expect(
      resolveGlassPortalNode({
        registered,
        probed,
        body,
        yieldRegistered: false,
      })
    ).toBe(registered);
  });

  it('leaves a feed card that sits under the front screen', () => {
    expect(
      resolveGlassPortalNode({
        registered,
        probed,
        body,
        yieldRegistered: true,
      })
    ).toBe(probed);
  });

  it('uses the document when a caller asks for no card', () => {
    expect(
      resolveGlassPortalNode({
        explicit: null,
        registered,
        probed,
        body,
        yieldRegistered: false,
      })
    ).toBe(body);
  });
});

describe('glass sheet portal probe gating', () => {
  const registered = {} as HTMLElement;

  it('needs a portal while open or finishing close', () => {
    expect(glassSheetNeedsPortalTarget({ open: true, mounted: false })).toBe(
      true
    );
    expect(glassSheetNeedsPortalTarget({ open: false, mounted: true })).toBe(
      true
    );
    expect(glassSheetNeedsPortalTarget({ open: false, mounted: false })).toBe(
      false
    );
  });

  it('yields a covered feed host without a deep document query', () => {
    const covered = document.createElement('div');
    covered.setAttribute('data-feed-session', 'covered');
    const host = document.createElement('div');
    covered.appendChild(host);
    expect(portalHostShouldYield(host)).toBe(true);

    const live = document.createElement('div');
    live.setAttribute('data-feed-session', 'live');
    const liveHost = document.createElement('div');
    live.appendChild(liveHost);
    expect(portalHostShouldYield(liveHost)).toBe(false);

    const front = document.createElement('div');
    front.className = 'feed-session-front';
    document.body.appendChild(front);
    expect(portalHostShouldYield(liveHost)).toBe(true);
    front.remove();
  });

  it('does not probe idle closed sheets or explicit portals', () => {
    expect(
      glassSheetShouldProbeHost({
        active: false,
        registered: null,
        yieldRegistered: false,
      })
    ).toBe(false);
    expect(
      glassSheetShouldProbeHost({
        active: true,
        explicit: null,
        registered: null,
        yieldRegistered: false,
      })
    ).toBe(false);
    expect(
      glassSheetShouldProbeHost({
        active: true,
        registered,
        yieldRegistered: false,
      })
    ).toBe(false);
  });

  it('probes only when the registered host is missing or must yield', () => {
    expect(
      glassSheetShouldProbeHost({
        active: true,
        registered: null,
        yieldRegistered: false,
      })
    ).toBe(true);
    expect(
      glassSheetShouldProbeHost({
        active: true,
        registered,
        yieldRegistered: true,
      })
    ).toBe(true);
  });
});

describe('resolvePanelPresentation', () => {
  it('keeps panel frost at full presentation', () => {
    expect(resolvePanelPresentation(0, 'os')).toContain('blur(12px)');
  });

  it('eases panel frost while dragging down', () => {
    expect(resolvePanelPresentation(0.5, 'os')).toContain('blur(6px)');
  });

  it('skips panel blur when reduced transparency is preferred', () => {
    expect(
      resolvePanelPresentation(0, 'os', undefined, {
        reduceTransparency: true,
      })
    ).toBe('blur(0px)');
  });
});

describe('latchGlassPortalTarget', () => {
  it('keeps an open sheet on the host it already painted into', () => {
    const first = document.createElement('div');
    const next = document.createElement('div');
    document.body.append(first, next);
    expect(
      latchGlassPortalTarget({
        active: true,
        latched: first,
        resolved: next,
      })
    ).toBe(first);
    first.remove();
    expect(
      latchGlassPortalTarget({
        active: true,
        latched: first,
        resolved: next,
      })
    ).toBe(next);
    expect(
      latchGlassPortalTarget({
        active: false,
        latched: next,
        resolved: next,
      })
    ).toBeNull();
  });
});

describe('isTopmostVisibleGlassSheet', () => {
  function sheetRoot(z: number, className = 'is-visible'): HTMLElement {
    const root = document.createElement('div');
    root.className = `glass-sheet-root ${className}`.trim();
    root.style.zIndex = String(z);
    document.body.append(root);
    return root;
  }

  it('hands Escape to a sheet still entering above the open one', () => {
    const under = sheetRoot(60);
    const entering = sheetRoot(61, '');
    expect(isTopmostVisibleGlassSheet(entering)).toBe(true);
    expect(isTopmostVisibleGlassSheet(under)).toBe(false);
    under.remove();
    entering.remove();
  });

  it('skips a sheet that is leaving', () => {
    const under = sheetRoot(60);
    const leaving = sheetRoot(61);
    leaving.setAttribute('data-sheet-leaving', 'true');
    expect(isTopmostVisibleGlassSheet(under)).toBe(true);
    under.remove();
    leaving.remove();
  });

  it('leaves Escape to a slide-over painted above the sheet', () => {
    const under = sheetRoot(50);
    const face = document.createElement('div');
    face.setAttribute('data-os-slide-over', 'true');
    face.style.zIndex = '110';
    document.body.append(face);
    expect(slideOverCoversGlassSheet(under)).toBe(true);
    face.classList.add('is-yielded');
    expect(slideOverCoversGlassSheet(under)).toBe(false);
    face.classList.remove('is-yielded');
    under.style.zIndex = '130';
    expect(slideOverCoversGlassSheet(under)).toBe(false);
    face.remove();
    under.remove();
  });
});
