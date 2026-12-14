/** The least room a tooltip keeps from the viewport edges when neither side of the pointer fits it. */
export const TIP_MARGIN = 8;

/**
 * Where a tooltip of this border-box width starts: right of the pointer, else left of it. On a narrow screen
 * neither side may have room, so it is kept inside the viewport instead, even if it then covers the pointer.
 */
export function tipLeft(x: number, width: number, viewportWidth: number): number {
  const right = x + 18;
  if (right + width <= viewportWidth) return right;
  const left = x - width - 12;
  if (left >= 0) return left;
  return Math.max(TIP_MARGIN, Math.min(right, viewportWidth - width - TIP_MARGIN));
}
