/** Measure the active tab and move the sliding thumb under it. */
export function positionSlidingTabThumb(
  thumb: HTMLElement,
  target: HTMLElement
): void {
  thumb.style.width = `${target.offsetWidth}px`;
  thumb.style.height = `${target.offsetHeight}px`;
  thumb.style.transform = `translate3d(${target.offsetLeft}px, ${target.offsetTop}px, 0)`;
}

/** Interpolate thumb position between two tabs (post reach pager). */
export function positionSlidingTabThumbLerp(
  thumb: HTMLElement,
  first: HTMLElement,
  second: HTMLElement,
  progress: number
): void {
  const t = Math.min(1, Math.max(0, progress));
  const left = first.offsetLeft + (second.offsetLeft - first.offsetLeft) * t;
  const width = first.offsetWidth + (second.offsetWidth - first.offsetWidth) * t;
  thumb.style.width = `${width}px`;
  thumb.style.height = `${first.offsetHeight}px`;
  thumb.style.transform = `translate3d(${left}px, ${first.offsetTop}px, 0)`;
}