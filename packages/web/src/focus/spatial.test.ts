import { describe, expect, it } from 'vitest';
import { pickNext, type Box } from './spatial';

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
});

describe('pickNext', () => {
  // A wide field above a row of two buttons.
  const field = box(0, 0, 400, 50);
  const primary = box(0, 80, 120, 50);
  const quiet = box(140, 80, 160, 50);

  it('moves down from a wide field to the first button of the row', () => {
    expect(pickNext(field, [primary, quiet], 'down')).toBe(0);
  });
  it('moves sideways within a row and not to the field above', () => {
    expect(pickNext(primary, [field, quiet], 'right')).toBe(1);
    expect(pickNext(quiet, [field, primary], 'right')).toBe(-1);
    expect(pickNext(quiet, [field, primary], 'left')).toBe(1);
  });
  it('moves up from either button to the field', () => {
    expect(pickNext(quiet, [field, primary], 'up')).toBe(0);
  });
  it('does not jump sideways to something in a different row', () => {
    const farCorner = box(900, -300, 100, 40);
    expect(pickNext(quiet, [field, primary, farCorner], 'right')).toBe(-1);
    expect(pickNext(farCorner, [field, primary, quiet], 'down')).toBe(0);
  });
  it('stays in the same column of a grid', () => {
    const grid = [box(0, 0, 100, 150), box(110, 0, 100, 150), box(0, 160, 100, 150), box(110, 160, 100, 150)];
    expect(pickNext(grid[1] as Box, grid, 'down')).toBe(3);
    expect(pickNext(grid[2] as Box, grid, 'right')).toBe(3);
    expect(pickNext(grid[0] as Box, grid, 'up')).toBe(-1);
  });
});
