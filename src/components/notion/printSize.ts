/** The tallest a framed picture is drawn, in CSS pixels (26rem). */
export const PRINT_MAX_HEIGHT = 26 * 16;

/**
 * The width a sized image block is drawn at, before the column caps it:
 * half its pixel width (sources are 2x), and never taller than 26rem. The
 * width is fixed and the height follows, so a cap never squashes it.
 */
export function printWidth(width: number, height: number): number {
  return Math.round(Math.min(width / 2, PRINT_MAX_HEIGHT * (width / height)));
}
