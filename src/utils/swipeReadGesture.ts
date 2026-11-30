export type SwipeAxis = 'pending' | 'horizontal' | 'vertical';

export const SWIPE_LOCK_HORIZONTAL_PX = 12;
export const SWIPE_LOCK_VERTICAL_PX = 10;
export const SWIPE_TRIGGER_THRESHOLD_PX = 72;
export const SWIPE_MAX_OFFSET_PX = 108;

/**
 * Determines whether a touch drag should lock into horizontal swipe-to-toggle-read
 * or yield cleanly to native vertical scrolling.
 */
export function resolveSwipeAxis(
  dx: number,
  dy: number,
  currentAxis: SwipeAxis
): SwipeAxis {
  if (currentAxis !== 'pending') {
    return currentAxis;
  }

  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (absY >= SWIPE_LOCK_VERTICAL_PX && absY >= absX) {
    return 'vertical';
  }
  if (absX >= SWIPE_LOCK_HORIZONTAL_PX && absX > absY * 1.2) {
    return 'horizontal';
  }
  return 'pending';
}

/**
 * Maps raw horizontal touch delta to a bounded visual offset with gentle
 * rubber-band resistance past the action trigger threshold.
 */
export function clampSwipeOffset(dx: number): number {
  const sign = dx < 0 ? -1 : 1;
  const absX = Math.abs(dx);

  if (absX <= SWIPE_TRIGGER_THRESHOLD_PX) {
    return dx;
  }

  const extra = (absX - SWIPE_TRIGGER_THRESHOLD_PX) * 0.35;
  const bounded = Math.min(SWIPE_MAX_OFFSET_PX, SWIPE_TRIGGER_THRESHOLD_PX + extra);
  return sign * Math.round(bounded);
}

/**
 * Returns true when a completed horizontal swipe crossed the commit threshold.
 */
export function shouldCommitSwipeRead(offsetX: number, axis: SwipeAxis): boolean {
  return axis === 'horizontal' && Math.abs(offsetX) >= SWIPE_TRIGGER_THRESHOLD_PX;
}
