export type ReviewAnchor = { left: number; width: number; bottom: number; boundaryTop: number };

export function reviewPosition(anchor: ReviewAnchor, viewportHeight: number) {
  const width = Math.min(anchor.width, 600);
  return {
    left: anchor.left + (anchor.width - width) / 2,
    bottom: viewportHeight - anchor.bottom,
    width,
    maxHeight: Math.max(0, Math.min(520, anchor.bottom - anchor.boundaryTop - 16)),
  };
}
