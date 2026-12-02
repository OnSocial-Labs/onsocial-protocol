import { describe, expect, it } from 'vitest';
import { OrbitSeatEnterGate } from '@/components/panels/network-orbit-seat-enter';

describe('OrbitSeatEnterGate', () => {
  it('lets the first subject seats enter, then quiets further mounts', () => {
    const gate = new OrbitSeatEnterGate();
    expect(gate.takeEntering('a')).toBe(true);
    expect(gate.takeEntering('b')).toBe(true);
    gate.markPainted();
    expect(gate.takeEntering('c')).toBe(false);
  });

  it('keeps the cold decision across a Strict-style remount', () => {
    const gate = new OrbitSeatEnterGate();
    expect(gate.takeEntering('a')).toBe(true);
    gate.markPainted();
    expect(gate.takeEntering('a')).toBe(true);
  });

  it('ignores reconcile until something has painted', () => {
    const gate = new OrbitSeatEnterGate();
    gate.beginReconcile();
    expect(gate.takeEntering('a')).toBe(true);
    gate.markPainted();
    gate.beginReconcile();
    expect(gate.takeEntering('b')).toBe(false);
  });

  it('quiets re-shown ids after reconcile', () => {
    const gate = new OrbitSeatEnterGate();
    expect(gate.takeEntering('a')).toBe(true);
    gate.markPainted();
    gate.beginReconcile();
    expect(gate.takeEntering('a')).toBe(false);
  });

  it('opens enter again for a new subject', () => {
    const gate = new OrbitSeatEnterGate();
    expect(gate.takeEntering('a')).toBe(true);
    gate.markPainted();
    expect(gate.takeEntering('b')).toBe(false);
    gate.beginSubject();
    expect(gate.takeEntering('a')).toBe(true);
    gate.beginReconcile();
    expect(gate.takeEntering('c')).toBe(true);
    gate.markPainted();
    expect(gate.takeEntering('d')).toBe(false);
  });
});
