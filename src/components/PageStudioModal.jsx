import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Crop,
  FilePlus2,
  Film,
  Grid,
  LayoutPanelLeft,
  Maximize2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import {
  DEFAULT_CORNERS,
  DOC_MODES,
  defaultEditState,
  renderEditedPageCanvas,
  renderStudioSourceCanvas,
} from '../engines/studioOps.js';
import { haptic } from '../utils/platform.js';

const TOOL_TABS = [
  { id: 'crop', label: 'Crop / Tilt', icon: Crop },
  { id: 'rotate', label: 'Rotate', icon: RotateCw },
  { id: 'mode', label: 'Mode', icon: Sparkles },
  { id: 'arrange', label: 'Arrange', icon: ArrowRight },
];

const VIEW_MODES = [
  { id: 'single', label: 'Single', icon: Square },
  { id: 'filmstrip', label: 'Strip', icon: Film },
  { id: 'grid', label: 'Grid', icon: Grid },
  { id: 'compare', label: 'Compare', icon: LayoutPanelLeft },
];

export function PageStudioModal({
  items,
  setItems,
  initialIndex = 0,
  title = 'One-by-One Studio',
  onClose,
  onSaveAndMerge,
  saveLabel = 'Done',
  onToast,
}) {
  const [index, setIndex] = useState(Math.max(0, Math.min(items.length - 1, initialIndex)));
  const [viewMode, setViewMode] = useState('single'); // single | filmstrip | grid | compare
  const [toolTab, setToolTab] = useState('crop');     // crop | rotate | mode | arrange
  const [cropSub, setCropSub] = useState('perspective'); // perspective | rect
  const [srcCanvas, setSrcCanvas] = useState(null);
  const [loadedUid, setLoadedUid] = useState(null);
  const [compareSplit, setCompareSplit] = useState(50);
  const [loupe, setLoupe] = useState(null); // { cx, cy, normX, normY, label, bgUrl }
  const [showGridOverlay, setShowGridOverlay] = useState(true);

  const displayCanvasRef = useRef(null);
  const origCanvasRef = useRef(null);
  const stageRef = useRef(null);
  const dragCornerRef = useRef(null);
  const loupeUrlRef = useRef(null);
  const swipeRef = useRef(null);

  const safeIndex = items.length ? Math.max(0, Math.min(items.length - 1, index)) : 0;
  const current = items[safeIndex] || null;
  const edit = current?.edit || defaultEditState();
  const loadingPage = Boolean(current && loadedUid !== current.uid);

  // Load high-res source canvas for current page
  useEffect(() => {
    if (!current) return;
    let active = true;
    const targetUid = current.uid;
    renderStudioSourceCanvas(current, { maxDim: 1400 })
      .then((cv) => {
        if (!active) return;
        setSrcCanvas(cv);
        setLoadedUid(targetUid);
      })
      .catch(() => {
        if (!active) return;
        setLoadedUid(targetUid);
      });
    return () => { active = false; };
  }, [current?.uid]);

  // Repaint live edited preview (or raw unwarped canvas when dragging 4-corner perspective handles)
  useEffect(() => {
    if (!srcCanvas || !displayCanvasRef.current) return;
    const isAdjustingPerspective =
      (viewMode === 'single' || viewMode === 'filmstrip') &&
      toolTab === 'crop' &&
      cropSub === 'perspective';

    const preview = renderEditedPageCanvas(srcCanvas, edit, {
      maxDim: 1200,
      skipGeometry: isAdjustingPerspective,
    });
    const dest = displayCanvasRef.current;
    dest.width = preview.width;
    dest.height = preview.height;
    dest.getContext('2d').drawImage(preview, 0, 0);

    if (viewMode === 'compare' && origCanvasRef.current) {
      const oc = origCanvasRef.current;
      oc.width = preview.width;
      oc.height = preview.height;
      oc.getContext('2d').drawImage(srcCanvas, 0, 0, oc.width, oc.height);
    }
  }, [srcCanvas, edit, viewMode, toolTab, cropSub]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(items.length - 1, i + 1));
      else if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [items.length, onClose]);

  const updateCurrentEdit = useCallback(
    (patch) => {
      setItems((prev) =>
        prev.map((it, i) =>
          i === safeIndex
            ? {
                ...it,
                edit: {
                  ...(it.edit || defaultEditState()),
                  ...patch,
                },
              }
            : it
        )
      );
    },
    [safeIndex, setItems]
  );

  const applyToAll = (fields) => {
    const srcEdit = current?.edit || defaultEditState();
    setItems((prev) =>
      prev.map((it) => {
        const next = { ...(it.edit || defaultEditState()) };
        for (const f of fields) next[f] = structuredClone(srcEdit[f]);
        return { ...it, edit: next };
      })
    );
    haptic(15);
    onToast?.('Applied settings to all pages!');
  };

  const movePage = (from, to) => {
    if (to < 0 || to >= items.length) return;
    setItems((prev) => {
      const c = [...prev];
      const [moved] = c.splice(from, 1);
      c.splice(to, 0, moved);
      return c;
    });
    setIndex(to);
    haptic(10);
  };

  const duplicateCurrent = () => {
    if (!current) return;
    const copy = {
      ...current,
      uid: `${current.uid}-dup-${Date.now()}`,
      edit: structuredClone(current.edit || defaultEditState()),
    };
    setItems((prev) => {
      const c = [...prev];
      c.splice(safeIndex + 1, 0, copy);
      return c;
    });
    setIndex(safeIndex + 1);
    onToast?.('Page duplicated.');
  };

  const deleteCurrent = () => {
    if (items.length <= 1) {
      onToast?.('Keep at least one page.');
      return;
    }
    setItems((prev) => prev.filter((_, i) => i !== safeIndex));
    setIndex(Math.max(0, Math.min(safeIndex, items.length - 2)));
    haptic(15);
  };

  const insertBlankAfter = () => {
    const blank = {
      uid: `blank-${Date.now()}`,
      type: 'blank',
      sourceName: 'Blank Page',
      pageNumber: 1,
      width: 595.28,
      height: 841.89,
      thumbUrl: null,
      edit: defaultEditState(),
    };
    setItems((prev) => {
      const c = [...prev];
      c.splice(safeIndex + 1, 0, blank);
      return c;
    });
    setIndex(safeIndex + 1);
    onToast?.('Blank page inserted.');
  };

  // ── 4-Corner Perspective Handle Dragging with Magnifier Loupe ──────────────
  const cornerNames = ['TL', 'TR', 'BR', 'BL'];

  const startCornerDrag = (e, cornerIdx) => {
    e.stopPropagation();
    e.preventDefault();
    dragCornerRef.current = { kind: 'corner', idx: cornerIdx };
    if (displayCanvasRef.current) {
      loupeUrlRef.current = displayCanvasRef.current.toDataURL('image/jpeg', 0.7);
    }
    e.currentTarget.setPointerCapture?.(e.pointerId);
    updateDragFromEvent(e);
  };

  const startEdgeDrag = (e, edgeIdx) => {
    e.stopPropagation();
    e.preventDefault();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    dragCornerRef.current = {
      kind: 'edge',
      idx: edgeIdx,
      startX: (e.clientX - rect.left) / rect.width,
      startY: (e.clientY - rect.top) / rect.height,
      origCorners: (edit.corners || DEFAULT_CORNERS).map((c) => ({ ...c })),
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  const updateDragFromEvent = (e) => {
    const drag = dragCornerRef.current;
    const stage = stageRef.current;
    if (!drag || !stage) return;
    const rect = stage.getBoundingClientRect();
    const nx = clamp01((e.clientX - rect.left) / rect.width);
    const ny = clamp01((e.clientY - rect.top) / rect.height);

    if (drag.kind === 'corner') {
      const nextCorners = (edit.corners || DEFAULT_CORNERS).map((c, i) =>
        i === drag.idx ? { x: nx, y: ny } : c
      );
      updateCurrentEdit({ corners: nextCorners, usePerspective: true });
      setLoupe({
        cx: e.clientX,
        cy: e.clientY,
        normX: nx,
        normY: ny,
        label: cornerNames[drag.idx],
        bgUrl: loupeUrlRef.current,
      });
    } else if (drag.kind === 'edge') {
      const dx = nx - drag.startX;
      const dy = ny - drag.startY;
      // edgeIdx: 0=top (0,1), 1=right (1,2), 2=bottom (2,3), 3=left (3,0)
      const pairs = [[0, 1], [1, 2], [2, 3], [3, 0]];
      const [a, b] = pairs[drag.idx];
      const nextCorners = drag.origCorners.map((c) => ({ ...c }));
      if (drag.idx === 0 || drag.idx === 2) {
        nextCorners[a].y = clamp01(drag.origCorners[a].y + dy);
        nextCorners[b].y = clamp01(drag.origCorners[b].y + dy);
      } else {
        nextCorners[a].x = clamp01(drag.origCorners[a].x + dx);
        nextCorners[b].x = clamp01(drag.origCorners[b].x + dx);
      }
      updateCurrentEdit({ corners: nextCorners, usePerspective: true });
    }
  };

  const moveCornerDrag = (e) => {
    if (!dragCornerRef.current) return;
    e.preventDefault();
    updateDragFromEvent(e);
  };

  const endCornerDrag = () => {
    dragCornerRef.current = null;
    setLoupe(null);
  };

  // ── Swipe Left / Right between pages ───────────────────────────────────────
  const onStagePointerDown = (e) => {
    if (dragCornerRef.current !== null) return;
    if (toolTab === 'crop' && cropSub === 'perspective' && (viewMode === 'single' || viewMode === 'filmstrip')) return;
    if (viewMode === 'compare') return;
    swipeRef.current = { x: e.clientX, y: e.clientY };
  };

  const onStagePointerUp = (e) => {
    if (!swipeRef.current) return;
    const dx = e.clientX - swipeRef.current.x;
    const dy = e.clientY - swipeRef.current.y;
    swipeRef.current = null;
    if (Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && safeIndex < items.length - 1) {
        setIndex((i) => Math.min(items.length - 1, i + 1));
        haptic(8);
      } else if (dx > 0 && safeIndex > 0) {
        setIndex((i) => Math.max(0, i - 1));
        haptic(8);
      }
    }
  };

  // Generate SVG quad polygon points for perspective overlay
  const corners = edit.corners || DEFAULT_CORNERS;
  const quadPoints = corners.map((c) => `${c.x * 100},${c.y * 100}`).join(' ');
  const showPerspectiveHandles =
    (viewMode === 'single' || viewMode === 'filmstrip') &&
    toolTab === 'crop' &&
    cropSub === 'perspective';
  const showRectMask =
    (viewMode === 'single' || viewMode === 'filmstrip') &&
    toolTab === 'crop' &&
    cropSub === 'rect';

  // Loupe cropped mini-view (pure state, no ref read during render)
  const loupeBgStyle = loupe?.bgUrl
    ? {
        left: Math.min(window.innerWidth - 96, Math.max(8, loupe.cx - 44)),
        top: Math.max(66, loupe.cy - 118),
        backgroundImage: `url(${loupe.bgUrl})`,
        backgroundSize: '320% 320%',
        backgroundPosition: `${loupe.normX * 100}% ${loupe.normY * 100}%`,
      }
    : null;

  if (!current) return null;

  return (
    <div className="studio-overlay" role="dialog" aria-modal="true" aria-label={title}>
      {/* ── Top Bar ── */}
      <div className="studio-topbar">
        <button className="icon-btn" onClick={onClose} aria-label="Close studio">
          <X size={18} />
        </button>
        <div className="studio-topbar-title">
          <strong>{title}</strong>
          <span>
            Page {index + 1} / {items.length} · {current.sourceName}
          </span>
        </div>
        <button
          className="btn-primary"
          style={{ minHeight: 36, padding: '6px 14px', fontSize: '0.82rem' }}
          onClick={() => (onSaveAndMerge ? onSaveAndMerge() : onClose())}
        >
          <Check size={15} /> {saveLabel}
        </button>
      </div>

      {/* ── View Mode Switcher ── */}
      <div className="studio-view-bar">
        {VIEW_MODES.map(({ id, label, icon: IconComp }) => (
          <button
            key={id}
            className={`studio-pill${viewMode === id ? ' active' : ''}`}
            onClick={() => setViewMode(id)}
          >
            <IconComp size={13} /> {label}
          </button>
        ))}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
          <button
            className="mini-btn"
            style={{ width: 30, height: 30 }}
            disabled={index <= 0}
            onClick={() => setIndex((i) => i - 1)}
            aria-label="Previous page"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            className="mini-btn"
            style={{ width: 30, height: 30 }}
            disabled={index >= items.length - 1}
            onClick={() => setIndex((i) => i + 1)}
            aria-label="Next page"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* ── Main Stage ── */}
      <div
        className="studio-stage-area"
        onPointerDown={onStagePointerDown}
        onPointerUp={onStagePointerUp}
      >
        {viewMode === 'grid' ? (
          <div className="studio-grid-view">
            {items.map((it, idx) => (
              <div
                key={it.uid}
                className={`page-card${idx === index ? ' selected' : ''}`}
                onClick={() => { setIndex(idx); setViewMode('single'); }}
              >
                <span className="page-badge">#{idx + 1}</span>
                <div className="page-thumb-wrap">
                  {it.thumbUrl ? (
                    <img
                      src={it.thumbUrl}
                      alt={`Page ${idx + 1}`}
                      style={{
                        transform: `rotate(${(it.edit?.rotation || 0) + (it.edit?.tilt || 0)}deg)`,
                        filter:
                          it.edit?.mode === 'grayscale' || it.edit?.mode === 'document'
                            ? 'grayscale(1) contrast(1.15)'
                            : it.edit?.mode === 'bw'
                            ? 'grayscale(1) contrast(2.2)'
                            : it.edit?.mode === 'invert'
                            ? 'invert(1)'
                            : it.edit?.mode === 'magic'
                            ? 'contrast(1.22) brightness(1.06)'
                            : 'none',
                      }}
                    />
                  ) : (
                    <span style={{ color: '#64748b', fontSize: '0.76rem', fontWeight: 600 }}>Blank</span>
                  )}
                </div>
                <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)', textAlign: 'center', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {it.edit?.usePerspective ? 'Tilted · ' : ''}{it.edit?.mode !== 'original' ? `${it.edit?.mode}` : it.sourceName}
                </div>
              </div>
            ))}
          </div>
        ) : loadingPage ? (
          <div style={{ textAlign: 'center' }}>
            <div className="spinner" style={{ margin: '0 auto 10px' }} />
            <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>Loading page {index + 1}…</div>
          </div>
        ) : viewMode === 'compare' ? (
          <div className="studio-compare-wrap">
            <div className="studio-canvas-frame">
              <canvas ref={displayCanvasRef} className="studio-main-canvas" />
              <div
                className="studio-compare-orig"
                style={{ clipPath: `inset(0 ${100 - compareSplit}% 0 0)` }}
              >
                <canvas ref={origCanvasRef} className="studio-main-canvas" />
              </div>
              <div className="studio-compare-line" style={{ left: `${compareSplit}%` }} />
              <span className="studio-compare-tag left">Original</span>
              <span className="studio-compare-tag right">Edited</span>
            </div>
            <input
              type="range"
              min="0"
              max="100"
              value={compareSplit}
              onChange={(e) => setCompareSplit(Number(e.target.value))}
              className="range-slider"
              style={{ maxWidth: 360, marginTop: 12 }}
              aria-label="Before and after split"
            />
          </div>
        ) : (
          <div
            ref={stageRef}
            className="studio-canvas-frame"
            onPointerMove={moveCornerDrag}
            onPointerUp={endCornerDrag}
            onPointerCancel={endCornerDrag}
          >
            <canvas ref={displayCanvasRef} className="studio-main-canvas" />

            {/* Alignment Grid Overlay during fine tilt / rotate */}
            {showGridOverlay && toolTab === 'rotate' && (
              <div className="studio-align-grid" />
            )}

            {/* 4-Corner Perspective Tilt / Warp Overlay */}
            {showPerspectiveHandles && (
              <>
                <svg className="studio-quad-svg" viewBox="0 0 100 100" preserveAspectRatio="none">
                  <defs>
                    <mask id="pfQuadHole">
                      <rect x="0" y="0" width="100" height="100" fill="white" />
                      <polygon points={quadPoints} fill="black" />
                    </mask>
                  </defs>
                  <rect x="0" y="0" width="100" height="100" fill="rgba(0,0,0,0.48)" mask="url(#pfQuadHole)" />
                  <polygon
                    points={quadPoints}
                    fill="rgba(79,124,255,0.08)"
                    stroke="#4f7cff"
                    strokeWidth="0.7"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {corners.map((c, ci) => (
                  <button
                    key={ci}
                    type="button"
                    className="studio-corner-handle"
                    style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                    onPointerDown={(e) => startCornerDrag(e, ci)}
                    aria-label={`Corner ${cornerNames[ci]}`}
                  >
                    <span>{cornerNames[ci]}</span>
                  </button>
                ))}

                {[[0, 1, 'Top'], [1, 2, 'Right'], [2, 3, 'Bottom'], [3, 0, 'Left']].map(([a, b, lbl], ei) => {
                  const mx = ((corners[a].x + corners[b].x) / 2) * 100;
                  const my = ((corners[a].y + corners[b].y) / 2) * 100;
                  return (
                    <button
                      key={`edge-${ei}`}
                      type="button"
                      className="studio-edge-handle"
                      style={{ left: `${mx}%`, top: `${my}%` }}
                      onPointerDown={(e) => startEdgeDrag(e, ei)}
                      aria-label={`${lbl} edge`}
                    />
                  );
                })}
              </>
            )}

            {/* Rect Crop Mask */}
            {showRectMask && (
              <>
                <div className="crop-mask" style={{ top: 0, left: 0, right: 0, height: `${edit.crop.top}%` }} />
                <div className="crop-mask" style={{ bottom: 0, left: 0, right: 0, height: `${edit.crop.bottom}%` }} />
                <div className="crop-mask" style={{ top: `${edit.crop.top}%`, bottom: `${edit.crop.bottom}%`, left: 0, width: `${edit.crop.left}%` }} />
                <div className="crop-mask" style={{ top: `${edit.crop.top}%`, bottom: `${edit.crop.bottom}%`, right: 0, width: `${edit.crop.right}%` }} />
              </>
            )}
          </div>
        )}

        {/* Magnifier Loupe when dragging a 4-corner handle */}
        {loupe && loupeBgStyle && (
          <div className="studio-loupe" style={loupeBgStyle}>
            <div className="studio-loupe-cross" />
            <span className="studio-loupe-tag">{loupe.label}</span>
          </div>
        )}
      </div>

      {/* Filmstrip thumbnails */}
      {viewMode === 'filmstrip' && (
        <div className="studio-filmstrip">
          {items.map((it, idx) => (
            <button
              key={it.uid}
              className={`studio-strip-thumb${idx === index ? ' active' : ''}`}
              onClick={() => setIndex(idx)}
            >
              {it.thumbUrl ? <img src={it.thumbUrl} alt={`Page ${idx + 1}`} /> : <span>B</span>}
              <em>{idx + 1}</em>
            </button>
          ))}
        </div>
      )}

      {/* ── Active Tool Inspector Panel ── */}
      {viewMode !== 'grid' && (
        <div className="studio-controls">
          {toolTab === 'crop' && (
            <div className="studio-ctrl-body">
              <div className="segmented" style={{ marginBottom: 10 }}>
                <button
                  className={`seg-btn${cropSub === 'perspective' ? ' active' : ''}`}
                  onClick={() => { setCropSub('perspective'); updateCurrentEdit({ usePerspective: true }); }}
                >
                  4-Corner Tilt
                </button>
                <button
                  className={`seg-btn${cropSub === 'rect' ? ' active' : ''}`}
                  onClick={() => { setCropSub('rect'); updateCurrentEdit({ usePerspective: false }); }}
                >
                  Rect Crop
                </button>
              </div>
              {cropSub === 'perspective' ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                  <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                    Drag any of the 8 handles (4 corners to tilt, 4 edges to slide).
                  </span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn-ghost"
                      style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                      onClick={() => updateCurrentEdit({ corners: DEFAULT_CORNERS.map((p) => ({ ...p })), usePerspective: false })}
                    >
                      Reset
                    </button>
                    <button
                      className="btn-secondary"
                      style={{ minHeight: 32, padding: '4px 10px', fontSize: '0.76rem' }}
                      onClick={() => setViewMode('compare')}
                    >
                      <Maximize2 size={12} /> Preview Warp
                    </button>
                  </div>
                </div>
              ) : (
                <div className="studio-sliders-2x2">
                  {[['top', 'Top'], ['bottom', 'Bottom'], ['left', 'Left'], ['right', 'Right']].map(([k, lbl]) => (
                    <div className="field" key={k} style={{ gap: 2 }}>
                      <label style={{ fontSize: '0.74rem' }}>{lbl} <span>{edit.crop[k]}%</span></label>
                      <input
                        type="range"
                        className="range-slider"
                        min="0"
                        max="38"
                        value={edit.crop[k]}
                        onChange={(e) => updateCurrentEdit({ crop: { ...edit.crop, [k]: Number(e.target.value) } })}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {toolTab === 'rotate' && (
            <div className="studio-ctrl-body">
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                <button className="btn-secondary" style={{ flex: 1, minHeight: 36, fontSize: '0.8rem' }} onClick={() => updateCurrentEdit({ rotation: (edit.rotation + 270) % 360 })}>
                  <RotateCcw size={14} /> -90°
                </button>
                <button className="btn-secondary" style={{ flex: 1, minHeight: 36, fontSize: '0.8rem' }} onClick={() => updateCurrentEdit({ rotation: (edit.rotation + 90) % 360 })}>
                  <RotateCw size={14} /> +90°
                </button>
                <button className="btn-secondary" style={{ flex: 1, minHeight: 36, fontSize: '0.8rem' }} onClick={() => updateCurrentEdit({ rotation: (edit.rotation + 180) % 360 })}>
                  180°
                </button>
                <button className="btn-ghost" style={{ minHeight: 36, fontSize: '0.78rem' }} onClick={() => setShowGridOverlay((g) => !g)}>
                  Grid {showGridOverlay ? 'On' : 'Off'}
                </button>
              </div>
              <div className="field" style={{ gap: 2 }}>
                <label style={{ fontSize: '0.76rem' }}>Fine Straighten / Tilt <span>{edit.tilt > 0 ? `+${edit.tilt}` : edit.tilt}°</span></label>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    type="range"
                    className="range-slider"
                    min="-45"
                    max="45"
                    step="0.5"
                    value={edit.tilt || 0}
                    onChange={(e) => updateCurrentEdit({ tilt: Number(e.target.value) })}
                  />
                  <button className="btn-ghost" style={{ minHeight: 30, padding: '2px 8px', fontSize: '0.74rem' }} onClick={() => updateCurrentEdit({ tilt: 0 })}>
                    0°
                  </button>
                </div>
              </div>
            </div>
          )}

          {toolTab === 'mode' && (
            <div className="studio-ctrl-body">
              <div className="studio-mode-strip">
                {DOC_MODES.map((m) => (
                  <button
                    key={m.id}
                    className={`studio-mode-chip${edit.mode === m.id ? ' active' : ''}`}
                    onClick={() => updateCurrentEdit({ mode: m.id })}
                  >
                    <strong>{m.label}</strong>
                    <span>{m.desc}</span>
                  </button>
                ))}
              </div>
              <div className="studio-sliders-2x2" style={{ marginTop: 8 }}>
                <div className="field" style={{ gap: 2 }}>
                  <label style={{ fontSize: '0.74rem' }}><SlidersHorizontal size={11} /> Brightness <span>{edit.brightness}</span></label>
                  <input type="range" className="range-slider" min="-45" max="45" value={edit.brightness || 0} onChange={(e) => updateCurrentEdit({ brightness: Number(e.target.value) })} />
                </div>
                <div className="field" style={{ gap: 2 }}>
                  <label style={{ fontSize: '0.74rem' }}>Contrast <span>{edit.contrast}</span></label>
                  <input type="range" className="range-slider" min="-45" max="45" value={edit.contrast || 0} onChange={(e) => updateCurrentEdit({ contrast: Number(e.target.value) })} />
                </div>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
                <button
                  className="btn-ghost"
                  style={{ minHeight: 30, padding: '4px 10px', fontSize: '0.75rem' }}
                  onClick={() => applyToAll(['mode', 'brightness', 'contrast'])}
                >
                  Apply mode to all {items.length} pages
                </button>
              </div>
            </div>
          )}

          {toolTab === 'arrange' && (
            <div className="studio-ctrl-body">
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', alignSelf: 'center' }}>
                  Move pages Up / Down ({items.length})
                </span>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button className="btn-ghost" style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.74rem' }} onClick={duplicateCurrent}>
                    <Copy size={12} /> Copy
                  </button>
                  <button className="btn-ghost" style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.74rem' }} onClick={insertBlankAfter}>
                    <FilePlus2 size={12} /> Blank
                  </button>
                  <button className="btn-danger" style={{ minHeight: 30, padding: '3px 9px', fontSize: '0.74rem' }} onClick={deleteCurrent}>
                    <Trash2 size={12} /> Del
                  </button>
                </div>
              </div>

              <div className="arrange-updown-list">
                {items.map((it, idx) => (
                  <div
                    key={it.uid}
                    className={`arrange-updown-row${idx === safeIndex ? ' active' : ''}`}
                    onClick={() => setIndex(idx)}
                  >
                    <span className="arrange-num">{idx + 1}</span>
                    <div className="arrange-thumb">
                      {it.thumbUrl ? (
                        <img
                          src={it.thumbUrl}
                          alt={`Page ${idx + 1}`}
                          style={{ transform: `rotate(${(it.edit?.rotation || 0) + (it.edit?.tilt || 0)}deg)` }}
                        />
                      ) : (
                        <span>B</span>
                      )}
                    </div>
                    <div className="arrange-meta">
                      <strong className="ellipsis">{it.sourceName}</strong>
                      <span>
                        {it.type === 'pdf' ? `Page ${it.pageNumber}` : it.type === 'blank' ? 'Blank page' : 'Image'}
                        {it.edit?.mode && it.edit.mode !== 'original' ? ` · ${it.edit.mode}` : ''}
                      </span>
                    </div>
                    <div className="arrange-btns" onClick={(e) => e.stopPropagation()}>
                      <button
                        className="arrange-arrow-btn"
                        disabled={idx === 0}
                        onClick={() => movePage(idx, idx - 1)}
                        aria-label={`Move page ${idx + 1} up`}
                        title="Move Up"
                      >
                        <ArrowUp size={16} />
                      </button>
                      <button
                        className="arrange-arrow-btn"
                        disabled={idx >= items.length - 1}
                        onClick={() => movePage(idx, idx + 1)}
                        aria-label={`Move page ${idx + 1} down`}
                        title="Move Down"
                      >
                        <ArrowDown size={16} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── Bottom Tool Tabs ── */}
          <div className="studio-tab-bar">
            {TOOL_TABS.map(({ id, label, icon: IconComp }) => (
              <button
                key={id}
                className={`studio-tab-btn${toolTab === id ? ' active' : ''}`}
                onClick={() => setToolTab(id)}
              >
                <IconComp size={18} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
