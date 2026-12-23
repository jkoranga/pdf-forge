import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

// Always use the local bundled worker so everything works offline & inside Android WebView.
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function openPdfDocument(arrayBufferOrBytes, password) {
  const src =
    arrayBufferOrBytes instanceof Uint8Array
      ? arrayBufferOrBytes.slice()
      : new Uint8Array(arrayBufferOrBytes.slice(0));

  const task = pdfjsLib.getDocument({
    data: src,
    password: password || undefined,
    isEvalSupported: false,
    useSystemFonts: true,
    disableFontFace: false,
  });
  return task.promise;
}

export async function inspectPdfFile(file, password) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    const doc = await openPdfDocument(bytes, password);
    const numPages = doc.numPages;
    let firstSize = { width: 595, height: 842 };
    try {
      const p1 = await doc.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      firstSize = { width: vp.width, height: vp.height };
    } catch {
      // ignore
    }
    await doc.destroy();
    return { numPages, firstSize, encrypted: Boolean(password) };
  } catch (err) {
    if (err?.name === 'PasswordException') {
      return { numPages: 0, encrypted: true, needsPassword: true, passwordCode: err.code };
    }
    throw err;
  }
}

export async function renderPageToCanvas(doc, pageNum, { scale = 1.5, maxDim = 2400 } = {}) {
  const page = await doc.getPage(pageNum);
  const baseVp = page.getViewport({ scale: 1 });
  let effectiveScale = scale;
  const maxSide = Math.max(baseVp.width * scale, baseVp.height * scale);
  if (maxDim && maxSide > maxDim) {
    effectiveScale = maxDim / Math.max(baseVp.width, baseVp.height);
  }
  const vp = page.getViewport({ scale: effectiveScale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(vp.width));
  canvas.height = Math.max(1, Math.round(vp.height));
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return { canvas, width: vp.width, height: vp.height, baseWidth: baseVp.width, baseHeight: baseVp.height };
}

export async function renderThumbnails(file, { maxPages = 60, width = 220, password } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await openPdfDocument(bytes, password);
  const count = Math.min(doc.numPages, maxPages);
  const thumbs = [];
  for (let i = 1; i <= count; i++) {
    const page = await doc.getPage(i);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = width / Math.max(1, baseVp.width);
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    thumbs.push({
      pageNumber: i,
      dataUrl: canvas.toDataURL('image/jpeg', 0.72),
      width: baseVp.width,
      height: baseVp.height,
      rotation: page.rotate || 0,
    });
  }
  const totalPages = doc.numPages;
  await doc.destroy();
  return { thumbs, totalPages };
}

export async function extractStructuredPages(file, { onProgress, password } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const doc = await openPdfDocument(bytes, password);
  const pages = [];

  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const textContent = await page.getTextContent();
    const items = textContent.items
      .filter((it) => typeof it.str === 'string' && it.str.length > 0)
      .map((it) => ({
        str: it.str,
        x: it.transform[4],
        y: vp.height - it.transform[5],
        w: it.width || 0,
        h: Math.abs(it.transform[0]) || Math.abs(it.height) || 10,
      }));

    // Group items into visual lines by Y proximity
    items.sort((a, b) => (Math.abs(a.y - b.y) < 4 ? a.x - b.x : a.y - b.y));
    const lines = [];
    for (const item of items) {
      const last = lines[lines.length - 1];
      if (last && Math.abs(last.y - item.y) <= Math.max(4, item.h * 0.45)) {
        last.items.push(item);
      } else {
        lines.push({ y: item.y, h: item.h, items: [item] });
      }
    }

    const lineTexts = lines.map((line) => {
      line.items.sort((a, b) => a.x - b.x);
      let out = '';
      let prevEnd = null;
      for (const it of line.items) {
        if (prevEnd !== null && it.x - prevEnd > Math.max(2, it.h * 0.25) && !out.endsWith(' ') && !it.str.startsWith(' ')) {
          out += ' ';
        }
        out += it.str;
        prevEnd = it.x + it.w;
      }
      return out.trim();
    }).filter(Boolean);

    pages.push({
      pageNumber: i,
      width: vp.width,
      height: vp.height,
      text: lineTexts.join('\n'),
      lines: lineTexts,
      rawLines: lines,
      items,
    });

    if (onProgress) onProgress(Math.round((i / doc.numPages) * 100));
  }

  await doc.destroy();
  return pages;
}

export function canvasToBytes(canvas, format = 'image/jpeg', quality = 0.85) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      async (blob) => {
        if (!blob) return reject(new Error('Failed to encode canvas image'));
        resolve({ bytes: new Uint8Array(await blob.arrayBuffer()), blob });
      },
      format,
      quality
    );
  });
}

export function applyImageFilter(canvas, filter = 'none') {
  if (!filter || filter === 'none' || filter === 'original') return canvas;
  const ctx = canvas.getContext('2d');
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  if (filter === 'grayscale') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = Math.round(0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = lum;
    }
  } else if (filter === 'bw') {
    // Adaptive-friendly high-contrast document threshold
    let sum = 0;
    const count = d.length / 4;
    for (let i = 0; i < d.length; i += 16) {
      sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    }
    const avg = sum / Math.max(1, count / 4);
    const thresh = Math.min(205, Math.max(115, avg * 0.88));
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = lum > thresh ? 255 : 0;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
  } else if (filter === 'enhance' || filter === 'magic') {
    // Boost contrast & brighten whites like CamScanner "Magic Color"
    for (let i = 0; i < d.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        let v = d[i + c];
        v = (v - 128) * 1.28 + 142;
        if (v > 225) v = 255;
        d[i + c] = Math.max(0, Math.min(255, v));
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas;
}
