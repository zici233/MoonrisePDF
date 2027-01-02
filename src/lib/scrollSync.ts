/**
 * Smoothly aligns a target element's viewport top edge to a reference viewport Y coordinate
 * inside a scrollable container, reporting whether the exact target line was reachable
 * (or clamped by scrollTop === 0 / maxScroll).
 */
export function alignElementToAnchorY(
  container: HTMLElement,
  elementTopClientY: number,
  anchorTop: number
): {
  clampedScroll: number;
  actualTop: number;
  reachedAnchor: boolean;
} {
  const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
  const desiredScroll = container.scrollTop + (elementTopClientY - anchorTop);
  const clampedScroll = Math.max(0, Math.min(maxScroll, desiredScroll));
  const actualTop = elementTopClientY - (clampedScroll - container.scrollTop);

  if (Math.abs(clampedScroll - container.scrollTop) > 1) {
    container.scrollTo({ top: clampedScroll, behavior: "smooth" });
  }

  return {
    clampedScroll,
    actualTop,
    reachedAnchor: Math.abs(actualTop - anchorTop) <= 12,
  };
}
