/** Matches portfolio summon dock CSS tuck in globals.css (~16324). */
export function portfolioDockCssTuckActive(doc: Document): boolean {
  if (doc.querySelector('.os-launcher-root')) {
    return true;
  }
  // near-connect mounts a display:none popup for every background wallet call.
  if (doc.querySelector(".hot-connector-popup:not([style*='display: none'])")) {
    return true;
  }
  if (doc.querySelector('.glass-sheet-root:not([data-keep-dock="true"])')) {
    return true;
  }
  if (
    doc.querySelector(
      '[data-os-slide-over="true"]:not([data-keep-dock="true"])'
    )
  ) {
    return true;
  }
  if (
    doc.querySelector(
      '.os-slide-over[data-viewport="true"]:not([data-keep-dock="true"])'
    )
  ) {
    return true;
  }
  return false;
}

/**
 * Clears scroll-hidden dock state once no CSS-tucking overlay remains.
 * Only call from sheet `onClosed` (or an overlay tuck→clear edge) — not on
 * every DOM mutation while the page drawer (keepDock) feed scrolls.
 */
export function schedulePortfolioDockRevealIfClear(reveal: () => void): void {
  if (typeof document === 'undefined') {
    return;
  }
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      if (!portfolioDockCssTuckActive(document)) {
        reveal();
      }
    });
  });
}

/** True when a CSS-tucking overlay just left (not keepDock page drawer). */
export function portfolioDockTuckCleared(
  wasTucked: boolean,
  doc: Document
): boolean {
  const tucked = portfolioDockCssTuckActive(doc);
  return wasTucked && !tucked;
}
