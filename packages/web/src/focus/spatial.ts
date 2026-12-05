export type Direction = 'up' | 'down' | 'left' | 'right';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/**
 * Picks the box to move to from `from` in `direction`: the nearest one that
 * lies in that direction, strongly preferring boxes in the same row/column.
 * Returns an index into `candidates`, or -1 when there is nowhere to go.
 */
export function pickNext(from: Box, candidates: readonly Box[], direction: Direction): number {
  const horizontal = direction === 'left' || direction === 'right';

  let best = -1;
  let bestScore = Infinity;

  candidates.forEach((box, index) => {
    // Must start beyond the current box's far edge (a little overlap is
    // tolerated so slightly misaligned neighbours still count).
    const slack = horizontal
      ? Math.min(from.right - from.left, box.right - box.left) * 0.25
      : Math.min(from.bottom - from.top, box.bottom - box.top) * 0.25;
    const beyond =
      direction === 'right'
        ? box.left >= from.right - slack
        : direction === 'left'
          ? box.right <= from.left + slack
          : direction === 'down'
            ? box.top >= from.bottom - slack
            : box.bottom <= from.top + slack;
    if (!beyond) return;

    // Distance along the travel axis, edge to edge.
    const along = Math.max(
      0,
      direction === 'right'
        ? box.left - from.right
        : direction === 'left'
          ? from.left - box.right
          : direction === 'down'
            ? box.top - from.bottom
            : from.top - box.bottom,
    );

    // Sideways offset; zero when the boxes overlap on the cross axis.
    const across = horizontal
      ? Math.max(0, box.top - from.bottom, from.top - box.bottom)
      : Math.max(0, box.left - from.right, from.left - box.right);
    // Left/right never jump to a different row: that is how a remote ends up
    // on a far-away control (e.g. from a detail button to Sign out).
    if (horizontal && across > 0) return;

    // Among overlapping boxes prefer the one aligned to the same leading edge,
    // so moving down from a wide field lands on the first button of a row.
    const edgeOffset = horizontal ? Math.abs(box.top - from.top) : Math.abs(box.left - from.left);

    const score = along + across * 4 + edgeOffset * 0.25 + (across > 0 ? 1000 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = index;
    }
  });

  return best;
}
