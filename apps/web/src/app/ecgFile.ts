import { contentBox, fitPage } from "@bt/shared/core/pageFit";
import { shrinkPhoto } from "./brain/photo";
import { fileUrl } from "./profiles";

/** Pages of one document shown on its page and printed in the doctor report. */
export const MAX_ECG_PAGES = 6;
/** Longest side of a photo: fine ECG lines stay sharp. */
const PHOTO_SIDE = 2200;

/** An ECG document's pages as pictures, and how many pages the file has. */
export interface EcgPages {
  pages: string[];
  total: number;
}

/**
 * Draws a kept ECG document on this computer: a PDF's first pages, or the photo (re-encoded, so location and camera
 * details in the file are dropped). Nothing is read from it.
 */
export async function ecgPages(profileId: string, name: string): Promise<EcgPages> {
  const res = await fetch(fileUrl(profileId, name));
  if (!res.ok) throw new Error("The file is no longer in your profile folder.");
  if (/\.pdf$/i.test(name)) {
    const { drawPdf } = await import("./pdf");
    return drawPdf(await res.arrayBuffer(), MAX_ECG_PAGES);
  }
  const photo = await shrinkPhoto(await res.blob(), PHOTO_SIDE);
  return { pages: [`data:${photo.mediaType};base64,${photo.data}`], total: 1 };
}

/** An ECG document as the doctor report shows it: whole pictures to look at, and the same ones laid out for A4 sheets. */
export interface ReportPages {
  pages: string[];
  print: { src: string; widthMm: number }[];
  total: number;
}

/** The document's pages with blank borders trimmed, as large as a printed page allows. */
export async function reportPages(profileId: string, name: string): Promise<ReportPages> {
  const drawn = await ecgPages(profileId, name);
  const out: ReportPages = { pages: [], print: [], total: drawn.total };
  for (const src of drawn.pages) {
    const image = new Image();
    image.src = src;
    await image.decode();
    // Twice: a screenshot's dark bars first, then the page's own white margins inside them.
    const trimmed = trim(trim(draw(image.naturalWidth, image.naturalHeight, (ctx) => ctx.drawImage(image, 0, 0)))).canvas;
    out.pages.push(trimmed.toDataURL("image/png"));
    const fit = fitPage(trimmed.width, trimmed.height);
    const sheet = fit.turn
      ? draw(trimmed.height, trimmed.width, (ctx) => {
          ctx.translate(0, trimmed.width);
          ctx.rotate(-Math.PI / 2);
          ctx.drawImage(trimmed, 0, 0);
        }).canvas
      : trimmed;
    for (const piece of fit.pieces) {
      const top = Math.floor(piece.from * sheet.height);
      const bottom = Math.ceil(piece.to * sheet.height);
      out.print.push({ src: draw(sheet.width, bottom - top, (ctx) => ctx.drawImage(sheet, 0, -top)).canvas.toDataURL("image/png"), widthMm: fit.widthMm });
    }
  }
  return out;
}

interface Drawn {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
}

function trim({ canvas, ctx }: Drawn): Drawn {
  const box = contentBox(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  return draw(box.width, box.height, (next) => next.drawImage(canvas, -box.x, -box.y));
}

function draw(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): Drawn {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser can't prepare the document.");
  paint(ctx);
  return { canvas, ctx };
}
