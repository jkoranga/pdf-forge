import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import { openPdfDocument, renderPageToCanvas } from '../engines/pdfjs.js';
import { fmtSize, openOutputFileExternally, saveOutputFile, shareOutputFile } from '../utils/platform.js';

export function FilePreviewModal({ blob, filename, mimeType, onClose, onToast }) {
  const [kind, setKind] = useState('loading'); // pdf | image | text | html | binary | error
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [textContent, setTextContent] = useState('');
  const [htmlContent, setHtmlContent] = useState('');
  const [imgUrl, setImgUrl] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const canvasRef = useRef(null);
  const swipeStartRef = useRef(null);

  const name = filename || blob?.name || 'document';
  const mime = (mimeType || blob?.type || '').toLowerCase();

  useEffect(() => {
    if (!blob) return;
    let active = true;
    let localUrl = null;
    let loadedDoc = null;

    const load = async () => {
      try {
        if (mime.includes('pdf') || /\.pdf$/i.test(name)) {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          loadedDoc = await openPdfDocument(bytes);
          if (!active) { await loadedDoc.destroy(); return; }
          setPdfDoc(loadedDoc);
          setTotalPages(loadedDoc.numPages);
          setPageNum(1);
          setKind('pdf');
        } else if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(name)) {
          localUrl = URL.createObjectURL(blob);
          setImgUrl(localUrl);
          setKind('image');
        } else if (/\.docx$/i.test(name) || mime.includes('wordprocessingml')) {
          const res = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
          if (!active) return;
          setHtmlContent(res.value || '<p>(Empty document)</p>');
          setKind('html');
        } else if (/\.(xlsx|xls)$/i.test(name) || mime.includes('spreadsheetml')) {
          const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
          const html = wb.SheetNames.map(
            (sn) => `<h3>${sn}</h3>${XLSX.utils.sheet_to_html(wb.Sheets[sn], { editable: false })}`
          ).join('');
          if (!active) return;
          setHtmlContent(html);
          setKind('html');
        } else if (
          mime.startsWith('text/') ||
          /\.(txt|md|csv|json|html?|xml)$/i.test(name)
        ) {
          const txt = await blob.text();
          if (!active) return;
          setTextContent(txt);
          setKind('text');
        } else {
          setKind('binary');
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(err?.message || 'Unable to preview this file.');
        setKind('error');
      }
    };

    load();
    return () => {
      active = false;
      if (localUrl) URL.revokeObjectURL(localUrl);
      if (loadedDoc) loadedDoc.destroy().catch(() => {});
    };
  }, [blob, name, mime]);

  useEffect(() => {
    if (kind !== 'pdf' || !pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    renderPageToCanvas(pdfDoc, pageNum, { scale: 1.5 * zoom, maxDim: 2200 })
      .then(({ canvas }) => {
        if (cancelled || !canvasRef.current) return;
        const dest = canvasRef.current;
        dest.width = canvas.width;
        dest.height = canvas.height;
        dest.getContext('2d').drawImage(canvas, 0, 0);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [kind, pdfDoc, pageNum, zoom]);

  // Keyboard arrows to flip pages
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (kind === 'pdf' && e.key === 'ArrowRight') setPageNum((n) => Math.min(totalPages, n + 1));
      else if (kind === 'pdf' && e.key === 'ArrowLeft') setPageNum((n) => Math.max(1, n - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [kind, totalPages, onClose]);

  const onSwipeStart = (e) => {
    if (kind !== 'pdf' || zoom > 1.15) return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY };
  };
  const onSwipeEnd = (e) => {
    if (!swipeStartRef.current || kind !== 'pdf') return;
    const dx = e.clientX - swipeStartRef.current.x;
    const dy = e.clientY - swipeStartRef.current.y;
    swipeStartRef.current = null;
    if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && pageNum < totalPages) setPageNum((n) => n + 1);
      if (dx > 0 && pageNum > 1) setPageNum((n) => n - 1);
    }
  };

  const handleOpenExternal = async () => {
    const res = await openOutputFileExternally(blob, name, mime);
    if (!res.opened) onToast?.('Could not open externally — try Download instead.');
  };

  const handleDownload = async () => {
    await saveOutputFile(blob, name, mime);
    onToast?.(`Saved ${name}`);
  };

  const handleShare = async () => {
    await shareOutputFile(blob, name, mime);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(textContent);
      onToast?.('Copied text!');
    } catch {
      onToast?.('Copy failed — select manually.');
    }
  };

  return (
    <div className="studio-overlay" role="dialog" aria-modal="true" aria-label={`Preview ${name}`}>
      <div className="studio-topbar">
        <button className="icon-btn" onClick={onClose} aria-label="Close preview">
          <X size={18} />
        </button>
        <div className="studio-topbar-title">
          <strong className="ellipsis">{name}</strong>
          <span>
            {fmtSize(blob?.size || 0)}
            {kind === 'pdf' && totalPages ? ` · Page ${pageNum} of ${totalPages}` : ''}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="icon-btn" onClick={handleOpenExternal} title="Open in app / tab" aria-label="Open externally">
            <ExternalLink size={17} />
          </button>
          <button className="icon-btn" onClick={handleShare} title="Share" aria-label="Share">
            <Share2 size={17} />
          </button>
          <button className="icon-btn" onClick={handleDownload} title="Save / Download" aria-label="Download">
            <Download size={17} />
          </button>
        </div>
      </div>

      <div
        className="preview-modal-body"
        onPointerDown={onSwipeStart}
        onPointerUp={onSwipeEnd}
      >
        {kind === 'loading' && (
          <div style={{ textAlign: 'center', padding: 48 }}>
            <div className="spinner" style={{ margin: '0 auto 12px' }} />
            <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>Opening preview…</div>
          </div>
        )}

        {kind === 'pdf' && (
          <div className="preview-canvas-wrap">
            <canvas ref={canvasRef} style={{ maxWidth: zoom <= 1 ? '100%' : 'none', height: 'auto', borderRadius: 6, boxShadow: '0 8px 32px rgba(0,0,0,0.45)', background: '#fff' }} />
          </div>
        )}

        {kind === 'image' && imgUrl && (
          <div className="preview-canvas-wrap">
            <img
              src={imgUrl}
              alt={name}
              style={{
                maxWidth: zoom <= 1 ? '100%' : `${zoom * 100}%`,
                maxHeight: zoom <= 1 ? '76vh' : 'none',
                borderRadius: 8,
                boxShadow: '0 8px 32px rgba(0,0,0,0.45)',
              }}
            />
          </div>
        )}

        {kind === 'html' && (
          <div
            className="preview-html-sheet"
            dangerouslySetInnerHTML={{ __html: htmlContent }}
          />
        )}

        {kind === 'text' && (
          <div className="preview-text-sheet">{textContent}</div>
        )}

        {(kind === 'binary' || kind === 'error') && (
          <div className="panel" style={{ maxWidth: 420, textAlign: 'center', margin: '40px auto' }}>
            <p style={{ color: 'var(--text-secondary)', marginBottom: 18, fontSize: '0.9rem' }}>
              {kind === 'error' ? errorMsg : 'In-app preview is not available for this archive/format yet.'}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button className="btn-primary" onClick={handleOpenExternal}>
                <ExternalLink size={16} /> Open in app
              </button>
              <button className="btn-secondary" onClick={handleDownload}>
                <Download size={16} /> Save file
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom controls bar */}
      <div className="studio-bottom-bar">
        {kind === 'pdf' && (
          <>
            <button className="mini-btn" disabled={pageNum <= 1} onClick={() => setPageNum((n) => n - 1)} aria-label="Previous page">
              <ChevronLeft size={18} />
            </button>
            <span style={{ fontSize: '0.84rem', fontWeight: 700, minWidth: 64, textAlign: 'center' }}>
              {pageNum} / {totalPages}
            </span>
            <button className="mini-btn" disabled={pageNum >= totalPages} onClick={() => setPageNum((n) => n + 1)} aria-label="Next page">
              <ChevronRight size={18} />
            </button>
            <div style={{ width: 1, height: 22, background: 'var(--border)', margin: '0 4px' }} />
          </>
        )}
        {(kind === 'pdf' || kind === 'image') && (
          <>
            <button className="mini-btn" onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.25).toFixed(2)))} aria-label="Zoom out">
              <ZoomOut size={16} />
            </button>
            <button className="btn-ghost" style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.78rem' }} onClick={() => setZoom(1)}>
              {Math.round(zoom * 100)}%
            </button>
            <button className="mini-btn" onClick={() => setZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))} aria-label="Zoom in">
              <ZoomIn size={16} />
            </button>
          </>
        )}
        {kind === 'text' && (
          <button className="btn-secondary" onClick={handleCopy}>
            <Copy size={15} /> Copy text
          </button>
        )}
        <button className="btn-primary" style={{ marginLeft: 'auto', minHeight: 38, padding: '6px 14px', fontSize: '0.82rem' }} onClick={handleOpenExternal}>
          <ExternalLink size={14} /> Open
        </button>
      </div>
    </div>
  );
}
