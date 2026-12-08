/**
 * Wrap a slide index into the valid range for a carousel.
 * Handles negative steps (previous) and arbitrarily large jumps safely.
 */
export function wrapSlideIndex(index: number, length: number): number {
  if (!Number.isFinite(index) || !Number.isFinite(length)) return 0;
  const size = Math.floor(length);
  if (size <= 0) return 0;
  return ((Math.trunc(index) % size) + size) % size;
}

/** Step a slide index forward or backward, wrapping at both ends. */
export function stepSlideIndex(index: number, length: number, delta: number): number {
  return wrapSlideIndex(index + (Number.isFinite(delta) ? Math.trunc(delta) : 0), length);
}
