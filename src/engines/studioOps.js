import { PDFDocument, degrees } from 'pdf-lib';
import { openPdfDocument, renderPageToCanvas, canvasToBytes } from './pdfjs.js';

export const DOC_MODES = [
  { id: 'original', label: 'Original', desc: 'Unchanged' },
  { id: 'document', label: 'Document', desc: 'White paper' },
  { id: 'magic', label: 'Magic Color', desc: 'Vivid scan' },
  { id: 'grayscale', label: 'Grayscale', desc: 'Save ink' },
  { id: 'bw', label: 'Crisp B&W', desc: 'Sharp text' },
  { id: 'warm', label: 'Warm', desc: 'Soft paper' },
  { id: 'invert', label: 'Invert', desc: 'Dark mode' },
];

export const DEFAULT_CORNERS = [
  { x: 0, y: 0 }, // Top-Left
  { x: 1, y: 0 }, // Top-Right
  { x: 1, y: 1 }, // Bottom-Right
  { x: 0, y: 1 }, // Bottom-Left
];

export function defaultEditState() {
  return {
    rotation: 0,     // 0 | 90 | 180 | 270
    tilt: 0,         // -45..45 degrees fine straighten
    mode: 'original',
    brightness: 0,   // -50..50
    contrast: 0,     // -50..50
    corners: DEFAULT_CORNERS.map((p) => ({ ...p })),
    crop: { top: 0, right: 0, bottom: 0, left: 0 }, // percent 0..40
    usePerspective: false,
  };
}

export function isDefaultCorners(corners) {
  if (!corners || corners.length !== 4) return true;
  return DEFAULT_CORNERS.every(
    (d, i) => Math.abs(corners[i].x - d.x) < 0.002 && Math.abs(corners[i].y - d.y) < 0.002
  );
}

export function hasVisualEdits(edit) {
  if (!edit) return false;
  if ((edit.tilt || 0) !== 0) return true;
  if (edit.mode && edit.mode !== 'original') return true;
  if ((edit.brightness || 0) !== 0 || (edit.contrast || 0) !== 0) return true;
  if (edit.usePerspective && !isDefaultCorners(edit.corners)) return true;
  const c = edit.crop;
  if (c && (c.top > 0 || c.right > 0 || c.bottom > 0 || c.left > 0)) return true;
  return false;
}

/**
 * Solve linear system A * x = b (Gaussian elimination with partial pivoting).
 */
function solveLinear(A, b) {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let i = 0; i < n; i++) {
    let maxRow = i;
    for (let k = i + 1; k < n; k++) {
      if (Math.abs(M[k][i]) > Math.abs(M[maxRow][i])) maxRow = k;
    }
    [M[i], M[maxRow]] = [M[maxRow], M[i]];
    const pivot = M[i][i];
    if (Math.abs(pivot) < 1e-12) return null;
    for (let j = i; j <= n; j++) M[i][j] /= pivot;
    for (let k = 0; k < n; k++) {
      if (k === i) continue;
      const f = M[k][i];
      for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j];
    }
  }
  return M.map((row) => row[n]);
}

/**
 * Compute 3x3 projective homography H mapping destination rect pts -> source quad pts.
 */
export function computeHomography(dstPts, srcPts) {
  const A = [];
  const b = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = dstPts[i];
    const { x: u, y: v } = srcPts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const h = solveLinear(A, b);
  if (!h) return null;
  return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
}

function dist(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Warp sourceCanvas according to 4 arbitrary normalized corner points [TL, TR, BR, BL]
 * into a flat rectangular canvas using bilinear-interpolated inverse homography.
 */
export function warpPerspectiveCanvas(sourceCanvas, normCorners, maxDim = 2000) {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  const srcPts = normCorners.map((p) => ({ x: p.x * (sw - 1), y: p.y * (sh - 1) }));

  const topW = dist(srcPts[0], srcPts[1]);
  const botW = dist(srcPts[3], srcPts[2]);
  const leftH = dist(srcPts[0], srcPts[3]);
  const rightH = dist(srcPts[1], srcPts[2]);

  let outW = Math.max(24, Math.round(Math.max(topW, botW)));
  let outH = Math.max(24, Math.round(Math.max(leftH, rightH)));
  const maxSide = Math.max(outW, outH);
  if (maxSide > maxDim) {
    const r = maxDim / maxSide;
    outW = Math.max(24, Math.round(outW * r));
    outH = Math.max(24, Math.round(outH * r));
  }

  const dstPts = [
    { x: 0, y: 0 },
    { x: outW - 1, y: 0 },
    { x: outW - 1, y: outH - 1 },
    { x: 0, y: outH - 1 },
  ];

  const H = computeHomography(dstPts, srcPts);
  if (!H) return sourceCanvas;

  const srcCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  const srcImg = srcCtx.getImageData(0, 0, sw, sh);
  const sData = srcImg.data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  const outImg = outCtx.createImageData(outW, outH);
  const dData = outImg.data;

  const [h0, h1, h2, h3, h4, h5, h6, h7] = H;
  const maxX = sw - 1;
  const maxY = sh - 1;

  for (let y = 0; y < outH; y++) {
    const rowH1 = h1 * y + h2;
    const rowH4 = h4 * y + h5;
    const rowH7 = h7 * y + 1;
    let dstIdx = y * outW * 4;

    for (let x = 0; x < outW; x++) {
      const denom = h6 * x + rowH7;
      const sx = (h0 * x + rowH1) / denom;
      const sy = (h3 * x + rowH4) / denom;

      if (sx < 0 || sx > maxX || sy < 0 || sy > maxY) {
        dData[dstIdx] = 255;
        dData[dstIdx + 1] = 255;
        dData[dstIdx + 2] = 255;
        dData[dstIdx + 3] = 255;
      } else {
        const x0 = sx | 0;
        const y0 = sy | 0;
        const x1 = x0 < maxX ? x0 + 1 : x0;
        const y1 = y0 < maxY ? y0 + 1 : y0;
        const fx = sx - x0;
        const fy = sy - y0;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        const i00 = (y0 * sw + x0) * 4;
        const i10 = (y0 * sw + x1) * 4;
        const i01 = (y1 * sw + x0) * 4;
        const i11 = (y1 * sw + x1) * 4;

        dData[dstIdx] = (sData[i00] * w00 + sData[i10] * w10 + sData[i01] * w01 + sData[i11] * w11) | 0;
        dData[dstIdx + 1] = (sData[i00 + 1] * w00 + sData[i10 + 1] * w10 + sData[i01 + 1] * w01 + sData[i11 + 1] * w11) | 0;
        dData[dstIdx + 2] = (sData[i00 + 2] * w00 + sData[i10 + 2] * w10 + sData[i01 + 2] * w01 + sData[i11 + 2] * w11) | 0;
        dData[dstIdx + 3] = 255;
      }
      dstIdx += 4;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * Apply Document/Color mode + Brightness + Contrast in a single fast pass.
 */
export function applyStudioTone(canvas, { mode = 'original', brightness = 0, contrast = 0 } = {}) {
  if (mode === 'original' && brightness === 0 && contrast === 0) return canvas;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;

  // Estimate average luminance for adaptive B&W / Document mode
  let thresh = 165;
  if (mode === 'bw' || mode === 'document') {
    let sum = 0;
    let cnt = 0;
    const step = Math.max(4, Math.floor(d.length / 24000)) * 4;
    for (let i = 0; i < d.length; i += step) {
      sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      cnt++;
    }
    const avg = sum / Math.max(1, cnt);
    thresh = Math.min(212, Math.max(110, avg * 0.86));
  }

  const bOff = brightness * 2.1;
  const cFactor = contrast === 0 ? 1 : (259 * (contrast * 2.1 + 255)) / (255 * (259 - contrast * 2.1));

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    if (mode === 'grayscale') {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = g = b = l;
    } else if (mode === 'bw') {
      const l = 0.299 * r + 0.587 * g + 0.114 * b + bOff;
      const v = l > thresh - contrast * 0.9 ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = v;
      continue;
    } else if (mode === 'document') {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (l > thresh + 10) {
        r = g = b = 255;
      } else {
        const stretch = (l - 128) * 1.45 + 126;
        r = g = b = Math.max(0, Math.min(255, stretch));
      }
    } else if (mode === 'magic') {
      r = (r - 128) * 1.32 + 144;
      g = (g - 128) * 1.32 + 144;
      b = (b - 128) * 1.32 + 144;
      if (r > 224 && g > 224 && b > 224) { r = g = b = 255; }
    } else if (mode === 'warm') {
      r = Math.min(255, r * 1.04 + 6);
      g = Math.min(255, g * 1.0 + 2);
      b = b * 0.86;
    } else if (mode === 'invert') {
      r = 255 - r;
      g = 255 - g;
      b = 255 - b;
    }

    if (bOff !== 0) {
      r += bOff;
      g += bOff;
      b += bOff;
    }
    if (cFactor !== 1) {
      r = cFactor * (r - 128) + 128;
      g = cFactor * (g - 128) + 128;
      b = cFactor * (b - 128) + 128;
    }

    d[i] = Math.max(0, Math.min(255, r));
    d[i + 1] = Math.max(0, Math.min(255, g));
    d[i + 2] = Math.max(0, Math.min(255, b));
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Rotate a canvas by base 90° steps + optional fine tilt angle (-45..+45°).
 */
export function rotateAndTiltCanvas(srcCanvas, rotation = 0, tilt = 0) {
  const normRot = ((rotation % 360) + 360) % 360;
  const totalDeg = normRot + (tilt || 0);
  if (totalDeg === 0) {
    const copy = document.createElement('canvas');
    copy.width = srcCanvas.width;
    copy.height = srcCanvas.height;
    copy.getContext('2d').drawImage(srcCanvas, 0, 0);
    return copy;
  }

  const rad = (totalDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const nw = Math.max(1, Math.round(srcCanvas.width * cos + srcCanvas.height * sin));
  const nh = Math.max(1, Math.round(srcCanvas.width * sin + srcCanvas.height * cos));

  const out = document.createElement('canvas');
  out.width = nw;
  out.height = nh;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, nw, nh);
  ctx.translate(nw / 2, nh / 2);
  ctx.rotate(rad);
  ctx.drawImage(srcCanvas, -srcCanvas.width / 2, -srcCanvas.height / 2);
  return out;
}

/**
 * Full pipeline: Rotate/Tilt -> Perspective Warp OR Crop -> Document Mode/Brightness/Contrast.
 */
export function renderEditedPageCanvas(sourceCanvas, edit, { maxDim = 2000, skipGeometry = false } = {}) {
  const e = edit || defaultEditState();
  let cur = rotateAndTiltCanvas(sourceCanvas, e.rotation || 0, e.tilt || 0);

  if (!skipGeometry) {
    if (e.usePerspective && !isDefaultCorners(e.corners)) {
      cur = warpPerspectiveCanvas(cur, e.corners, maxDim);
    } else if (e.crop && (e.crop.top > 0 || e.crop.right > 0 || e.crop.bottom > 0 || e.crop.left > 0)) {
      const l = Math.round((Math.min(40, e.crop.left) / 100) * cur.width);
      const r = Math.round((Math.min(40, e.crop.right) / 100) * cur.width);
      const t = Math.round((Math.min(40, e.crop.top) / 100) * cur.height);
      const b = Math.round((Math.min(40, e.crop.bottom) / 100) * cur.height);
      const cw = Math.max(20, cur.width - l - r);
      const ch = Math.max(20, cur.height - t - b);
      const cropped = document.createElement('canvas');
      cropped.width = cw;
      cropped.height = ch;
      cropped.getContext('2d').drawImage(cur, l, t, cw, ch, 0, 0, cw, ch);
      cur = cropped;
    }
  }

  applyStudioTone(cur, {
    mode: e.mode || 'original',
    brightness: e.brightness || 0,
    contrast: e.contrast || 0,
  });

  return cur;
}

export function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const isFile = src instanceof Blob;
    const url = isFile ? URL.createObjectURL(src) : src;
    const img = new Image();
    img.onload = () => {
      if (isFile) URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      if (isFile) URL.revokeObjectURL(url);
      reject(new Error('Could not load image'));
    };
    img.src = url;
  });
}

export async function renderStudioSourceCanvas(item, { maxDim = 1600 } = {}) {
  if (item.type === 'blank') {
    const cv = document.createElement('canvas');
    cv.width = 595;
    cv.height = 842;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    return cv;
  }

  if (item.type === 'image') {
    const img = await loadImageElement(item.file || item.url);
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight, 1));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(img.naturalWidth * scale));
    cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.drawImage(img, 0, 0, cv.width, cv.height);
    return cv;
  }

  // PDF page
  const bytes = new Uint8Array(await item.file.arrayBuffer());
  const pdfDoc = await openPdfDocument(bytes);
  const { canvas } = await renderPageToCanvas(pdfDoc, item.pageNumber, {
    scale: maxDim > 1400 ? 2.0 : 1.4,
    maxDim,
  });
  await pdfDoc.destroy();
  return canvas;
}

/**
 * Expand a mixed array of PDF and Image File objects into individual Studio items
 * ready for one-by-one editing, swiping, cropping, 4-corner perspective tilting, and merging.
 */
export async function expandFilesToStudioItems(files, { defaultMode = 'original', onProgress } = {}) {
  const items = [];
  for (let fi = 0; fi < files.length; fi++) {
    const file = files[fi];
    const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';

    if (isPdf) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const doc = await openPdfDocument(bytes);
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const vp = page.getViewport({ scale: 1 });
        const thumbScale = 240 / Math.max(1, vp.width);
        const tvp = page.getViewport({ scale: thumbScale });
        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(tvp.width));
        cv.height = Math.max(1, Math.round(tvp.height));
        const ctx = cv.getContext('2d', { alpha: false });
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: tvp }).promise;

        items.push({
          uid: `pdf-${fi}-${p}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          type: 'pdf',
          file,
          fileIndex: fi,
          sourceName: file.name,
          pageNumber: p,
          totalSourcePages: doc.numPages,
          width: vp.width,
          height: vp.height,
          thumbUrl: cv.toDataURL('image/jpeg', 0.72),
          edit: { ...defaultEditState(), mode: defaultMode },
        });
      }
      await doc.destroy();
    } else {
      const img = await loadImageElement(file);
      const tScale = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * tScale));
      cv.height = Math.max(1, Math.round(img.naturalHeight * tScale));
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);

      items.push({
        uid: `img-${fi}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        type: 'image',
        file,
        fileIndex: fi,
        sourceName: file.name,
        pageNumber: 1,
        totalSourcePages: 1,
        width: img.naturalWidth * 0.75,
        height: img.naturalHeight * 0.75,
        thumbUrl: cv.toDataURL('image/jpeg', 0.78),
        edit: { ...defaultEditState(), mode: defaultMode },
      });
    }
    onProgress?.(Math.round(((fi + 1) / files.length) * 100));
  }
  return items;
}

/**
 * Export edited Studio items into one crisp merged PDF.
 * Unedited PDF pages are copied vector-losslessly via pdf-lib!
 */
export async function exportStudioItemsToPdf(items, {
  outputName = 'merged_edited',
  pageSize = 'auto', // 'auto' | 'a4' | 'letter' | 'legal'
  margin = 0,
  onProgress,
} = {}) {
  if (!items.length) throw new Error('At least one page is required.');
  const sizes = { a4: [595.28, 841.89], letter: [612, 792], legal: [612, 1008] };
  const out = await PDFDocument.create();
  out.setCreator('PDFForge');
  out.setProducer('PDFForge');

  const pdfLibCache = new Map();
  const pdfJsCache = new Map();

  try {
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const edit = it.edit || defaultEditState();

      if (it.type === 'blank') {
        out.addPage([it.width || 595.28, it.height || 841.89]);
      } else if (it.type === 'pdf' && !hasVisualEdits(edit)) {
        // Fast lossless vector copy!
        let srcDoc = pdfLibCache.get(it.file);
        if (!srcDoc) {
          srcDoc = await PDFDocument.load(await it.file.arrayBuffer(), { ignoreEncryption: true });
          pdfLibCache.set(it.file, srcDoc);
        }
        const [copied] = await out.copyPages(srcDoc, [it.pageNumber - 1]);
        const delta = (((edit.rotation || 0) % 360) + 360) % 360;
        if (delta !== 0) {
          const baseRot = copied.getRotation().angle || 0;
          copied.setRotation(degrees((baseRot + delta) % 360));
        }
        out.addPage(copied);
      } else {
        // High-res raster edit path (perspective tilt / crop / mode / brightness / contrast / image)
        let baseCanvas;
        if (it.type === 'pdf') {
          let jsDoc = pdfJsCache.get(it.file);
          if (!jsDoc) {
            jsDoc = await openPdfDocument(new Uint8Array(await it.file.arrayBuffer()));
            pdfJsCache.set(it.file, jsDoc);
          }
          const rendered = await renderPageToCanvas(jsDoc, it.pageNumber, { scale: 2.0, maxDim: 2200 });
          baseCanvas = rendered.canvas;
        } else {
          baseCanvas = await renderStudioSourceCanvas(it, { maxDim: 2200 });
        }

        const finalCanvas = renderEditedPageCanvas(baseCanvas, edit, { maxDim: 2200 });
        const { bytes: jpg } = await canvasToBytes(finalCanvas, 'image/jpeg', 0.9);
        const emb = await out.embedJpg(jpg);

        let pw, ph;
        if (pageSize === 'auto') {
          pw = finalCanvas.width * 0.75 + margin * 2;
          ph = finalCanvas.height * 0.75 + margin * 2;
        } else {
          const [bw, bh] = sizes[pageSize] || sizes.a4;
          const land = finalCanvas.width > finalCanvas.height;
          pw = land ? Math.max(bw, bh) : Math.min(bw, bh);
          ph = land ? Math.min(bw, bh) : Math.max(bw, bh);
        }
        const p = out.addPage([pw, ph]);
        const availW = Math.max(10, pw - margin * 2);
        const availH = Math.max(10, ph - margin * 2);
        const scale = Math.min(availW / finalCanvas.width, availH / finalCanvas.height);
        const dw = finalCanvas.width * scale;
        const dh = finalCanvas.height * scale;
        p.drawImage(emb, { x: (pw - dw) / 2, y: (ph - dh) / 2, width: dw, height: dh });
      }

      onProgress?.(Math.round(((i + 1) / items.length) * 92));
    }
  } finally {
    for (const d of pdfJsCache.values()) {
      await d.destroy().catch(() => {});
    }
  }

  const outBytes = await out.save({ useObjectStreams: true });
  onProgress?.(100);
  const name = (outputName || 'merged_edited').replace(/\.pdf$/i, '') + '.pdf';
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: name,
    mimeType: 'application/pdf',
    summary: `Saved ${items.length} page${items.length === 1 ? '' : 's'} with your studio edits applied.`,
  };
}
