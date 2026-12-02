import { contentBox, fitPage, PAGE_HEIGHT_MM, PAGE_WIDTH_MM } from "@bt/shared/core/pageFit";
import { describe, expect, it } from "vitest";

/** A picture from rows of characters: "." white, "#" black, "o" orange. */
function picture(width: number, height: number, colour: (x: number, y: number) => [number, number, number]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colour(x, y);
      data.set([r, g, b, 255], (y * width + x) * 4);
    }
  return data;
}
const white: [number, number, number] = [255, 255, 255];
const black: [number, number, number] = [0, 0, 0];

describe("blank borders", () => {
  it("are trimmed to the content with a small margin", () => {
    const d = picture(100, 200, (x, y) => (x >= 20 && x < 80 && y >= 50 && y < 150 ? black : white));
    // 1.2 % of 200 px is 2 px.
    expect(contentBox(d, 100, 200)).toEqual({ x: 18, y: 48, width: 64, height: 104 });
  });
  it("can be black bars around a white page, and slightly uneven paper", () => {
    const d = picture(100, 300, (x, y) => (y < 60 || y >= 240 ? black : y > 100 && y < 200 && x > 10 && x < 90 ? black : [250 + (x % 5), 252, 250]));
    const box = contentBox(d, 100, 300);
    expect([box.y, box.height]).toEqual([60, 180]);
    expect(box.width).toBeLessThan(100);
  });
  it("leave a photo without even borders, a blank page and a nearly blank page as they are", () => {
    const noisy = picture(60, 60, (x, y) => [(x * 37) % 255, (y * 91) % 255, 128]);
    expect(contentBox(noisy, 60, 60)).toEqual({ x: 0, y: 0, width: 60, height: 60 });
    expect(
      contentBox(
        picture(50, 50, () => white),
        50,
        50,
      ),
    ).toEqual({ x: 0, y: 0, width: 50, height: 50 });
    const dot = picture(1000, 1000, (x, y) => (x > 400 && x < 420 && y > 400 && y < 420 ? black : white));
    expect(contentBox(dot, 1000, 1000)).toEqual({ x: 0, y: 0, width: 1000, height: 1000 });
    expect(
      contentBox(
        picture(1, 1, () => white),
        1,
        1,
      ),
    ).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });
});

describe("fitting an A4 page", () => {
  it("fills the width, or the height of a page a little taller", () => {
    expect(fitPage(1000, 1000)).toEqual({ turn: false, pieces: [{ from: 0, to: 1 }], widthMm: PAGE_WIDTH_MM });
    const a4 = fitPage(210, 297);
    expect(a4.pieces).toHaveLength(1);
    expect(a4.widthMm).toBeCloseTo(PAGE_HEIGHT_MM / (297 / 210), 5);
  });
  it("turns a landscape page, so it prints larger", () => {
    const f = fitPage(297, 210);
    expect(f.turn).toBe(true);
    expect(f.pieces).toHaveLength(1);
    // Its long side is now as tall as the sheet allows.
    expect((f.widthMm * 297) / 210).toBeCloseTo(PAGE_HEIGHT_MM, 5);
    expect(fitPage(120, 100).turn).toBe(false);
  });
  it("splits a tall phone screenshot at full width, overlapping, with nothing missing", () => {
    const f = fitPage(900, 2000);
    expect(f.widthMm).toBe(PAGE_WIDTH_MM);
    expect(f.pieces).toHaveLength(2);
    expect(f.pieces[0]!.from).toBe(0);
    expect(f.pieces.at(-1)!.to).toBe(1);
    expect(f.pieces[1]!.from).toBeLessThan(f.pieces[0]!.to);
    const tall = (PAGE_WIDTH_MM * 2000) / 900;
    for (const p of f.pieces) expect((p.to - p.from) * tall).toBeLessThanOrEqual(PAGE_HEIGHT_MM + 1e-9);
  });
  it("makes an endless strip narrower rather than using more than four sheets", () => {
    const f = fitPage(100, 3000);
    expect(f.pieces).toHaveLength(4);
    expect(f.widthMm).toBeLessThan(PAGE_WIDTH_MM);
    for (const p of f.pieces) expect((p.to - p.from) * f.widthMm * 30).toBeLessThanOrEqual(PAGE_HEIGHT_MM + 1e-6);
    expect(f.pieces.at(-1)!.to).toBeCloseTo(1, 9);
    expect(fitPage(3000, 100).turn).toBe(true);
  });
});
