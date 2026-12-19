/**
 * Loading of background images (PDF, SVG, PNG, JPEG) that can be traced over.
 */
import type * as PdfJs from "pdfjs-dist";

// pdf.js is shipped as-is and loaded at runtime (see .parcelrc): Parcel's JS
// transform breaks pdf.js' private class fields.
// @ts-expect-error Parcel URL import
import pdfJsUrl from "url:pdfjs-dist/build/pdf.min.mjs";
// @ts-expect-error Parcel URL import
import pdfWorkerUrl from "url:pdfjs-dist/build/pdf.worker.min.mjs";

let pdfJsPromise: Promise<typeof PdfJs> | null = null;
function loadPdfJs(): Promise<typeof PdfJs> {
  if (!pdfJsPromise) {
    // Hidden from the bundler, so that it does not try to resolve the URL.
    // eslint-disable-next-line @typescript-eslint/no-implied-eval
    const dynamicImport = new Function("url", "return import(url)") as (
      url: string,
    ) => Promise<typeof PdfJs>;
    pdfJsPromise = dynamicImport(pdfJsUrl as string).then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl as string;
      return pdfjs;
    });
  }
  return pdfJsPromise;
}

export interface LoadedBackground {
  name: string;
  href: string;
  pixelWidth: number;
  pixelHeight: number;
  /** Paper width in metres, if the source has a physical size (PDF). */
  paperWidthM?: number;
  /** Number of pages, for PDFs. */
  pageCount?: number;
}

export const BACKGROUND_ACCEPT =
  ".pdf,.svg,.png,.jpg,.jpeg,application/pdf,image/svg+xml,image/png,image/jpeg";

/** Longest side of the bitmap a PDF page is rendered to. */
const PDF_RENDER_MAX_SIDE = 6000;

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as string);
    };
    reader.onerror = () => {
      reject(reader.error ?? new Error("Could not read file"));
    };
    reader.readAsDataURL(file);
  });
}

function imageSize(href: string): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve([img.naturalWidth, img.naturalHeight]);
    };
    img.onerror = () => {
      reject(new Error("Could not decode image"));
    };
    img.src = href;
  });
}

function fileKind(file: File): "pdf" | "svg" | "raster" | null {
  const name = file.name.toLowerCase();
  if (file.type === "application/pdf" || name.endsWith(".pdf")) {
    return "pdf";
  }
  if (file.type === "image/svg+xml" || name.endsWith(".svg")) {
    return "svg";
  }
  if (
    ["image/png", "image/jpeg"].includes(file.type) ||
    /\.(png|jpe?g)$/.test(name)
  ) {
    return "raster";
  }
  return null;
}

async function loadSvg(file: File): Promise<LoadedBackground> {
  const text = await file.text();
  const href = await readAsDataUrl(
    new Blob([text], { type: "image/svg+xml" }),
  );

  // SVGs without width/height have no natural size in some browsers: use viewBox.
  let [w, h] = await imageSize(href).catch(() => [0, 0]);
  if (!w || !h) {
    const doc = new DOMParser().parseFromString(text, "image/svg+xml");
    const viewBox = doc.documentElement
      .getAttribute("viewBox")
      ?.split(/[\s,]+/)
      .map(Number);
    if (viewBox?.length === 4) {
      [w, h] = [viewBox[2], viewBox[3]];
    } else {
      [w, h] = [1000, 1000];
    }
  }
  return { name: file.name, href, pixelWidth: w, pixelHeight: h };
}

async function loadPdf(file: File, pageNumber: number): Promise<LoadedBackground> {
  const pdfjs = await loadPdfJs();

  const data = new Uint8Array(await file.arrayBuffer());
  const loadingTask = pdfjs.getDocument({ data });
  const pdf = await loadingTask.promise;
  try {
    const pageIdx = Math.min(Math.max(1, Math.round(pageNumber)), pdf.numPages);
    const page = await pdf.getPage(pageIdx);
    const unscaled = page.getViewport({ scale: 1 }); // 1 unit = 1pt = 1/72 inch
    const scale =
      PDF_RENDER_MAX_SIDE / Math.max(unscaled.width, unscaled.height);
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable");
    }
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;

    return {
      name: pdf.numPages > 1 ? `${file.name} (page ${pageIdx.toString()})` : file.name,
      href: canvas.toDataURL("image/png"),
      pixelWidth: canvas.width,
      pixelHeight: canvas.height,
      paperWidthM: (unscaled.width / 72) * 0.0254,
      pageCount: pdf.numPages,
    };
  } finally {
    void loadingTask.destroy();
  }
}

export async function loadBackgroundFile(
  file: File,
  pdfPage = 1,
): Promise<LoadedBackground> {
  switch (fileKind(file)) {
    case "pdf":
      return loadPdf(file, pdfPage);
    case "svg":
      return loadSvg(file);
    case "raster": {
      const href = await readAsDataUrl(file);
      const [w, h] = await imageSize(href);
      return { name: file.name, href, pixelWidth: w, pixelHeight: h };
    }
    default:
      throw new Error(
        `Unsupported background file "${file.name}". Use PDF, SVG, PNG or JPEG.`,
      );
  }
}
