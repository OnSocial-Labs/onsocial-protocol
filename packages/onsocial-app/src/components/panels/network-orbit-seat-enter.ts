/**
 * Seat fade-in once per subject paint. Soft-fills (viewer reconcile, search
 * swaps) mount quietly so the cold stagger does not replay.
 */
export class OrbitSeatEnterGate {
  #quiet = false;
  #painted = false;
  /** Stable per seat id while the cold wave is open (Strict remount-safe). */
  #decisions = new Map<string, boolean>();

  /** New center subject — next seats may run the cold enter. */
  beginSubject(): void {
    this.#quiet = false;
    this.#painted = false;
    this.#decisions.clear();
  }

  /**
   * Reconcile over a painted map (viewer ranking, search). Clears prior
   * enter decisions so re-shown ids stay quiet. No-op before first paint
   * so a fast soft-fill cannot skip the cold open.
   */
  beginReconcile(): void {
    if (!this.#painted) return;
    this.#quiet = true;
    this.#decisions.clear();
  }

  /** First seats for this subject are on screen — later mounts stay quiet. */
  markPainted(): void {
    this.#painted = true;
    this.#quiet = true;
  }

  /** Call once when a seat mounts; capture stays with that mount. */
  takeEntering(seatId: string): boolean {
    const prior = this.#decisions.get(seatId);
    if (prior != null) return prior;
    if (this.#quiet) {
      this.#decisions.set(seatId, false);
      return false;
    }
    this.#decisions.set(seatId, true);
    return true;
  }
}
