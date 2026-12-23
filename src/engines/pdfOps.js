import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt-lite';
import JSZip from 'jszip';
import { openPdfDocument, renderPageToCanvas, canvasToBytes, applyImageFilter } from './pdfjs.js';
import { baseName, hexToRgbNorm, parsePageRange, toRoman } from '../utils/platform.js';

const PAGE_SIZES = {
  a4: [595.28, 841.89],
  letter: [612, 792],
  legal: [612, 1008],
};

function bytesToPdfBlob(bytes) {
  return new Blob([bytes], { type: 'application/pdf' });
}

// ── 1. MERGE PDF ──────────────────────────────────────────────────────────────
export async function mergePdfs(files, { outputName, addBlankBetween = false, onProgress } = {}) {
  const outDoc = await PDFDocument.create();
  outDoc.setProducer('PDFForge');
  outDoc.setCreator('PDFForge');

  let totalPages = 0;
  for (let i = 0; i < files.length; i++) {
    const srcBytes = await files[i].arrayBuffer();
    const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
    const indices = src.getPageIndices();
    const copied = await outDoc.copyPages(src, indices);
    copied.forEach((p) => outDoc.addPage(p));
    totalPages += copied.length;
    if (addBlankBetween && i < files.length - 1) {
      const last = copied[copied.length - 1];
      const { width, height } = last ? last.getSize() : { width: 595.28, height: 841.89 };
      outDoc.addPage([width, height]);
      totalPages += 1;
    }
    onProgress?.(Math.round(((i + 1) / files.length) * 90));
  }

  const bytes = await outDoc.save({ useObjectStreams: true });
  onProgress?.(100);
  const name = (outputName || `merged_${files.length}_files`).replace(/\.pdf$/i, '') + '.pdf';
  return {
    blob: bytesToPdfBlob(bytes),
    filename: name,
    mimeType: 'application/pdf',
    summary: `Merged ${files.length} PDFs into ${totalPages} pages.`,
  };
}

// ── 2. SPLIT PDF ──────────────────────────────────────────────────────────────
export async function splitPdf(file, { mode = 'range', range = '', everyN = 1, onProgress } = {}) {
  const srcBytes = await file.arrayBuffer();
  const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const total = src.getPageCount();
  const stem = baseName(file.name);

  if (mode === 'range' || mode === 'odd' || mode === 'even') {
    let indices;
    if (mode === 'odd') indices = Array.from({ length: total }, (_, i) => i).filter((i) => i % 2 === 0);
    else if (mode === 'even') indices = Array.from({ length: total }, (_, i) => i).filter((i) => i % 2 === 1);
    else indices = parsePageRange(range, total);

    if (!indices.length) throw new Error('No valid pages selected. Try e.g. "1-3, 5".');
    const out = await PDFDocument.create();
    const copied = await out.copyPages(src, indices);
    copied.forEach((p) => out.addPage(p));
    onProgress?.(90);
    const bytes = await out.save({ useObjectStreams: true });
    onProgress?.(100);
    return {
      blob: bytesToPdfBlob(bytes),
      filename: `${stem}_split.pdf`,
      mimeType: 'application/pdf',
      summary: `Extracted ${indices.length} of ${total} pages into a new PDF.`,
    };
  }

  // Multi-file ZIP output (every N pages or individual pages)
  const chunkSize = mode === 'every-n' ? Math.max(1, parseInt(everyN, 10) || 1) : 1;
  const zip = new JSZip();
  let partNum = 0;
  for (let i = 0; i < total; i += chunkSize) {
    partNum += 1;
    const end = Math.min(total, i + chunkSize);
    const idx = Array.from({ length: end - i }, (_, k) => i + k);
    const partDoc = await PDFDocument.create();
    const copied = await partDoc.copyPages(src, idx);
    copied.forEach((p) => partDoc.addPage(p));
    const bytes = await partDoc.save({ useObjectStreams: true });
    const label = chunkSize === 1 ? `page_${String(i + 1).padStart(3, '0')}` : `pages_${i + 1}-${end}`;
    zip.file(`${stem}_${label}.pdf`, bytes);
    onProgress?.(Math.round((end / total) * 85));
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  onProgress?.(100);
  return {
    blob: zipBlob,
    filename: `${stem}_split_${partNum}_files.zip`,
    mimeType: 'application/zip',
    summary: `Split ${total} pages into ${partNum} PDFs inside a ZIP archive.`,
  };
}

// ── 3. ORGANIZE / REMOVE / EXTRACT / ROTATE PAGES ─────────────────────────────
/**
 * pagePlan: Array<{ type: 'source', index: number, rotation: number } | { type: 'blank', width?: number, height?: number }>
 */
export async function applyPagePlan(file, pagePlan, { suffix = 'organized', summaryText, onProgress } = {}) {
  if (!pagePlan.length) throw new Error('At least one page is required in the output PDF.');
  const srcBytes = await file.arrayBuffer();
  const src = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
  const out = await PDFDocument.create();

  for (let i = 0; i < pagePlan.length; i++) {
    const item = pagePlan[i];
    if (item.type === 'blank') {
      out.addPage([item.width || 595.28, item.height || 841.89]);
    } else {
      const [copied] = await out.copyPages(src, [item.index]);
      const baseRot = copied.getRotation().angle || 0;
      const delta = ((item.rotation || 0) % 360 + 360) % 360;
      if (delta !== 0) copied.setRotation(degrees((baseRot + delta) % 360));
      out.addPage(copied);
    }
    onProgress?.(Math.round(((i + 1) / pagePlan.length) * 90));
  }

  const bytes = await out.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(bytes),
    filename: `${baseName(file.name)}_${suffix}.pdf`,
    mimeType: 'application/pdf',
    summary: summaryText || `Saved ${pagePlan.length} page${pagePlan.length === 1 ? '' : 's'}.`,
  };
}

// ── 4. COMPRESS PDF & GRAYSCALE / B&W ─────────────────────────────────────────
export async function rasterizePdf(file, {
  preset = 'balanced',
  scale,
  quality,
  filter = 'none',
  suffix = 'compressed',
  keepSmallerOnly = false,
  onProgress,
} = {}) {
  const presets = {
    light: { scale: 1.75, quality: 0.82 },
    balanced: { scale: 1.35, quality: 0.65 },
    extreme: { scale: 1.0, quality: 0.45 },
    print: { scale: 1.8, quality: 0.85 },
  };
  const cfg = presets[preset] || presets.balanced;
  const effScale = scale || cfg.scale;
  const effQuality = quality || cfg.quality;

  const origSize = file.size;
  const srcBytes = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await openPdfDocument(srcBytes);
  const outDoc = await PDFDocument.create();

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const { canvas, baseWidth, baseHeight } = await renderPageToCanvas(pdfDoc, i, {
      scale: effScale,
      maxDim: preset === 'extreme' ? 1400 : 2200,
    });
    if (filter && filter !== 'none') applyImageFilter(canvas, filter);
    const { bytes: jpgBytes } = await canvasToBytes(canvas, 'image/jpeg', effQuality);
    const img = await outDoc.embedJpg(jpgBytes);
    const page = outDoc.addPage([baseWidth, baseHeight]);
    page.drawImage(img, { x: 0, y: 0, width: baseWidth, height: baseHeight });
    onProgress?.(Math.round((i / pdfDoc.numPages) * 90));
  }

  await pdfDoc.destroy();
  const outBytes = await outDoc.save({ useObjectStreams: true });
  onProgress?.(100);

  if (keepSmallerOnly && outBytes.byteLength >= origSize) {
    // Also try structural pdf-lib repack
    try {
      const structural = await PDFDocument.load(srcBytes, { ignoreEncryption: true });
      const repack = await structural.save({ useObjectStreams: true });
      if (repack.byteLength < origSize) {
        const savedPct = Math.round(((origSize - repack.byteLength) / origSize) * 100);
        return {
          blob: bytesToPdfBlob(repack),
          filename: `${baseName(file.name)}_${suffix}.pdf`,
          mimeType: 'application/pdf',
          originalSize: origSize,
          outputSize: repack.byteLength,
          summary: `Already well-optimized — saved ${savedPct}% via lossless object stream compaction.`,
        };
      }
    } catch {
      // ignore
    }
  }

  const diff = origSize - outBytes.byteLength;
  const pct = origSize > 0 ? Math.round((diff / origSize) * 100) : 0;
  return {
    blob: bytesToPdfBlob(outBytes),
    filename: `${baseName(file.name)}_${suffix}.pdf`,
    mimeType: 'application/pdf',
    originalSize: origSize,
    outputSize: outBytes.byteLength,
    summary:
      suffix === 'compressed'
        ? diff > 0
          ? `Reduced file size by ${pct}% (${(origSize / 1024).toFixed(0)} KB → ${(outBytes.byteLength / 1024).toFixed(0)} KB).`
          : `Processed (${(outBytes.byteLength / 1024).toFixed(0)} KB). Try "Extreme" preset for smaller output.`
        : `Converted ${outDoc.getPageCount()} pages to ${filter === 'bw' ? 'Black & White' : 'Grayscale'}.`,
  };
}

// ── 5. FLATTEN PDF ────────────────────────────────────────────────────────────
export async function flattenPdf(file, { rasterizeAnnotations = true, onProgress } = {}) {
  const bytes = await file.arrayBuffer();
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    let fieldCount = 0;
    try {
      const form = doc.getForm();
      fieldCount = form.getFields().length;
      form.flatten();
    } catch {
      // No form fields
    }
    onProgress?.(45);
    if (rasterizeAnnotations && fieldCount === 0) {
      // Rasterize so markup/annotations are baked into static pixels
      return rasterizePdf(file, {
        scale: 2.0,
        quality: 0.9,
        suffix: 'flattened',
        onProgress,
      });
    }
    const out = await doc.save({ useObjectStreams: true });
    onProgress?.(100);
    return {
      blob: bytesToPdfBlob(out),
      filename: `${baseName(file.name)}_flattened.pdf`,
      mimeType: 'application/pdf',
      summary: fieldCount > 0 ? `Flattened ${fieldCount} interactive form field(s) into static content.` : 'Flattened document into static pages.',
    };
  } catch {
    return rasterizePdf(file, { scale: 2.0, quality: 0.9, suffix: 'flattened', onProgress });
  }
}

// ── 6. REPAIR PDF ─────────────────────────────────────────────────────────────
export async function repairPdf(file, { onProgress } = {}) {
  const raw = new Uint8Array(await file.arrayBuffer());
  let notes = [];
  try {
    const doc = await PDFDocument.load(raw, {
      ignoreEncryption: true,
      updateMetadata: false,
      throwOnInvalidObject: false,
    });
    const rebuilt = await PDFDocument.create();
    const pages = await rebuilt.copyPages(doc, doc.getPageIndices());
    pages.forEach((p) => rebuilt.addPage(p));
    onProgress?.(80);
    const out = await rebuilt.save({ useObjectStreams: true });
    onProgress?.(100);
    notes.push(`Parsed and rebuilt cross-reference table (${pages.length} pages recovered).`);
    return {
      blob: bytesToPdfBlob(out),
      filename: `${baseName(file.name)}_repaired.pdf`,
      mimeType: 'application/pdf',
      summary: notes.join(' '),
    };
  } catch {
    notes.push('Direct structure repair failed — rescuing pages via visual reconstruction.');
    const res = await rasterizePdf(file, { scale: 1.7, quality: 0.85, suffix: 'repaired', onProgress });
    res.summary = notes[0] + ' ' + res.summary;
    return res;
  }
}

// ── 7. IMAGES / SCAN TO PDF ───────────────────────────────────────────────────
function loadImageEl(fileOrDataUrl) {
  return new Promise((resolve, reject) => {
    const url = typeof fileOrDataUrl === 'string' ? fileOrDataUrl : URL.createObjectURL(fileOrDataUrl);
    const img = new Image();
    img.onload = () => {
      if (typeof fileOrDataUrl !== 'string') URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e) => {
      if (typeof fileOrDataUrl !== 'string') URL.revokeObjectURL(url);
      reject(new Error('Could not decode image: ' + (e?.message || 'unsupported format')));
    };
    img.src = url;
  });
}

export async function imagesToPdf(items, {
  pageSize = 'a4',
  orientation = 'auto',
  margin = 20,
  fit = 'contain',
  outputName = 'images',
  onProgress,
} = {}) {
  // items: Array<{ file?: File, dataUrl?: string, rotation?: number, filter?: string }>
  const doc = await PDFDocument.create();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const src = item.file || item.dataUrl || item;
    const imgEl = await loadImageEl(src);

    const rot = ((item.rotation || 0) % 360 + 360) % 360;
    const swap = rot === 90 || rot === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? imgEl.naturalHeight : imgEl.naturalWidth;
    canvas.height = swap ? imgEl.naturalWidth : imgEl.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(imgEl, -imgEl.naturalWidth / 2, -imgEl.naturalHeight / 2);
    ctx.restore();

    if (item.filter && item.filter !== 'none' && item.filter !== 'original') {
      applyImageFilter(canvas, item.filter);
    }

    // Clamp overly massive phone camera photos slightly so PDF stays nimble
    let targetCanvas = canvas;
    const maxDim = 2200;
    if (Math.max(canvas.width, canvas.height) > maxDim) {
      const ratio = maxDim / Math.max(canvas.width, canvas.height);
      targetCanvas = document.createElement('canvas');
      targetCanvas.width = Math.round(canvas.width * ratio);
      targetCanvas.height = Math.round(canvas.height * ratio);
      targetCanvas.getContext('2d').drawImage(canvas, 0, 0, targetCanvas.width, targetCanvas.height);
    }

    const { bytes } = await canvasToBytes(targetCanvas, 'image/jpeg', 0.88);
    const pdfImg = await doc.embedJpg(bytes);

    let pw, ph;
    if (pageSize === 'fit') {
      pw = targetCanvas.width * 0.75 + margin * 2;
      ph = targetCanvas.height * 0.75 + margin * 2;
    } else {
      const [bw, bh] = PAGE_SIZES[pageSize] || PAGE_SIZES.a4;
      const isLandscape =
        orientation === 'landscape' ||
        (orientation === 'auto' && targetCanvas.width > targetCanvas.height);
      pw = isLandscape ? Math.max(bw, bh) : Math.min(bw, bh);
      ph = isLandscape ? Math.min(bw, bh) : Math.max(bw, bh);
    }

    const page = doc.addPage([pw, ph]);
    const availW = Math.max(10, pw - margin * 2);
    const availH = Math.max(10, ph - margin * 2);
    const scale =
      fit === 'cover'
        ? Math.max(availW / targetCanvas.width, availH / targetCanvas.height)
        : Math.min(availW / targetCanvas.width, availH / targetCanvas.height);
    const drawW = targetCanvas.width * scale;
    const drawH = targetCanvas.height * scale;
    page.drawImage(pdfImg, {
      x: (pw - drawW) / 2,
      y: (ph - drawH) / 2,
      width: drawW,
      height: drawH,
    });
    onProgress?.(Math.round(((i + 1) / items.length) * 92));
  }

  const outBytes = await doc.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(outBytes),
    filename: `${outputName.replace(/\.pdf$/i, '')}.pdf`,
    mimeType: 'application/pdf',
    summary: `Created ${items.length}-page PDF from ${items.length} image${items.length === 1 ? '' : 's'}.`,
  };
}

// ── 8. PDF TO IMAGES ──────────────────────────────────────────────────────────
export async function pdfToImages(file, { format = 'jpeg', scale = 2, quality = 0.9, range = '', onProgress } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await openPdfDocument(bytes);
  const indices = parsePageRange(range, pdfDoc.numPages);
  if (!indices.length) {
    await pdfDoc.destroy();
    throw new Error('No valid pages selected.');
  }

  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  const ext = format === 'jpeg' ? 'jpg' : format;
  const stem = baseName(file.name);
  const previews = [];

  if (indices.length === 1) {
    const pNum = indices[0] + 1;
    const { canvas } = await renderPageToCanvas(pdfDoc, pNum, { scale, maxDim: 3200 });
    const { blob } = await canvasToBytes(canvas, mime, quality);
    previews.push({ pageNumber: pNum, url: canvas.toDataURL(mime, Math.min(0.75, quality)) });
    await pdfDoc.destroy();
    onProgress?.(100);
    return {
      blob,
      filename: `${stem}_page_${pNum}.${ext}`,
      mimeType: mime,
      previews,
      summary: `Exported page ${pNum} as ${ext.toUpperCase()}.`,
    };
  }

  const zip = new JSZip();
  for (let i = 0; i < indices.length; i++) {
    const pNum = indices[i] + 1;
    const { canvas } = await renderPageToCanvas(pdfDoc, pNum, { scale, maxDim: 2800 });
    const { bytes: imgBytes } = await canvasToBytes(canvas, mime, quality);
    zip.file(`${stem}_page_${String(pNum).padStart(3, '0')}.${ext}`, imgBytes);
    if (i < 6) {
      previews.push({ pageNumber: pNum, url: canvas.toDataURL('image/jpeg', 0.65) });
    }
    onProgress?.(Math.round(((i + 1) / indices.length) * 85));
  }
  await pdfDoc.destroy();
  const zipBlob = await zip.generateAsync({ type: 'blob' });
  onProgress?.(100);
  return {
    blob: zipBlob,
    filename: `${stem}_${ext}_images.zip`,
    mimeType: 'application/zip',
    previews,
    summary: `Exported ${indices.length} pages as ${ext.toUpperCase()} images in a ZIP archive.`,
  };
}

// ── 9. ADD WATERMARK ──────────────────────────────────────────────────────────
export async function watermarkPdf(file, {
  type = 'text',
  text = 'CONFIDENTIAL',
  imageFile = null,
  opacity = 0.25,
  fontSize = 48,
  color = '#4f7cff',
  angle = 45,
  position = 'center',
  tiled = false,
  range = '',
  onProgress,
} = {}) {
  const src = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const total = src.getPageCount();
  const targets = new Set(parsePageRange(range, total));
  const font = await src.embedFont(StandardFonts.HelveticaBold);
  const { r, g, b } = hexToRgbNorm(color);

  let embeddedImg = null;
  if (type === 'image' && imageFile) {
    const imgBytes = await imageFile.arrayBuffer();
    if (/png/i.test(imageFile.type) || /\.png$/i.test(imageFile.name)) {
      embeddedImg = await src.embedPng(imgBytes);
    } else {
      embeddedImg = await src.embedJpg(imgBytes);
    }
  }

  for (let i = 0; i < total; i++) {
    if (!targets.has(i)) continue;
    const page = src.getPage(i);
    const { width, height } = page.getSize();

    if (type === 'image' && embeddedImg) {
      const targetW = Math.min(width * 0.45, fontSize * 4.5);
      const scale = targetW / embeddedImg.width;
      const w = embeddedImg.width * scale;
      const h = embeddedImg.height * scale;
      if (tiled) {
        for (let x = 20; x < width; x += w + 80) {
          for (let y = 20; y < height; y += h + 80) {
            page.drawImage(embeddedImg, { x, y, width: w, height: h, opacity, rotate: degrees(angle) });
          }
        }
      } else {
        let x = (width - w) / 2;
        let y = (height - h) / 2;
        if (position === 'top-left') { x = 36; y = height - h - 36; }
        if (position === 'top-right') { x = width - w - 36; y = height - h - 36; }
        if (position === 'bottom-left') { x = 36; y = 36; }
        if (position === 'bottom-right') { x = width - w - 36; y = 36; }
        page.drawImage(embeddedImg, { x, y, width: w, height: h, opacity, rotate: degrees(angle) });
      }
    } else {
      const label = text || 'WATERMARK';
      const tw = font.widthOfTextAtSize(label, fontSize);
      const th = fontSize;
      if (tiled) {
        const stepX = Math.max(160, tw + 70);
        const stepY = Math.max(130, th + 100);
        for (let x = -40; x < width + 80; x += stepX) {
          for (let y = 0; y < height + 80; y += stepY) {
            page.drawText(label, {
              x, y, size: fontSize, font, color: rgb(r, g, b), opacity, rotate: degrees(angle),
            });
          }
        }
      } else {
        let x = width / 2 - tw / 2;
        let y = height / 2 - th / 2;
        if (angle !== 0 && position === 'center') {
          const rad = (angle * Math.PI) / 180;
          x = width / 2 - (tw / 2) * Math.cos(rad) + (th / 3) * Math.sin(rad);
          y = height / 2 - (tw / 2) * Math.sin(rad) - (th / 3) * Math.cos(rad);
        } else if (position === 'top-left') { x = 36; y = height - th - 36; }
        else if (position === 'top-right') { x = width - tw - 36; y = height - th - 36; }
        else if (position === 'bottom-left') { x = 36; y = 36; }
        else if (position === 'bottom-right') { x = width - tw - 36; y = 36; }

        page.drawText(label, {
          x, y, size: fontSize, font, color: rgb(r, g, b), opacity, rotate: degrees(position === 'center' ? angle : 0),
        });
      }
    }
    onProgress?.(Math.round(((i + 1) / total) * 90));
  }

  const out = await src.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(out),
    filename: `${baseName(file.name)}_watermarked.pdf`,
    mimeType: 'application/pdf',
    summary: `Applied ${tiled ? 'tiled ' : ''}watermark to ${targets.size} page(s).`,
  };
}

// ── 10. PAGE NUMBERS ──────────────────────────────────────────────────────────
export async function pageNumbersPdf(file, {
  position = 'bottom-center',
  format = 'number',
  startAt = 1,
  fontSize = 11,
  margin = 28,
  color = '#334155',
  skipFirst = false,
  onProgress,
} = {}) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const total = doc.getPageCount();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const { r, g, b } = hexToRgbNorm(color);

  for (let i = 0; i < total; i++) {
    if (skipFirst && i === 0) continue;
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const n = startAt + (skipFirst ? i - 1 : i);
    const totalLabel = startAt + total - (skipFirst ? 2 : 1);

    let text = `${n}`;
    if (format === 'page-of') text = `Page ${n} of ${totalLabel}`;
    else if (format === 'slash') text = `${n} / ${totalLabel}`;
    else if (format === 'dash') text = `— ${n} —`;
    else if (format === 'roman') text = toRoman(n);

    const tw = font.widthOfTextAtSize(text, fontSize);
    let x = (width - tw) / 2;
    let y = margin;

    if (position.includes('top')) y = height - margin - fontSize * 0.8;
    if (position.includes('left')) x = margin;
    if (position.includes('right')) x = width - tw - margin;

    page.drawText(text, { x, y, size: fontSize, font, color: rgb(r, g, b) });
    onProgress?.(Math.round(((i + 1) / total) * 90));
  }

  const out = await doc.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(out),
    filename: `${baseName(file.name)}_numbered.pdf`,
    mimeType: 'application/pdf',
    summary: `Added page numbers to ${skipFirst ? Math.max(0, total - 1) : total} page(s).`,
  };
}

// ── 11. CROP PDF ──────────────────────────────────────────────────────────────
export async function cropPdf(file, { top = 5, right = 5, bottom = 5, left = 5, range = '', onProgress } = {}) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const total = doc.getPageCount();
  const targets = new Set(parsePageRange(range, total));

  for (let i = 0; i < total; i++) {
    if (!targets.has(i)) continue;
    const page = doc.getPage(i);
    const { width, height } = page.getSize();
    const l = (Math.min(45, Math.max(0, left)) / 100) * width;
    const r = (Math.min(45, Math.max(0, right)) / 100) * width;
    const t = (Math.min(45, Math.max(0, top)) / 100) * height;
    const b = (Math.min(45, Math.max(0, bottom)) / 100) * height;
    const nw = Math.max(20, width - l - r);
    const nh = Math.max(20, height - t - b);
    page.setCropBox(l, b, nw, nh);
    page.setMediaBox(l, b, nw, nh);
    onProgress?.(Math.round(((i + 1) / total) * 90));
  }

  const out = await doc.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(out),
    filename: `${baseName(file.name)}_cropped.pdf`,
    mimeType: 'application/pdf',
    summary: `Cropped ${targets.size} page(s) (T:${top}% R:${right}% B:${bottom}% L:${left}%).`,
  };
}

// ── 12. METADATA EDITOR ───────────────────────────────────────────────────────
export async function readMetadata(file) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  return {
    title: doc.getTitle() || '',
    author: doc.getAuthor() || '',
    subject: doc.getSubject() || '',
    keywords: (doc.getKeywords() || '').toString(),
    creator: doc.getCreator() || '',
    producer: doc.getProducer() || '',
    pageCount: doc.getPageCount(),
  };
}

export async function updateMetadata(file, meta, { wipe = false, onProgress } = {}) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  onProgress?.(50);
  if (wipe) {
    doc.setTitle('');
    doc.setAuthor('');
    doc.setSubject('');
    doc.setKeywords([]);
    doc.setCreator('');
    doc.setProducer('');
  } else {
    doc.setTitle(meta.title || '');
    doc.setAuthor(meta.author || '');
    doc.setSubject(meta.subject || '');
    const kws = (meta.keywords || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    doc.setKeywords(kws);
    if (meta.creator) doc.setCreator(meta.creator);
    if (meta.producer) doc.setProducer(meta.producer);
  }
  const out = await doc.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(out),
    filename: `${baseName(file.name)}_${wipe ? 'cleaned' : 'metadata'}.pdf`,
    mimeType: 'application/pdf',
    summary: wipe ? 'Stripped all document metadata for privacy.' : 'Updated PDF metadata properties.',
  };
}

// ── 13. PROTECT PDF (REAL 128-bit RC4) ────────────────────────────────────────
export async function protectPdf(file, {
  userPassword,
  ownerPassword,
  allowPrinting = true,
  allowCopying = false,
  allowModifying = false,
  allowAnnotating = true,
  onProgress,
} = {}) {
  if (!userPassword) throw new Error('Please enter a password to encrypt the PDF.');
  onProgress?.(20);
  const raw = new Uint8Array(await file.arrayBuffer());
  // Re-save through pdf-lib first to normalize xref/object streams for maximum compatibility
  let normalized = raw;
  try {
    const cleanDoc = await PDFDocument.load(raw, { ignoreEncryption: false });
    normalized = await cleanDoc.save({ useObjectStreams: false });
  } catch (err) {
    if (/encrypt/i.test(err?.message || '')) {
      throw new Error('This PDF is already password-protected. Unlock it first.', { cause: err });
    }
  }
  onProgress?.(55);
  const encrypted = await encryptPDF(normalized, userPassword, {
    ownerPassword: ownerPassword || `${userPassword}_owner`,
    allowPrinting,
    allowCopying,
    allowModifying,
    allowAnnotating,
    allowFillingForms: allowAnnotating,
    allowHighQualityPrint: allowPrinting,
    allowExtraction: allowCopying,
    allowAssembly: allowModifying,
  });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(encrypted),
    filename: `${baseName(file.name)}_protected.pdf`,
    mimeType: 'application/pdf',
    summary: 'Encrypted with 128-bit RC4 password protection.',
  };
}

// ── 14. UNLOCK PDF ────────────────────────────────────────────────────────────
export async function unlockPdf(file, { password = '', onProgress } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let pdfDoc;
  try {
    pdfDoc = await openPdfDocument(bytes, password);
  } catch (err) {
    if (err?.name === 'PasswordException') {
      throw new Error(
        password
          ? 'Incorrect password. Please double-check and try again.'
          : 'This PDF requires a password to open. Enter the password below.',
        { cause: err }
      );
    }
    throw err;
  }

  const out = await PDFDocument.create();
  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const { canvas, baseWidth, baseHeight } = await renderPageToCanvas(pdfDoc, i, {
      scale: 2.0,
      maxDim: 2600,
    });
    const { bytes: jpg } = await canvasToBytes(canvas, 'image/jpeg', 0.92);
    const img = await out.embedJpg(jpg);
    const p = out.addPage([baseWidth, baseHeight]);
    p.drawImage(img, { x: 0, y: 0, width: baseWidth, height: baseHeight });
    onProgress?.(Math.round((i / pdfDoc.numPages) * 92));
  }
  await pdfDoc.destroy();
  const outBytes = await out.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(outBytes),
    filename: `${baseName(file.name)}_unlocked.pdf`,
    mimeType: 'application/pdf',
    summary: `Removed password protection from ${out.getPageCount()} page(s).`,
  };
}

// ── 15. SIGN PDF (interactive placements) ─────────────────────────────────────
/**
 * placements: Array<{ pageIndex, xPct, yPct, wPct, hPct, dataUrl, dateLabel? }>
 */
export async function applySignaturesPdf(file, placements, { onProgress } = {}) {
  if (!placements.length) throw new Error('Add and place at least one signature on a page.');
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < placements.length; i++) {
    const pl = placements[i];
    const page = doc.getPage(pl.pageIndex);
    const { width, height } = page.getSize();
    const res = await fetch(pl.dataUrl);
    const imgBytes = await res.arrayBuffer();
    const img = await doc.embedPng(imgBytes);
    const w = (pl.wPct / 100) * width;
    const h = (pl.hPct / 100) * height;
    const x = (pl.xPct / 100) * width;
    const y = height - ((pl.yPct / 100) * height) - h;
    page.drawImage(img, { x, y, width: w, height: h });

    if (pl.dateLabel) {
      page.drawText(pl.dateLabel, {
        x,
        y: Math.max(8, y - 12),
        size: 8.5,
        font,
        color: rgb(0.25, 0.3, 0.4),
      });
    }
    onProgress?.(Math.round(((i + 1) / placements.length) * 90));
  }

  const out = await doc.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(out),
    filename: `${baseName(file.name)}_signed.pdf`,
    mimeType: 'application/pdf',
    summary: `Placed ${placements.length} signature${placements.length === 1 ? '' : 's'} onto document.`,
  };
}

// ── 16. EDIT & ANNOTATE PDF (canvas overlay baked cleanly) ────────────────────
/**
 * pageOverlays: Record<number (0-based pageIndex), Array<annotation>>
 * annotation normalized 0..1 coordinates
 */
export async function applyAnnotationsPdf(file, pageOverlays, { onProgress } = {}) {
  const doc = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const total = doc.getPageCount();
  let count = 0;

  for (let pIdx = 0; pIdx < total; pIdx++) {
    const items = pageOverlays[pIdx] || [];
    if (!items.length) continue;
    const page = doc.getPage(pIdx);
    const { width, height } = page.getSize();

    for (const item of items) {
      count += 1;
      const { r, g, b } = hexToRgbNorm(item.color || '#ef4444');
      const col = rgb(r, g, b);
      const sw = Math.max(1, (item.strokeWidth || 3) * (width / 600));

      if (item.type === 'text') {
        const fs = Math.max(8, (item.fontSize || 18) * (width / 600));
        page.drawText(item.text || '', {
          x: item.x * width,
          y: height - item.y * height - fs,
          size: fs,
          font,
          color: col,
        });
      } else if (item.type === 'rect' || item.type === 'highlight') {
        const rx = Math.min(item.x, item.x2) * width;
        const ryTop = Math.min(item.y, item.y2) * height;
        const rw = Math.abs(item.x2 - item.x) * width;
        const rh = Math.abs(item.y2 - item.y) * height;
        if (item.type === 'highlight') {
          page.drawRectangle({
            x: rx,
            y: height - ryTop - rh,
            width: rw,
            height: rh,
            color: col,
            opacity: 0.32,
          });
        } else {
          page.drawRectangle({
            x: rx,
            y: height - ryTop - rh,
            width: rw,
            height: rh,
            borderColor: col,
            borderWidth: sw,
          });
        }
      } else if (item.type === 'circle') {
        const cx = ((item.x + item.x2) / 2) * width;
        const cy = height - ((item.y + item.y2) / 2) * height;
        const rx = Math.abs(item.x2 - item.x) * width * 0.5;
        const ry = Math.abs(item.y2 - item.y) * height * 0.5;
        page.drawEllipse({
          x: cx,
          y: cy,
          xScale: Math.max(1, rx),
          yScale: Math.max(1, ry),
          borderColor: col,
          borderWidth: sw,
        });
      } else if (item.type === 'line' || item.type === 'arrow') {
        const sx = item.x * width;
        const sy = height - item.y * height;
        const ex = item.x2 * width;
        const ey = height - item.y2 * height;
        page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, color: col, thickness: sw });
        if (item.type === 'arrow') {
          const ang = Math.atan2(ey - sy, ex - sx);
          const head = Math.max(8, sw * 4);
          page.drawLine({
            start: { x: ex, y: ey },
            end: { x: ex - head * Math.cos(ang - 0.45), y: ey - head * Math.sin(ang - 0.45) },
            color: col,
            thickness: sw,
          });
          page.drawLine({
            start: { x: ex, y: ey },
            end: { x: ex - head * Math.cos(ang + 0.45), y: ey - head * Math.sin(ang + 0.45) },
            color: col,
            thickness: sw,
          });
        }
      } else if (item.type === 'draw' && item.points?.length > 1) {
        for (let k = 1; k < item.points.length; k++) {
          const p0 = item.points[k - 1];
          const p1 = item.points[k];
          page.drawLine({
            start: { x: p0.x * width, y: height - p0.y * height },
            end: { x: p1.x * width, y: height - p1.y * height },
            color: col,
            thickness: sw,
          });
        }
      }
    }
    onProgress?.(Math.round(((pIdx + 1) / total) * 90));
  }

  const out = await doc.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(out),
    filename: `${baseName(file.name)}_edited.pdf`,
    mimeType: 'application/pdf',
    summary: `Applied ${count} annotation${count === 1 ? '' : 's'} to document.`,
  };
}

// ── 17. PERMANENT REDACT PDF (RASTERIZED) ─────────────────────────────────────
/**
 * redactionsByPage: Record<number (0-based), Array<{ x, y, w, h }>> (normalized 0..1)
 */
export async function applyRedactionsPdf(file, redactionsByPage, { redactColor = '#000000', onProgress } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await openPdfDocument(bytes);
  const out = await PDFDocument.create();
  let totalBoxes = 0;

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const pIdx = i - 1;
    const boxes = redactionsByPage[pIdx] || [];
    const { canvas, baseWidth, baseHeight } = await renderPageToCanvas(pdfDoc, i, {
      scale: 2.0,
      maxDim: 2400,
    });
    if (boxes.length) {
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = redactColor;
      for (const b of boxes) {
        totalBoxes += 1;
        ctx.fillRect(
          b.x * canvas.width,
          b.y * canvas.height,
          b.w * canvas.width,
          b.h * canvas.height
        );
      }
    }
    const { bytes: jpg } = await canvasToBytes(canvas, 'image/jpeg', 0.9);
    const img = await out.embedJpg(jpg);
    const p = out.addPage([baseWidth, baseHeight]);
    p.drawImage(img, { x: 0, y: 0, width: baseWidth, height: baseHeight });
    onProgress?.(Math.round((i / pdfDoc.numPages) * 92));
  }
  await pdfDoc.destroy();
  const outBytes = await out.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: bytesToPdfBlob(outBytes),
    filename: `${baseName(file.name)}_redacted.pdf`,
    mimeType: 'application/pdf',
    summary: `Permanently redacted ${totalBoxes} region(s) and rasterized all pages so hidden text cannot be recovered.`,
  };
}

/**
 * Scan PDF text items for common sensitive PII patterns and return normalized redaction boxes.
 */
export async function detectPiiRedactions(file, patterns = { email: true, phone: true, card: true, id: true }) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await openPdfDocument(bytes);
  const found = {};
  let totalMatches = 0;

  const regexList = [];
  if (patterns.email) regexList.push(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
  if (patterns.phone) regexList.push(/(?:\+?\d[\d\s\-()]{8,16}\d)/g);
  if (patterns.card) regexList.push(/\b(?:\d[ -]*?){13,16}\b/g);
  if (patterns.id) regexList.push(/\b\d{3}-\d{2}-\d{4}\b|\b\d{4}\s\d{4}\s\d{4}\b|\b[A-Z]{5}\d{4}[A-Z]\b/g);

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const vp = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const boxes = [];
    for (const item of tc.items) {
      if (!item.str) continue;
      for (const rx of regexList) {
        rx.lastIndex = 0;
        if (rx.test(item.str)) {
          const h = Math.max(10, Math.abs(item.transform[0]) || Math.abs(item.height) || 12);
          const x = item.transform[4] / vp.width;
          const yTop = (vp.height - item.transform[5] - h) / vp.height;
          const w = Math.max(0.05, (item.width || item.str.length * h * 0.55) / vp.width);
          boxes.push({
            x: Math.max(0, x - 0.004),
            y: Math.max(0, yTop - 0.003),
            w: Math.min(1 - x, w + 0.008),
            h: Math.min(1 - yTop, (h / vp.height) + 0.008),
          });
          totalMatches += 1;
          break;
        }
      }
    }
    if (boxes.length) found[i - 1] = boxes;
  }

  await pdfDoc.destroy();
  return { redactionsByPage: found, totalMatches };
}
