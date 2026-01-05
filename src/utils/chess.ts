export interface GridCoordinates {
  col: number; // 0-7 (File index)
  row: number; // 0-7 (Rank index, 0 is top)
}

/**
 * Converts an algebraic square string (e.g., "e4") into 0-7 grid coordinates
 * accounting for board orientation.
 */
export function getSquareCoordinates(square: string, isFlipped: boolean): GridCoordinates | null {
  const files = 'abcdefgh';
  const fIdx = files.indexOf(square[0]);
  const rIdx = parseInt(square[1], 10);

  if (fIdx === -1 || isNaN(rIdx) || rIdx < 1 || rIdx > 8) return null;

  let col = 0;
  let row = 0;

  if (isFlipped) {
    // If flipped (Black at bottom):
    // File 'a' (index 0) is on the right (visual col 7)
    // Rank 1 is at the top (visual row 0)
    col = 7 - fIdx;
    row = rIdx - 1;
  } else {
    // Standard (White at bottom):
    // File 'a' (index 0) is on the left (visual col 0)
    // Rank 8 is at the top (visual row 0)
    col = fIdx;
    row = 8 - rIdx;
  }

  return { col, row };
}

/**
 * Converts 0-7 grid coordinates into an algebraic square string (e.g., "e4")
 * accounting for board orientation.
 */
export function getAlgebraicSquare(col: number, row: number, isFlipped: boolean): string | null {
  if (col < 0 || col > 7 || row < 0 || row > 7) return null;

  const files = 'abcdefgh';
  let fIdx = 0;
  let rIdx = 0;

  if (isFlipped) {
    fIdx = 7 - col;
    rIdx = row + 1;
  } else {
    fIdx = col;
    rIdx = 8 - row;
  }

  return files[fIdx] + rIdx;
}
