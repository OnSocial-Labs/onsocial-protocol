import { useLayoutEffect, type RefObject } from 'react';

const DOCK_LAYER_VARS = [
  '--os-thread-dock-z',
  '--os-keep-dock-face-z',
] as const;
type DockLayerVar = (typeof DOCK_LAYER_VARS)[number];

const values: Partial<Record<DockLayerVar, string>> = {};

function apply(dock: HTMLElement, name: DockLayerVar) {
  const value = values[name];
  if (value == null) dock.style.removeProperty(name);
  else if (dock.style.getPropertyValue(name) !== value) {
    dock.style.setProperty(name, value);
  }
}

/** Set on the dock itself, so a new layer value does not restyle the page. */
export function publishDockLayer(name: DockLayerVar, value: string | null) {
  if (value == null) delete values[name];
  else values[name] = value;
  document
    .querySelectorAll<HTMLElement>('.portfolio-summon-dock')
    .forEach((dock) => apply(dock, name));
}

export function readDockLayer(name: DockLayerVar): string | undefined {
  return values[name];
}

/** A dock mounted while a layer is open picks up the live values. */
export function useDockLayer(ref: RefObject<HTMLElement | null>, key: unknown) {
  useLayoutEffect(() => {
    const dock = ref.current;
    if (!dock) return;
    for (const name of DOCK_LAYER_VARS) {
      if (values[name] != null) apply(dock, name);
    }
  }, [key, ref]);
}
