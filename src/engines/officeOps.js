import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import html2canvas from 'html2canvas';
import { Document as DocxDocument, Packer, Paragraph, TextRun, HeadingLevel, PageBreak } from 'docx';
import PptxGenJS from 'pptxgenjs';
import { openPdfDocument, renderPageToCanvas, extractStructuredPages, canvasToBytes } from './pdfjs.js';
import { baseName, parsePageRange } from '../utils/platform.js';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeHtml(html) {
  // Strip <script> and event handlers before rendering inside a temporary container
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<iframe[\s\S]*?<\/iframe>/gi, '')
    .replace(/\son\w+="[^"]*"/gi, '')
    .replace(/\son\w+='[^']*'/gi, '');
}

/**
 * Render rich HTML string into a crisp paginated PDF using offscreen DOM + html2canvas + pdf-lib.
 */
export async function htmlStringToPdfBytes(html, {
  pageSize = 'a4',
  orientation = 'portrait',
  margin = 32,
  onProgress,
} = {}) {
  const sizes = {
    a4: [595.28, 841.89],
    letter: [612, 792],
    legal: [612, 1008],
  };
  let [pw, ph] = sizes[pageSize] || sizes.a4;
  if (orientation === 'landscape') [pw, ph] = [Math.max(pw, ph), Math.min(pw, ph)];

  const contentWidthPx = Math.round(((pw - margin * 2) / 72) * 96);
  const pageContentHeightPx = Math.round(((ph - margin * 2) / 72) * 96);

  const host = document.createElement('div');
  host.style.cssText = `
    position: fixed;
    left: -12000px;
    top: 0;
    width: ${contentWidthPx}px;
    background: #ffffff;
    color: #111827;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    font-size: 13.5px;
    line-height: 1.55;
    padding: 4px;
    box-sizing: border-box;
    word-break: break-word;
  `;

  host.innerHTML = `
    <style>
      .pf-doc h1 { font-size: 24px; margin: 0 0 12px; color: #0f172a; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px; }
      .pf-doc h2 { font-size: 18px; margin: 18px 0 8px; color: #1e293b; }
      .pf-doc h3 { font-size: 15px; margin: 14px 0 6px; color: #334155; }
      .pf-doc p { margin: 0 0 10px; }
      .pf-doc ul, .pf-doc ol { margin: 0 0 10px 22px; }
      .pf-doc li { margin-bottom: 4px; }
      .pf-doc table { width: 100%; border-collapse: collapse; margin: 12px 0; font-size: 11px; }
      .pf-doc th, .pf-doc td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
      .pf-doc th { background: #f1f5f9; font-weight: 700; color: #0f172a; }
      .pf-doc tr:nth-child(even) td { background: #f8fafc; }
      .pf-doc pre, .pf-doc code { font-family: ui-monospace, Menlo, monospace; background: #f1f5f9; padding: 2px 5px; border-radius: 4px; font-size: 12px; }
      .pf-doc pre { padding: 10px; overflow: hidden; white-space: pre-wrap; }
      .pf-doc blockquote { border-left: 3px solid #4f7cff; padding-left: 12px; color: #475569; margin: 10px 0; }
      .pf-doc img { max-width: 100%; height: auto; }
    </style>
    <div class="pf-doc">${sanitizeHtml(html)}</div>
  `;

  document.body.appendChild(host);
  onProgress?.(25);

  try {
    const canvas = await html2canvas(host, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: contentWidthPx,
    });
    onProgress?.(65);

    const doc = await PDFDocument.create();
    const scaleFactor = canvas.width / contentWidthPx;
    const sliceHeightPx = Math.max(200, Math.floor(pageContentHeightPx * scaleFactor));
    const totalHeight = canvas.height;
    let y = 0;

    while (y < totalHeight) {
      const h = Math.min(sliceHeightPx, totalHeight - y);
      const slice = document.createElement('canvas');
      slice.width = canvas.width;
      slice.height = h;
      const ctx = slice.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, slice.width, slice.height);
      ctx.drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);

      const { bytes: jpg } = await canvasToBytes(slice, 'image/jpeg', 0.92);
      const img = await doc.embedJpg(jpg);
      const page = doc.addPage([pw, ph]);
      const drawW = pw - margin * 2;
      const drawH = (h / canvas.width) * drawW;
      page.drawImage(img, {
        x: margin,
        y: ph - margin - drawH,
        width: drawW,
        height: drawH,
      });
      y += h;
      onProgress?.(Math.min(95, 65 + Math.round((y / totalHeight) * 30)));
    }

    return await doc.save({ useObjectStreams: true });
  } finally {
    host.remove();
  }
}

export function simpleMarkdownToHtml(md) {
  let text = escapeHtml(md || '');
  text = text.replace(/^### (.+)$/gm, '<h3>$1</h3>');
  text = text.replace(/^## (.+)$/gm, '<h2>$1</h2>');
  text = text.replace(/^# (.+)$/gm, '<h1>$1</h1>');
  text = text.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/\*(.+?)\*/g, '<em>$1</em>');
  text = text.replace(/`([^`]+)`/g, '<code>$1</code>');
  text = text.replace(/^[-*] (.+)$/gm, '<li>$1</li>');
  text = text.replace(/(<li>.*<\/li>\n?)+/g, (m) => `<ul>${m}</ul>`);
  text = text.replace(/\n{2,}/g, '</p><p>');
  text = text.replace(/\n/g, '<br/>');
  return `<p>${text}</p>`;
}

// ── WORD TO PDF ───────────────────────────────────────────────────────────────
export async function wordToPdf(file, { pageSize = 'a4', orientation = 'portrait', onProgress } = {}) {
  const name = file.name.toLowerCase();
  let html;

  if (name.endsWith('.docx')) {
    const ab = await file.arrayBuffer();
    const res = await mammoth.convertToHtml({ arrayBuffer: ab });
    html = res.value || '<p>(Empty document)</p>';
  } else if (name.endsWith('.md')) {
    html = simpleMarkdownToHtml(await file.text());
  } else if (name.endsWith('.txt')) {
    html = `<h1>${escapeHtml(baseName(file.name))}</h1><pre style="white-space:pre-wrap;background:none;padding:0;font-family:inherit;font-size:13px;">${escapeHtml(await file.text())}</pre>`;
  } else {
    throw new Error('Legacy binary .doc files require resaving as .docx first. .docx, .md, and .txt are supported directly on-device.');
  }

  onProgress?.(20);
  const bytes = await htmlStringToPdfBytes(html, { pageSize, orientation, onProgress });
  onProgress?.(100);
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    filename: `${baseName(file.name)}.pdf`,
    mimeType: 'application/pdf',
    summary: `Converted ${file.name} to a formatted PDF.`,
  };
}

// ── EXCEL TO PDF ──────────────────────────────────────────────────────────────
export async function excelToPdf(file, { orientation = 'landscape', pageSize = 'a4', sheetName = '__all__', onProgress } = {}) {
  const ab = await file.arrayBuffer();
  const wb = XLSX.read(ab, { type: 'array' });
  const names = sheetName === '__all__' ? wb.SheetNames : wb.SheetNames.filter((n) => n === sheetName);
  if (!names.length) throw new Error('No worksheets found in spreadsheet.');

  const sections = names.map((sn) => {
    const sheet = wb.Sheets[sn];
    const tableHtml = XLSX.utils.sheet_to_html(sheet, { editable: false });
    return `<h2>${escapeHtml(sn)}</h2>${tableHtml}`;
  });

  const html = `<h1>${escapeHtml(baseName(file.name))}</h1>${sections.join('<div style="height:18px"></div>')}`;
  onProgress?.(20);
  const bytes = await htmlStringToPdfBytes(html, { pageSize, orientation, margin: 22, onProgress });
  onProgress?.(100);
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    filename: `${baseName(file.name)}.pdf`,
    mimeType: 'application/pdf',
    summary: `Rendered ${names.length} worksheet(s) to PDF.`,
  };
}

export async function listExcelSheets(file) {
  const ab = await file.arrayBuffer();
  const wb = XLSX.read(ab, { type: 'array' });
  return wb.SheetNames || [];
}

// ── POWERPOINT TO PDF (PPTX XML parser) ───────────────────────────────────────
export async function pptToPdf(file, { onProgress } = {}) {
  if (!/\.pptx$/i.test(file.name)) {
    throw new Error('Please upload a .pptx file (legacy binary .ppt is not supported offline).');
  }
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const slideFiles = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });

  if (!slideFiles.length) throw new Error('No slides found inside this .pptx archive.');

  const out = await PDFDocument.create();
  const slideW = 960;
  const slideH = 540;
  const bold = await out.embedFont(StandardFonts.HelveticaBold);
  const regular = await out.embedFont(StandardFonts.Helvetica);

  for (let i = 0; i < slideFiles.length; i++) {
    const xmlStr = await zip.files[slideFiles[i]].async('string');
    const parser = new DOMParser();
    const xml = parser.parseFromString(xmlStr, 'application/xml');

    // Collect paragraph texts
    const paras = Array.from(xml.getElementsByTagName('a:p'))
      .map((p) =>
        Array.from(p.getElementsByTagName('a:t'))
          .map((t) => t.textContent || '')
          .join('')
          .trim()
      )
      .filter(Boolean);

    // Check slide rels for embedded image
    const slideNum = slideFiles[i].match(/\d+/)?.[0];
    let embeddedImg = null;
    const relPath = `ppt/slides/_rels/slide${slideNum}.xml.rels`;
    if (zip.files[relPath]) {
      try {
        const relXml = parser.parseFromString(await zip.files[relPath].async('string'), 'application/xml');
        const rels = Array.from(relXml.getElementsByTagName('Relationship'));
        const imgRel = rels.find((r) => /image/i.test(r.getAttribute('Type') || ''));
        if (imgRel) {
          const target = (imgRel.getAttribute('Target') || '').replace(/^\.\.\//, 'ppt/');
          const f = zip.files[target];
          if (f) {
            const imgBytes = await f.async('uint8array');
            if (/\.png$/i.test(target)) embeddedImg = await out.embedPng(imgBytes);
            else if (/\.jpe?g$/i.test(target)) embeddedImg = await out.embedJpg(imgBytes);
          }
        }
      } catch {
        // ignore optional image
      }
    }

    const page = out.addPage([slideW, slideH]);
    // Crisp dark-header slide template
    page.drawRectangle({ x: 0, y: 0, width: slideW, height: slideH, color: rgb(0.98, 0.99, 1) });
    page.drawRectangle({ x: 0, y: slideH - 12, width: slideW, height: 12, color: rgb(0.31, 0.49, 1) });

    const title = (paras[0] || `Slide ${i + 1}`).replace(/[^\x20-\x7E]/g, ' ');
    const bullets = paras.slice(1).map((b) => b.replace(/[^\x20-\x7E]/g, ' '));

    page.drawText(title.slice(0, 72), {
      x: 52,
      y: slideH - 86,
      size: 30,
      font: bold,
      color: rgb(0.06, 0.09, 0.16),
      maxWidth: slideW - 104,
    });
    page.drawLine({
      start: { x: 52, y: slideH - 104 },
      end: { x: slideW - 52, y: slideH - 104 },
      color: rgb(0.85, 0.89, 0.94),
      thickness: 1.5,
    });

    const textWidth = embeddedImg ? slideW * 0.52 : slideW - 104;
    let yCursor = slideH - 146;
    for (const line of bullets) {
      if (yCursor < 56) break;
      const clipped = line.slice(0, 140);
      page.drawText(`• ${clipped}`, {
        x: 56,
        y: yCursor,
        size: 16,
        font: regular,
        color: rgb(0.2, 0.25, 0.33),
        maxWidth: textWidth,
        lineHeight: 22,
      });
      yCursor -= Math.max(30, Math.ceil(clipped.length / (embeddedImg ? 38 : 74)) * 22 + 10);
    }

    if (embeddedImg) {
      const boxW = slideW * 0.36;
      const boxH = slideH * 0.6;
      const scale = Math.min(boxW / embeddedImg.width, boxH / embeddedImg.height);
      const dw = embeddedImg.width * scale;
      const dh = embeddedImg.height * scale;
      page.drawImage(embeddedImg, {
        x: slideW - 52 - dw,
        y: (slideH - 104 - dh) / 2 + 24,
        width: dw,
        height: dh,
      });
    }

    page.drawText(`${i + 1} / ${slideFiles.length}`, {
      x: slideW - 92,
      y: 22,
      size: 11,
      font: regular,
      color: rgb(0.45, 0.52, 0.62),
    });

    onProgress?.(Math.round(((i + 1) / slideFiles.length) * 90));
  }

  const outBytes = await out.save({ useObjectStreams: true });
  onProgress?.(100);
  return {
    blob: new Blob([outBytes], { type: 'application/pdf' }),
    filename: `${baseName(file.name)}.pdf`,
    mimeType: 'application/pdf',
    summary: `Converted ${slideFiles.length} slide(s) from PPTX to PDF.`,
  };
}

// ── HTML / MARKDOWN TO PDF ────────────────────────────────────────────────────
export async function htmlToPdf({ file, rawHtml, mode = 'html', pageSize = 'a4', orientation = 'portrait', onProgress }) {
  let content = rawHtml || '';
  let stem = 'webpage';
  if (file) {
    stem = baseName(file.name);
    content = await file.text();
    if (/\.md$/i.test(file.name)) mode = 'markdown';
  }
  if (!content.trim()) throw new Error('Upload an HTML/Markdown file or enter content to convert.');
  const html = mode === 'markdown' ? simpleMarkdownToHtml(content) : content;
  const bytes = await htmlStringToPdfBytes(html, { pageSize, orientation, onProgress });
  onProgress?.(100);
  return {
    blob: new Blob([bytes], { type: 'application/pdf' }),
    filename: `${stem}.pdf`,
    mimeType: 'application/pdf',
    summary: `Rendered ${mode === 'markdown' ? 'Markdown' : 'HTML'} content into PDF.`,
  };
}

// ── PDF TO WORD (.docx) ───────────────────────────────────────────────────────
export async function pdfToWord(file, { onProgress } = {}) {
  const pages = await extractStructuredPages(file, { onProgress: (p) => onProgress?.(Math.round(p * 0.7)) });
  const children = [];

  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (i > 0) children.push(new Paragraph({ children: [new PageBreak()] }));
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        children: [new TextRun({ text: `Page ${p.pageNumber}`, color: '64748b', size: 18 })],
      })
    );
    if (!p.lines.length) {
      children.push(
        new Paragraph({
          children: [new TextRun({ text: '(No embedded text found on this page — try OCR PDF first if this is a scan.)', italics: true, color: '94a3b8' })],
        })
      );
    } else {
      for (const line of p.lines) {
        const isHeading = line.length < 72 && /^[A-Z0-9][^.!?]*$/.test(line) && line.split(' ').length <= 8;
        children.push(
          new Paragraph({
            heading: isHeading ? HeadingLevel.HEADING_2 : undefined,
            spacing: { after: 100 },
            children: [new TextRun({ text: line, size: isHeading ? 26 : 22 })],
          })
        );
      }
    }
  }

  const doc = new DocxDocument({ sections: [{ children }] });
  const blob = await Packer.toBlob(doc);
  onProgress?.(100);
  const words = pages.reduce((acc, p) => acc + (p.text ? p.text.split(/\s+/).filter(Boolean).length : 0), 0);
  return {
    blob,
    filename: `${baseName(file.name)}.docx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    summary: `Exported ${pages.length} page(s) (~${words} words) to an editable Word (.docx) document.`,
  };
}

// ── PDF TO POWERPOINT (.pptx) ─────────────────────────────────────────────────
export async function pdfToPpt(file, { includeNotes = true, onProgress } = {}) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const pdfDoc = await openPdfDocument(bytes);
  const pptx = new PptxGenJS();
  pptx.title = baseName(file.name);
  pptx.author = 'PDFForge';

  const firstPage = await pdfDoc.getPage(1);
  const vp1 = firstPage.getViewport({ scale: 1 });
  const isWide = vp1.width >= vp1.height;
  pptx.layout = isWide ? 'LAYOUT_16x9' : 'LAYOUT_4x3';
  const slideW = isWide ? 10 : 10;
  const slideH = isWide ? 5.625 : 7.5;

  for (let i = 1; i <= pdfDoc.numPages; i++) {
    const page = await pdfDoc.getPage(i);
    const { canvas } = await renderPageToCanvas(pdfDoc, i, { scale: 1.5, maxDim: 1600 });
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    const slide = pptx.addSlide();
    const ratio = Math.min(slideW / canvas.width, slideH / canvas.height);
    const w = canvas.width * ratio;
    const h = canvas.height * ratio;
    slide.addImage({
      data: dataUrl,
      x: (slideW - w) / 2,
      y: (slideH - h) / 2,
      w,
      h,
    });
    if (includeNotes) {
      const tc = await page.getTextContent();
      const text = tc.items.map((it) => it.str || '').join(' ').trim();
      if (text) slide.addNotes(text.slice(0, 4000));
    }
    onProgress?.(Math.round((i / pdfDoc.numPages) * 85));
  }

  await pdfDoc.destroy();
  const blob = await pptx.write({ outputType: 'blob' });
  onProgress?.(100);
  return {
    blob,
    filename: `${baseName(file.name)}.pptx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    summary: `Built ${pptx.slides.length || 'all'}-slide PowerPoint (.pptx) deck with speaker notes.`,
  };
}

// ── PDF TO EXCEL (.xlsx / .csv) ───────────────────────────────────────────────
export async function pdfToExcel(file, { format = 'xlsx', onProgress } = {}) {
  const pages = await extractStructuredPages(file, { onProgress: (p) => onProgress?.(Math.round(p * 0.7)) });
  const wb = XLSX.utils.book_new();
  let totalRows = 0;

  for (const page of pages) {
    // Cluster X positions into rough column gaps
    const rows = page.rawLines.map((line) => {
      line.items.sort((a, b) => a.x - b.x);
      const cells = [];
      let cur = '';
      let prevEnd = null;
      for (const it of line.items) {
        const gap = prevEnd === null ? 0 : it.x - prevEnd;
        if (prevEnd !== null && gap > Math.max(12, it.h * 1.15)) {
          cells.push(cur.trim());
          cur = it.str;
        } else {
          if (prevEnd !== null && gap > Math.max(2, it.h * 0.2) && !cur.endsWith(' ')) cur += ' ';
          cur += it.str;
        }
        prevEnd = it.x + it.w;
      }
      if (cur.trim()) cells.push(cur.trim());
      return cells;
    });

    totalRows += rows.length;
    const ws = XLSX.utils.aoa_to_sheet(rows.length ? rows : [['(No text detected)']]);
    XLSX.utils.book_append_sheet(wb, ws, `Page_${page.pageNumber}`);
  }

  onProgress?.(100);
  if (format === 'csv') {
    const csvParts = wb.SheetNames.map((sn) => `# ${sn}\n${XLSX.utils.sheet_to_csv(wb.Sheets[sn])}`);
    return {
      blob: new Blob([csvParts.join('\n\n')], { type: 'text/csv;charset=utf-8' }),
      filename: `${baseName(file.name)}.csv`,
      mimeType: 'text/csv',
      textPreview: csvParts.join('\n\n').slice(0, 6000),
      summary: `Extracted ${totalRows} rows across ${pages.length} page(s) to CSV.`,
    };
  }

  const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const firstPreview = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]]);
  return {
    blob: new Blob([arr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    filename: `${baseName(file.name)}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    textPreview: firstPreview.slice(0, 4000),
    summary: `Extracted ${totalRows} rows across ${pages.length} worksheet(s) into Excel (.xlsx).`,
  };
}

// ── PDF TO TEXT / MARKDOWN ────────────────────────────────────────────────────
export async function pdfToText(file, { format = 'txt', onProgress } = {}) {
  const pages = await extractStructuredPages(file, { onProgress });
  const text = pages
    .map((p) =>
      format === 'md'
        ? `## Page ${p.pageNumber}\n\n${p.text || '*(No embedded text on this page)*'}`
        : `--- Page ${p.pageNumber} ---\n${p.text || '(No embedded text on this page)'}`
    )
    .join('\n\n');
  const words = text.split(/\s+/).filter(Boolean).length;
  const ext = format === 'md' ? 'md' : 'txt';
  return {
    blob: new Blob([text], { type: format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8' }),
    filename: `${baseName(file.name)}.${ext}`,
    mimeType: format === 'md' ? 'text/markdown' : 'text/plain',
    textPreview: text,
    summary: `Extracted ${words} words from ${pages.length} page(s).`,
  };
}

// ── OCR PDF (EMBEDDED TEXT + TESSERACT.JS FOR SCANS) ──────────────────────────
export async function ocrPdf(file, {
  lang = 'eng',
  forceOcr = false,
  range = '',
  outputFormat = 'searchable-pdf',
  onProgress,
  onStatus,
} = {}) {
  const isImage = /^image\//.test(file.type) || /\.(png|jpe?g|webp|bmp)$/i.test(file.name);
  const extractedPages = [];

  let tesseractWorker = null;
  const getWorker = async () => {
    if (tesseractWorker) return tesseractWorker;
    onStatus?.('Loading OCR engine… (first run downloads language model)');
    const { createWorker } = await import('tesseract.js');
    tesseractWorker = await createWorker(lang, 1, {
      logger: (m) => {
        if (m.status === 'recognizing text') {
          onStatus?.(`Recognizing text… ${Math.round((m.progress || 0) * 100)}%`);
        }
      },
    });
    return tesseractWorker;
  };

  try {
    if (isImage) {
      const worker = await getWorker();
      onStatus?.('Running OCR on image…');
      const { data } = await worker.recognize(file);
      onProgress?.(85);
      extractedPages.push({
        pageNumber: 1,
        text: (data.text || '').trim(),
        lines: (data.text || '').split('\n').filter(Boolean),
        width: 595.28,
        height: 841.89,
      });

      if (outputFormat === 'searchable-pdf') {
        const doc = await PDFDocument.create();
        const font = await doc.embedFont(StandardFonts.Helvetica);
        const imgUrl = URL.createObjectURL(file);
        const imgEl = await new Promise((res, rej) => {
          const im = new Image();
          im.onload = () => res(im);
          im.onerror = rej;
          im.src = imgUrl;
        });
        const cv = document.createElement('canvas');
        cv.width = imgEl.naturalWidth;
        cv.height = imgEl.naturalHeight;
        cv.getContext('2d').drawImage(imgEl, 0, 0);
        URL.revokeObjectURL(imgUrl);
        const { bytes: jpg } = await canvasToBytes(cv, 'image/jpeg', 0.9);
        const emb = await doc.embedJpg(jpg);
        const page = doc.addPage([cv.width * 0.75, cv.height * 0.75]);
        page.drawImage(emb, { x: 0, y: 0, width: page.getWidth(), height: page.getHeight() });
        const safeText = (data.text || '').replace(/[^\x20-\x7E\n]/g, ' ');
        safeText.split('\n').slice(0, 80).forEach((ln, idx) => {
          page.drawText(ln, {
            x: 16,
            y: Math.max(12, page.getHeight() - 24 - idx * 14),
            size: 10,
            font,
            opacity: 0.01,
          });
        });
        const pdfBytes = await doc.save({ useObjectStreams: true });
        onProgress?.(100);
        return {
          blob: new Blob([pdfBytes], { type: 'application/pdf' }),
          filename: `${baseName(file.name)}_ocr.pdf`,
          mimeType: 'application/pdf',
          textPreview: extractedPages[0].text,
          summary: `OCR completed (${extractedPages[0].text.split(/\s+/).filter(Boolean).length} words recognized).`,
        };
      }
    } else {
      const srcBytes = new Uint8Array(await file.arrayBuffer());
      const pdfDoc = await openPdfDocument(srcBytes);
      const indices = parsePageRange(range, pdfDoc.numPages);
      const outDoc = outputFormat === 'searchable-pdf' ? await PDFDocument.create() : null;
      const font = outDoc ? await outDoc.embedFont(StandardFonts.Helvetica) : null;

      for (let k = 0; k < indices.length; k++) {
        const pNum = indices[k] + 1;
        const page = await pdfDoc.getPage(pNum);
        const tc = await page.getTextContent();
        let text = tc.items.map((it) => it.str || '').join(' ').trim();
        let pageCanvas = null;

        if (forceOcr || text.length < 25) {
          onStatus?.(`OCR scanning page ${pNum} of ${pdfDoc.numPages}…`);
          const rendered = await renderPageToCanvas(pdfDoc, pNum, { scale: 2.0, maxDim: 2200 });
          pageCanvas = rendered.canvas;
          const worker = await getWorker();
          const { data } = await worker.recognize(pageCanvas);
          text = (data.text || '').trim();
        } else {
          onStatus?.(`Extracted embedded text from page ${pNum}`);
        }

        extractedPages.push({ pageNumber: pNum, text });

        if (outDoc) {
          const vp = page.getViewport({ scale: 1 });
          if (!pageCanvas) {
            const rendered = await renderPageToCanvas(pdfDoc, pNum, { scale: 1.6, maxDim: 2000 });
            pageCanvas = rendered.canvas;
          }
          const { bytes: jpg } = await canvasToBytes(pageCanvas, 'image/jpeg', 0.88);
          const emb = await outDoc.embedJpg(jpg);
          const outPage = outDoc.addPage([vp.width, vp.height]);
          outPage.drawImage(emb, { x: 0, y: 0, width: vp.width, height: vp.height });
          const safe = text.replace(/[^\x20-\x7E\n]/g, ' ');
          const step = Math.max(10, (vp.height - 40) / Math.max(1, safe.split('\n').length));
          safe.split('\n').slice(0, 100).forEach((ln, idx) => {
            outPage.drawText(ln.slice(0, 120), {
              x: 20,
              y: Math.max(12, vp.height - 24 - idx * Math.min(16, step)),
              size: 9,
              font,
              opacity: 0.01,
            });
          });
        }
        onProgress?.(Math.round(((k + 1) / indices.length) * 90));
      }
      await pdfDoc.destroy();

      if (outDoc) {
        const pdfBytes = await outDoc.save({ useObjectStreams: true });
        const fullText = extractedPages.map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`).join('\n\n');
        onProgress?.(100);
        return {
          blob: new Blob([pdfBytes], { type: 'application/pdf' }),
          filename: `${baseName(file.name)}_ocr_searchable.pdf`,
          mimeType: 'application/pdf',
          textPreview: fullText,
          summary: `Created searchable PDF across ${indices.length} page(s).`,
        };
      }
    }

    const fullText = extractedPages.map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`).join('\n\n');
    onProgress?.(100);
    if (outputFormat === 'docx') {
      const children = extractedPages.flatMap((p, idx) => [
        ...(idx > 0 ? [new Paragraph({ children: [new PageBreak()] })] : []),
        new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(`Page ${p.pageNumber}`)] }),
        ...p.text.split('\n').map((ln) => new Paragraph({ children: [new TextRun(ln)] })),
      ]);
      const doc = new DocxDocument({ sections: [{ children }] });
      const blob = await Packer.toBlob(doc);
      return {
        blob,
        filename: `${baseName(file.name)}_ocr.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        textPreview: fullText,
        summary: `OCR extracted text from ${extractedPages.length} page(s) to Word.`,
      };
    }

    return {
      blob: new Blob([fullText], { type: 'text/plain;charset=utf-8' }),
      filename: `${baseName(file.name)}_ocr.txt`,
      mimeType: 'text/plain',
      textPreview: fullText,
      summary: `OCR extracted ${fullText.split(/\s+/).filter(Boolean).length} words.`,
    };
  } finally {
    if (tesseractWorker) {
      await tesseractWorker.terminate().catch(() => {});
    }
  }
}
