/**
 * Proposals keep-dock overlay open flag — summon dock conceals the page-drawer
 * chevron so it cannot open the drawer over Proposals (z-order conflict).
 */

let open = false;
const listeners = new Set<() => void>();

export function setDaoProposalsOverlayOpen(next: boolean): void {
  if (open === next) return;
  open = next;
  if (typeof document !== 'undefined') {
    if (next) {
      document.documentElement.dataset.daoProposalsOpen = '';
    } else {
      delete document.documentElement.dataset.daoProposalsOpen;
    }
  }
  for (const listener of listeners) listener();
}

export function getDaoProposalsOverlayOpen(): boolean {
  return open;
}

export function subscribeDaoProposalsOverlayOpen(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
