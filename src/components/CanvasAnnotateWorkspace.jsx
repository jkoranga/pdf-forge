import { useEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Circle,
  Highlighter,
  Minus,
  PenLine,
  ScanSearch,
  Square,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import { openPdfDocument, renderPageToCanvas } from '../engines/pdfjs.js';
import { detectPiiRedactions } from '../engines/pdfOps.js';

const COLORS = ['#ef4444', '#f59e0b', '#10b981', '#2563eb', '#0f172a', '#ffffff'];

export function CanvasAnnotateWorkspace({
  file,
  mode = 'edit', // 'edit' | 'redact'
  data,
  setData,
  redactColor,
  setRedactColor,
  onError,
  onToast,
}) {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [tool, setTool] = useState(mode === 'redact' ? 'redact' : 'draw');
  const [color, setColor] = useState(mode === 'redact' ? '#000000' : '#ef4444');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [textInput, setTextInput] = useState('Approved');
  const [fontSize, setFontSize] = useState(20);
  const [scanningPii, setScanningPii] = useState(false);

  const bgCanvasRef = useRef(null);
  const ovCanvasRef = useRef(null);
  const draftRef = useRef(null);
  const [draftTick, setDraftTick] = useState(0);

  useEffect(() => {
    let active = true;
    file.arrayBuffer()
      .then((ab) => openPdfDocument(new Uint8Array(ab)))
      .then((doc) => {
        if (!active) return doc.destroy();
        setPdfDoc(doc);
        setTotalPages(doc.numPages);
        setPageNum(1);
      })
      .catch((err) => onError?.(err?.message || 'Unable to load PDF preview.'));
    return () => { active = false; };
  }, [file]);

  useEffect(() => {
    if (!pdfDoc || !bgCanvasRef.current || !ovCanvasRef.current) return;
    let cancelled = false;
    renderPageToCanvas(pdfDoc, pageNum, { scale: 1.5, maxDim: 1150 }).then(({ canvas }) => {
      if (cancelled || !bgCanvasRef.current || !ovCanvasRef.current) return;
      bgCanvasRef.current.width = canvas.width;
      bgCanvasRef.current.height = canvas.height;
      bgCanvasRef.current.getContext('2d').drawImage(canvas, 0, 0);
      ovCanvasRef.current.width = canvas.width;
      ovCanvasRef.current.height = canvas.height;
      setDraftTick((t) => t + 1);
    });
    return () => { cancelled = true; };
  }, [pdfDoc, pageNum]);

  // Repaint overlay whenever items or draft change
  useEffect(() => {
    const cv = ovCanvasRef.current;
    if (!cv || !cv.width) return;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, cv.width, cv.height);
    const items = data[pageNum - 1] || [];
    const list = draftRef.current ? [...items, draftRef.current] : items;

    for (const item of list) {
      if (mode === 'redact') {
        ctx.fillStyle = redactColor || '#000000';
        ctx.fillRect(item.x * cv.width, item.y * cv.height, item.w * cv.width, item.h * cv.height);
        ctx.strokeStyle = 'rgba(244,63,94,0.7)';
        ctx.lineWidth = 2;
        ctx.strokeRect(item.x * cv.width, item.y * cv.height, item.w * cv.width, item.h * cv.height);
        continue;
      }

      ctx.strokeStyle = item.color || '#ef4444';
      ctx.fillStyle = item.color || '#ef4444';
      const sw = (item.strokeWidth || 3) * (cv.width / 600);
      ctx.lineWidth = sw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (item.type === 'text') {
        const fs = (item.fontSize || 20) * (cv.width / 600);
        ctx.font = `700 ${fs}px -apple-system, BlinkMacSystemFont, sans-serif`;
        ctx.textBaseline = 'top';
        ctx.fillText(item.text || '', item.x * cv.width, item.y * cv.height);
      } else if (item.type === 'highlight') {
        ctx.save();
        ctx.globalAlpha = 0.32;
        ctx.fillRect(
          Math.min(item.x, item.x2) * cv.width,
          Math.min(item.y, item.y2) * cv.height,
          Math.abs(item.x2 - item.x) * cv.width,
          Math.abs(item.y2 - item.y) * cv.height
        );
        ctx.restore();
      } else if (item.type === 'rect') {
        ctx.strokeRect(
          Math.min(item.x, item.x2) * cv.width,
          Math.min(item.y, item.y2) * cv.height,
          Math.abs(item.x2 - item.x) * cv.width,
          Math.abs(item.y2 - item.y) * cv.height
        );
      } else if (item.type === 'circle') {
        const cx = ((item.x + item.x2) / 2) * cv.width;
        const cy = ((item.y + item.y2) / 2) * cv.height;
        const rx = Math.abs(item.x2 - item.x) * cv.width * 0.5;
        const ry = Math.abs(item.y2 - item.y) * cv.height * 0.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
        ctx.stroke();
      } else if (item.type === 'line' || item.type === 'arrow') {
        const sx = item.x * cv.width;
        const sy = item.y * cv.height;
        const ex = item.x2 * cv.width;
        const ey = item.y2 * cv.height;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
        if (item.type === 'arrow') {
          const ang = Math.atan2(ey - sy, ex - sx);
          const head = Math.max(10, sw * 4);
          ctx.beginPath();
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - head * Math.cos(ang - 0.45), ey - head * Math.sin(ang - 0.45));
          ctx.moveTo(ex, ey);
          ctx.lineTo(ex - head * Math.cos(ang + 0.45), ey - head * Math.sin(ang + 0.45));
          ctx.stroke();
        }
      } else if (item.type === 'draw' && item.points?.length > 1) {
        ctx.beginPath();
        ctx.moveTo(item.points[0].x * cv.width, item.points[0].y * cv.height);
        for (let i = 1; i < item.points.length; i++) {
          ctx.lineTo(item.points[i].x * cv.width, item.points[i].y * cv.height);
        }
        ctx.stroke();
      }
    }
  }, [data, pageNum, draftTick, mode, redactColor]);

  const getNormPt = (e) => {
    const rect = ovCanvasRef.current.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const commitItem = (item) => {
    const idx = pageNum - 1;
    setData((prev) => ({ ...prev, [idx]: [...(prev[idx] || []), item] }));
  };

  const onPointerDown = (e) => {
    e.preventDefault();
    ovCanvasRef.current.setPointerCapture?.(e.pointerId);
    const pt = getNormPt(e);

    if (mode === 'redact') {
      draftRef.current = { x: pt.x, y: pt.y, w: 0, h: 0, sx: pt.x, sy: pt.y };
      setDraftTick((t) => t + 1);
      return;
    }

    if (tool === 'text') {
      if (!textInput.trim()) return;
      commitItem({ type: 'text', x: pt.x, y: pt.y, text: textInput.trim(), color, fontSize });
      return;
    }

    if (tool === 'draw') {
      draftRef.current = { type: 'draw', color, strokeWidth, points: [pt] };
    } else {
      draftRef.current = { type: tool, color, strokeWidth, x: pt.x, y: pt.y, x2: pt.x, y2: pt.y };
    }
    setDraftTick((t) => t + 1);
  };

  const onPointerMove = (e) => {
    if (!draftRef.current) return;
    e.preventDefault();
    const pt = getNormPt(e);

    if (mode === 'redact') {
      const sx = draftRef.current.sx;
      const sy = draftRef.current.sy;
      draftRef.current = {
        sx, sy,
        x: Math.min(sx, pt.x),
        y: Math.min(sy, pt.y),
        w: Math.abs(pt.x - sx),
        h: Math.abs(pt.y - sy),
      };
      setDraftTick((t) => t + 1);
      return;
    }

    if (draftRef.current.type === 'draw') {
      draftRef.current.points.push(pt);
    } else {
      draftRef.current.x2 = pt.x;
      draftRef.current.y2 = pt.y;
    }
    setDraftTick((t) => t + 1);
  };

  const onPointerUp = () => {
    if (!draftRef.current) return;
    const finished = draftRef.current;
    draftRef.current = null;
    if (mode === 'redact') {
      if (finished.w > 0.01 && finished.h > 0.008) {
        commitItem({ x: finished.x, y: finished.y, w: finished.w, h: finished.h });
      }
    } else if (finished.type === 'draw' ? finished.points.length > 1 : true) {
      commitItem(finished);
    }
    setDraftTick((t) => t + 1);
  };

  const undo = () => {
    const idx = pageNum - 1;
    setData((prev) => {
      const arr = prev[idx] || [];
      return { ...prev, [idx]: arr.slice(0, -1) };
    });
  };

  const clearPage = () => {
    const idx = pageNum - 1;
    setData((prev) => ({ ...prev, [idx]: [] }));
  };

  const runPiiScan = async () => {
    setScanningPii(true);
    try {
      const { redactionsByPage, totalMatches } = await detectPiiRedactions(file);
      if (totalMatches === 0) {
        onToast?.('No emails, phone numbers, card numbers, or IDs detected.');
      } else {
        setData((prev) => {
          const merged = { ...prev };
          for (const [k, boxes] of Object.entries(redactionsByPage)) {
            merged[k] = [...(merged[k] || []), ...boxes];
          }
          return merged;
        });
        onToast?.(`Auto-marked ${totalMatches} sensitive item(s) across PDF.`);
      }
    } catch (err) {
      onError?.(err?.message || 'PII scan failed.');
    } finally {
      setScanningPii(false);
    }
  };

  const totalItems = Object.values(data).reduce((sum, arr) => sum + (arr?.length || 0), 0);

  return (
    <div className="panel">
      <div className="panel-title">
        <span>{mode === 'redact' ? `Permanent Redaction (${totalItems} box${totalItems === 1 ? '' : 'es'})` : `Annotate Page (${totalItems} item${totalItems === 1 ? '' : 's'})`}</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn-ghost" onClick={undo} disabled={!(data[pageNum - 1]?.length)}><Undo2 size={14} /> Undo</button>
          <button className="btn-ghost" onClick={clearPage} disabled={!(data[pageNum - 1]?.length)}><Trash2 size={14} /> Clear</button>
        </div>
      </div>

      {mode === 'edit' ? (
        <div className="canvas-toolbar">
          {[
            ['draw', PenLine, 'Pen'],
            ['highlight', Highlighter, 'Highlight'],
            ['text', Type, 'Text'],
            ['rect', Square, 'Box'],
            ['circle', Circle, 'Circle'],
            ['arrow', ArrowUpRight, 'Arrow'],
            ['line', Minus, 'Line'],
          ].map(([id, IconComp, label]) => (
            <button
              key={id}
              className={tool === id ? 'btn-primary' : 'btn-ghost'}
              style={{ minHeight: 36, padding: '6px 10px', fontSize: '0.78rem' }}
              onClick={() => setTool(id)}
            >
              <IconComp size={14} /> {label}
            </button>
          ))}
          <div style={{ display: 'flex', gap: 6, marginLeft: 'auto', alignItems: 'center' }}>
            {COLORS.map((c) => (
              <button
                key={c}
                className={`color-swatch${color === c ? ' active' : ''}`}
                style={{ background: c, borderColor: c === '#ffffff' ? '#94a3b8' : undefined }}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          {tool === 'text' ? (
            <div style={{ display: 'flex', gap: 8, width: '100%' }}>
              <input className="input" style={{ flex: 1 }} placeholder="Text to stamp…" value={textInput} onChange={(e) => setTextInput(e.target.value)} />
              <input className="input" style={{ width: 84 }} type="number" min="10" max="64" value={fontSize} onChange={(e) => setFontSize(Number(e.target.value) || 20)} />
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              Size
              <input type="range" className="range-slider" style={{ width: 96 }} min="1" max="14" value={strokeWidth} onChange={(e) => setStrokeWidth(Number(e.target.value))} />
            </div>
          )}
        </div>
      ) : (
        <div className="canvas-toolbar">
          <button className="btn-secondary" onClick={runPiiScan} disabled={scanningPii}>
            <ScanSearch size={15} /> {scanningPii ? 'Scanning…' : 'Auto-Detect Emails, Phones, Cards & IDs'}
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', fontSize: '0.8rem' }}>
            Box color:
            {['#000000', '#1e293b', '#ffffff'].map((c) => (
              <button
                key={c}
                className={`color-swatch${redactColor === c ? ' active' : ''}`}
                style={{ background: c, borderColor: c === '#ffffff' ? '#94a3b8' : undefined }}
                onClick={() => setRedactColor(c)}
              />
            ))}
          </div>
        </div>
      )}

      {mode === 'redact' && (
        <div className="info-banner" style={{ marginTop: 0, marginBottom: 12 }}>
          Draw rectangles over sensitive areas. Output pages are fully rasterized so redacted text is permanently destroyed.
        </div>
      )}

      <div className="canvas-stage-wrap">
        <div className="canvas-stage">
          <canvas ref={bgCanvasRef} />
          <canvas
            ref={ovCanvasRef}
            className="overlay-canvas"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          />
        </div>
      </div>

      {totalPages > 1 && (
        <div className="page-nav-bar">
          <button className="mini-btn" disabled={pageNum <= 1} onClick={() => setPageNum((n) => n - 1)}>
            <ChevronLeft size={16} />
          </button>
          <span>Page {pageNum} of {totalPages}</span>
          <button className="mini-btn" disabled={pageNum >= totalPages} onClick={() => setPageNum((n) => n + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
