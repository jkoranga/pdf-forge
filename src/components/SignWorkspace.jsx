import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Eraser, Plus, Trash2, Upload } from 'lucide-react';
import { openPdfDocument, renderPageToCanvas } from '../engines/pdfjs.js';

const SIG_FONTS = [
  { id: 'cursive', label: 'Script', css: 'italic 44px "Brush Script MT", "Segoe Script", cursive' },
  { id: 'serif', label: 'Classic', css: 'italic 40px Georgia, "Times New Roman", serif' },
  { id: 'bold', label: 'Bold Ink', css: 'italic bold 36px Georgia, serif' },
  { id: 'clean', label: 'Modern', css: '500 34px -apple-system, BlinkMacSystemFont, sans-serif' },
];

const INK_COLORS = ['#0f172a', '#1d4ed8', '#be123c', '#047857'];

export function SignWorkspace({ file, placements, setPlacements, onError }) {
  const [pdfDoc, setPdfDoc] = useState(null);
  const [pageNum, setPageNum] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [sigMode, setSigMode] = useState('draw');
  const [inkColor, setInkColor] = useState('#0f172a');
  const [typedName, setTypedName] = useState('');
  const [typedFont, setTypedFont] = useState(SIG_FONTS[0].id);
  const [addDate, setAddDate] = useState(true);
  const [sigSize, setSigSize] = useState(26);
  const [uploadedUrl, setUploadedUrl] = useState(null);

  const pageCanvasRef = useRef(null);
  const padRef = useRef(null);
  const stageRef = useRef(null);
  const drawingRef = useRef(false);
  const lastPtRef = useRef(null);
  const dragRef = useRef(null);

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
    if (!pdfDoc || !pageCanvasRef.current) return;
    let cancelled = false;
    renderPageToCanvas(pdfDoc, pageNum, { scale: 1.5, maxDim: 1100 }).then(({ canvas }) => {
      if (cancelled || !pageCanvasRef.current) return;
      const dest = pageCanvasRef.current;
      dest.width = canvas.width;
      dest.height = canvas.height;
      dest.getContext('2d').drawImage(canvas, 0, 0);
    });
    return () => { cancelled = true; };
  }, [pdfDoc, pageNum]);

  // Pad pointer handlers
  const getPadPos = (e) => {
    const cv = padRef.current;
    const rect = cv.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * cv.width,
      y: ((e.clientY - rect.top) / rect.height) * cv.height,
    };
  };

  const padDown = (e) => {
    e.preventDefault();
    padRef.current.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    lastPtRef.current = getPadPos(e);
  };

  const padMove = (e) => {
    if (!drawingRef.current) return;
    e.preventDefault();
    const ctx = padRef.current.getContext('2d');
    const pt = getPadPos(e);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPtRef.current.x, lastPtRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPtRef.current = pt;
  };

  const padUp = () => {
    drawingRef.current = false;
    lastPtRef.current = null;
  };

  const clearPad = () => {
    const cv = padRef.current;
    if (!cv) return;
    cv.getContext('2d').clearRect(0, 0, cv.width, cv.height);
  };

  const buildCurrentSigDataUrl = () => {
    if (sigMode === 'draw') {
      const cv = padRef.current;
      if (!cv) return null;
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let hasInk = false;
      for (let i = 3; i < d.length; i += 4) {
        if (d[i] > 10) { hasInk = true; break; }
      }
      if (!hasInk) throw new Error('Draw your signature in the white box first.');
      return cv.toDataURL('image/png');
    }
    if (sigMode === 'type') {
      if (!typedName.trim()) throw new Error('Type your name first.');
      const cv = document.createElement('canvas');
      cv.width = 520;
      cv.height = 160;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = inkColor;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = SIG_FONTS.find((f) => f.id === typedFont)?.css || SIG_FONTS[0].css;
      ctx.fillText(typedName.trim(), cv.width / 2, cv.height / 2);
      return cv.toDataURL('image/png');
    }
    if (!uploadedUrl) throw new Error('Upload a signature image first.');
    return uploadedUrl;
  };

  const handlePlace = () => {
    try {
      const dataUrl = buildCurrentSigDataUrl();
      const dateLabel = addDate ? `Signed: ${new Date().toLocaleDateString()}` : '';
      setPlacements((prev) => [
        ...prev,
        {
          id: `${Date.now()}`,
          pageIndex: pageNum - 1,
          xPct: Math.max(4, 50 - sigSize / 2),
          yPct: 72,
          wPct: sigSize,
          hPct: Math.round(sigSize * 0.34),
          dataUrl,
          dateLabel,
        },
      ]);
    } catch (err) {
      onError?.(err.message);
    }
  };

  const handleUploadSig = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => setUploadedUrl(reader.result);
    reader.readAsDataURL(f);
  };

  const startDrag = (e, id) => {
    e.stopPropagation();
    e.preventDefault();
    const target = placements.find((p) => p.id === id);
    if (!target || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    dragRef.current = {
      id,
      startX: e.clientX,
      startY: e.clientY,
      origX: target.xPct,
      origY: target.yPct,
      rectW: rect.width,
      rectH: rect.height,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const moveDrag = (e) => {
    if (!dragRef.current) return;
    const d = dragRef.current;
    const dxPct = ((e.clientX - d.startX) / d.rectW) * 100;
    const dyPct = ((e.clientY - d.startY) / d.rectH) * 100;
    setPlacements((prev) =>
      prev.map((p) =>
        p.id === d.id
          ? {
              ...p,
              xPct: Math.max(0, Math.min(100 - p.wPct, d.origX + dxPct)),
              yPct: Math.max(0, Math.min(100 - p.hPct, d.origY + dyPct)),
            }
          : p
      )
    );
  };

  const endDrag = () => { dragRef.current = null; };

  const currentPageSigs = placements.filter((p) => p.pageIndex === pageNum - 1);

  return (
    <>
      <div className="panel">
        <div className="panel-title">
          <span>1. Create Signature</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {INK_COLORS.map((c) => (
              <button
                key={c}
                className={`color-swatch${inkColor === c ? ' active' : ''}`}
                style={{ background: c }}
                onClick={() => setInkColor(c)}
                title="Ink color"
              />
            ))}
          </div>
        </div>

        <div className="segmented" style={{ marginBottom: 12 }}>
          {[['draw', 'Draw'], ['type', 'Type'], ['upload', 'Upload']].map(([id, label]) => (
            <button key={id} className={`seg-btn${sigMode === id ? ' active' : ''}`} onClick={() => setSigMode(id)}>
              {label}
            </button>
          ))}
        </div>

        {sigMode === 'draw' && (
          <div>
            <div className="sig-pad-wrap">
              <canvas
                ref={padRef}
                width={520}
                height={180}
                className="sig-pad-canvas"
                onPointerDown={padDown}
                onPointerMove={padMove}
                onPointerUp={padUp}
                onPointerLeave={padUp}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
              <button className="btn-ghost" onClick={clearPad}><Eraser size={14} /> Clear pad</button>
            </div>
          </div>
        )}

        {sigMode === 'type' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              className="input"
              placeholder="Type your full name…"
              value={typedName}
              onChange={(e) => setTypedName(e.target.value)}
            />
            <div className="segmented">
              {SIG_FONTS.map((f) => (
                <button key={f.id} className={`seg-btn${typedFont === f.id ? ' active' : ''}`} onClick={() => setTypedFont(f.id)}>
                  {f.label}
                </button>
              ))}
            </div>
            <div style={{ background: '#fff', borderRadius: 10, padding: '14px', textAlign: 'center', minHeight: 72, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ color: inkColor, font: SIG_FONTS.find((f) => f.id === typedFont)?.css }}>
                {typedName || 'Your Signature'}
              </span>
            </div>
          </div>
        )}

        {sigMode === 'upload' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
            <label className="btn-secondary" style={{ cursor: 'pointer' }}>
              <Upload size={16} /> Choose signature image (PNG/JPG)
              <input type="file" accept="image/*" style={{ display: 'none' }} onChange={handleUploadSig} />
            </label>
            {uploadedUrl && (
              <img src={uploadedUrl} alt="Uploaded signature" style={{ maxHeight: 90, background: '#fff', padding: 8, borderRadius: 8 }} />
            )}
          </div>
        )}

        <div className="controls-grid" style={{ marginTop: 14 }}>
          <div className="field">
            <label>Signature size <span>{sigSize}%</span></label>
            <input type="range" className="range-slider" min="12" max="50" value={sigSize} onChange={(e) => setSigSize(Number(e.target.value))} />
          </div>
          <label className="toggle-row" style={{ alignSelf: 'end' }}>
            <span>Add today's date stamp</span>
            <input type="checkbox" checked={addDate} onChange={(e) => setAddDate(e.target.checked)} />
          </label>
        </div>

        <button className="btn-primary" style={{ marginTop: 14, width: '100%' }} onClick={handlePlace}>
          <Plus size={16} /> Place Signature on Page {pageNum}
        </button>
      </div>

      <div className="panel">
        <div className="panel-title">
          <span>2. Drag to Position ({placements.length} placed)</span>
          {placements.length > 0 && (
            <button className="btn-ghost" onClick={() => setPlacements([])}>Clear all</button>
          )}
        </div>

        <div className="canvas-stage-wrap">
          <div ref={stageRef} className="canvas-stage">
            <canvas ref={pageCanvasRef} />
            {currentPageSigs.map((pl) => (
              <div
                key={pl.id}
                className="sig-placed"
                style={{
                  left: `${pl.xPct}%`,
                  top: `${pl.yPct}%`,
                  width: `${pl.wPct}%`,
                  height: `${pl.hPct}%`,
                }}
                onPointerDown={(e) => startDrag(e, pl.id)}
                onPointerMove={moveDrag}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
              >
                <img src={pl.dataUrl} alt="Signature" />
                {pl.dateLabel && (
                  <span style={{ fontSize: 10, color: '#334155', background: 'rgba(255,255,255,0.8)', padding: '0 4px', marginTop: 2 }}>
                    {pl.dateLabel}
                  </span>
                )}
                <button
                  className="sig-del"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => setPlacements((prev) => prev.filter((p) => p.id !== pl.id))}
                >
                  <Trash2 size={11} />
                </button>
              </div>
            ))}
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
    </>
  );
}
