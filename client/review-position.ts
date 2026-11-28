export type ReviewAnchor = { left: number; width: number; top: number; boundaryTop: number };

export function reviewPosition(anchor: ReviewAnchor, viewportHeight: number) {
  const width = Math.min(anchor.width, 600);
  return {
    left: anchor.left + (anchor.width - width) / 2,
    bottom: viewportHeight - anchor.top + 16,
    width,
    maxHeight: Math.min(520, anchor.top - anchor.boundaryTop - 32),
  };
}
