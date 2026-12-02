// Fitting a picture of a document onto a printed A4 page as large as possible: blank borders trimmed, landscape pages
// turned, very tall ones split. Geometry only; nothing is read from the picture.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How far a colour channel may be from the border's colour and still be blank (paper and JPEG aren't perfectly even). */
const TOLERANCE = 16;
/** Share of a line's pixels that may differ: specks, not content. */
const SPECKS = 0.002;
/** Margin kept around the content, as a share of the longer side. */
const KEEP = 0.012;

/**
 * The part of a picture inside its blank borders, with a small margin. A border is blank while every line from that
 * edge has the colour of the edge's first pixel (white paper, black bars). A picture that is almost all blank is kept whole.
 */
export function contentBox(rgba: ArrayLike<number>, width: number, height: number): Box {
  const whole = { x: 0, y: 0, width, height };
  if (width < 2 || height < 2) return whole;
  const at = (x: number, y: number) => (y * width + x) * 4;
  const close = (i: number, base: number) =>
    Math.abs(rgba[i]! - rgba[base]!) <= TOLERANCE &&
    Math.abs(rgba[i + 1]! - rgba[base + 1]!) <= TOLERANCE &&
    Math.abs(rgba[i + 2]! - rgba[base + 2]!) <= TOLERANCE;
  const blankRow = (y: number, base: number) => {
    let other = 0;
    for (let x = 0; x < width; x++) if (!close(at(x, y), base) && ++other > width * SPECKS) return false;
    return true;
  };
  const blankColumn = (x: number, base: number, top: number, bottom: number) => {
    let other = 0;
    for (let y = top; y <= bottom; y++) if (!close(at(x, y), base) && ++other > (bottom - top + 1) * SPECKS) return false;
    return true;
  };
  let top = 0;
  while (top < height && blankRow(top, at(0, 0))) top++;
  if (top === height) return whole;
  let bottom = height - 1;
  while (bottom > top && blankRow(bottom, at(0, height - 1))) bottom--;
  // Sides are judged only beside the content, so black bars above don't hide white margins.
  let left = 0;
  while (left < width && blankColumn(left, at(0, top), top, bottom)) left++;
  let right = width - 1;
  while (right > left && blankColumn(right, at(width - 1, top), top, bottom)) right--;
  if (left >= right) return whole;
  // A margin of paper is kept, never an edge of a dark bar.
  const margin = Math.round(Math.max(width, height) * KEEP);
  const keep = (base: number) => (rgba[base]! + rgba[base + 1]! + rgba[base + 2]! > 384 ? margin : 0);
  const x = Math.max(0, left - keep(at(0, top)));
  const y = Math.max(0, top - keep(at(0, 0)));
  const box = {
    x,
    y,
    width: Math.min(width, right + keep(at(width - 1, top)) + 1) - x,
    height: Math.min(height, bottom + keep(at(0, height - 1)) + 1) - y,
  };
  // Almost nothing on it: more likely a faint page than a tiny drawing worth blowing up.
  return box.width < width * 0.2 || box.height < height * 0.1 ? whole : box;
}

/** Millimetres available to a picture on the report's A4 page, under its heading. */
export const PAGE_WIDTH_MM = 186;
export const PAGE_HEIGHT_MM = 236;
/** Split pages repeat this much, so nothing is lost at the cut. */
const OVERLAP_MM = 8;
const MAX_PIECES = 4;

export interface PageFit {
  /** Turned a quarter left, so a landscape page fills the sheet. */
  turn: boolean;
  /** Parts of the (turned) picture from top to bottom, as shares of its height, one per sheet. */
  pieces: { from: number; to: number }[];
  /** Printed width of every piece. */
  widthMm: number;
}

/** How a picture of this size is printed. */
export function fitPage(width: number, height: number): PageFit {
  const turn = width / height > 1.25;
  const ratio = turn ? width / height : height / width;
  const tall = PAGE_WIDTH_MM * ratio;
  // A little too tall: smaller on one sheet beats a sliver on a second one.
  if (tall <= PAGE_HEIGHT_MM * 1.3) return { turn, pieces: [{ from: 0, to: 1 }], widthMm: Math.min(PAGE_WIDTH_MM, PAGE_HEIGHT_MM / ratio) };
  const n = Math.min(MAX_PIECES, Math.ceil((tall - OVERLAP_MM) / (PAGE_HEIGHT_MM - OVERLAP_MM)));
  // The most that fits on n sheets; taller than that and all of it is made narrower.
  const room = n * PAGE_HEIGHT_MM - (n - 1) * OVERLAP_MM;
  const scale = Math.min(1, room / tall);
  const total = tall * scale;
  const each = (total + (n - 1) * OVERLAP_MM) / n;
  return {
    turn,
    pieces: Array.from({ length: n }, (_, i) => ({
      from: (i * (each - OVERLAP_MM)) / total,
      to: Math.min(1, (i * (each - OVERLAP_MM) + each) / total),
    })),
    widthMm: PAGE_WIDTH_MM * scale,
  };
}
