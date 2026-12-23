import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FilePlus2,
  RotateCcw,
  RotateCw,
  Trash2,
  CheckSquare,
  Square,
} from 'lucide-react';
import { renderThumbnails } from '../engines/pdfjs.js';

export function PageGridEditor({ file, mode, onPlanChange, onError }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [totalPages, setTotalPages] = useState(0);

  useEffect(() => {
    let active = true;
    renderThumbnails(file, { maxPages: 80, width: 220 })
      .then(({ thumbs, totalPages: tp }) => {
        if (!active) return;
        setTotalPages(tp);
        const init = thumbs.map((t) => ({
          uid: `p-${t.pageNumber}`,
          type: 'source',
          index: t.pageNumber - 1,
          pageNumber: t.pageNumber,
          dataUrl: t.dataUrl,
          rotation: 0,
          selected: mode === 'extract' ? t.pageNumber === 1 : false,
          width: t.width,
          height: t.height,
        }));
        // If PDF has >80 pages, keep remaining pages in plan silently
        for (let i = thumbs.length + 1; i <= tp; i++) {
          init.push({
            uid: `p-${i}`,
            type: 'source',
            index: i - 1,
            pageNumber: i,
            dataUrl: null,
            rotation: 0,
            selected: false,
            width: 595.28,
            height: 841.89,
          });
        }
        setItems(init);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setLoading(false);
        onError?.(err?.message || 'Could not read PDF pages.');
      });
    return () => { active = false; };
  }, [file, mode]);

  useEffect(() => {
    if (!items.length) return;
    let plan = items;
    if (mode === 'remove-pages') {
      plan = items.filter((it) => !it.selected);
    } else if (mode === 'extract') {
      plan = items.filter((it) => it.selected);
    }
    onPlanChange(plan.map(({ type, index, rotation, width, height }) => ({ type, index, rotation, width, height })), items);
  }, [items, mode]);

  const toggleSelect = (uid) => {
    setItems((prev) => prev.map((it) => (it.uid === uid ? { ...it, selected: !it.selected } : it)));
  };

  const rotateOne = (uid, delta) => {
    setItems((prev) => prev.map((it) => (it.uid === uid ? { ...it, rotation: (it.rotation + delta + 360) % 360 } : it)));
  };

  const rotateAll = (delta) => {
    setItems((prev) => prev.map((it) => ({ ...it, rotation: (it.rotation + delta + 360) % 360 })));
  };

  const move = (idx, dir) => {
    const next = idx + dir;
    if (next < 0 || next >= items.length) return;
    setItems((prev) => {
      const copy = [...prev];
      [copy[idx], copy[next]] = [copy[next], copy[idx]];
      return copy;
    });
  };

  const duplicate = (idx) => {
    setItems((prev) => {
      const copy = [...prev];
      const src = copy[idx];
      copy.splice(idx + 1, 0, { ...src, uid: `${src.uid}-dup-${Date.now()}`, selected: false });
      return copy;
    });
  };

  const removeAt = (idx) => {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const insertBlank = () => {
    setItems((prev) => [
      ...prev,
      {
        uid: `blank-${Date.now()}`,
        type: 'blank',
        index: -1,
        pageNumber: 'Blank',
        dataUrl: null,
        rotation: 0,
        selected: false,
        width: prev[0]?.width || 595.28,
        height: prev[0]?.height || 841.89,
      },
    ]);
  };

  const selectAll = (val) => setItems((prev) => prev.map((it) => ({ ...it, selected: val })));
  const selectOddEven = (parity) =>
    setItems((prev) => prev.map((it, i) => ({ ...it, selected: i % 2 === parity })));
  const reverseOrder = () => setItems((prev) => [...prev].reverse());

  if (loading) {
    return (
      <div className="panel" style={{ textAlign: 'center', padding: 36 }}>
        <div className="spinner" style={{ margin: '0 auto 12px', width: 34, height: 34 }} />
        <div style={{ color: 'var(--text-secondary)', fontSize: '0.88rem' }}>Rendering page previews…</div>
      </div>
    );
  }

  const selCount = items.filter((i) => i.selected).length;

  return (
    <div className="panel">
      <div className="panel-title">
        <span>
          {totalPages} page{totalPages === 1 ? '' : 's'}
          {(mode === 'remove-pages' || mode === 'extract') ? ` · ${selCount} selected` : ''}
        </span>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(mode === 'remove-pages' || mode === 'extract') && (
            <>
              <button className="btn-ghost" onClick={() => selectAll(true)}><CheckSquare size={14} /> All</button>
              <button className="btn-ghost" onClick={() => selectAll(false)}><Square size={14} /> None</button>
              <button className="btn-ghost" onClick={() => selectOddEven(0)}>Odd</button>
              <button className="btn-ghost" onClick={() => selectOddEven(1)}>Even</button>
            </>
          )}
          {(mode === 'rotate' || mode === 'reorder') && (
            <>
              <button className="btn-ghost" onClick={() => rotateAll(-90)}><RotateCcw size={14} /> All -90°</button>
              <button className="btn-ghost" onClick={() => rotateAll(90)}><RotateCw size={14} /> All +90°</button>
            </>
          )}
          {mode === 'reorder' && (
            <>
              <button className="btn-ghost" onClick={reverseOrder}>Reverse</button>
              <button className="btn-ghost" onClick={insertBlank}><FilePlus2 size={14} /> Blank</button>
            </>
          )}
        </div>
      </div>

      <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginBottom: 8 }}>
        {mode === 'remove-pages' && 'Tap pages to mark them for deletion (highlighted red).'}
        {mode === 'extract' && 'Tap pages to include in the extracted PDF.'}
        {mode === 'rotate' && 'Use the rotate buttons on individual pages or rotate all at once.'}
        {mode === 'reorder' && 'Reorder pages with arrows, rotate, duplicate, delete, or add blank pages.'}
      </div>

      <div className="page-grid">
        {items.map((it, idx) => {
          const isSel = it.selected;
          const cardClass = `page-card${
            isSel ? (mode === 'remove-pages' ? ' selected-danger' : ' selected') : ''
          }`;
          return (
            <div
              key={it.uid}
              className={cardClass}
              onClick={() => {
                if (mode === 'remove-pages' || mode === 'extract') toggleSelect(it.uid);
              }}
            >
              <span className="page-badge">
                {it.type === 'blank' ? 'Blank' : `#${it.pageNumber}`}
                {it.rotation ? ` · ${it.rotation}°` : ''}
              </span>

              <div className="page-thumb-wrap">
                {it.dataUrl ? (
                  <img
                    src={it.dataUrl}
                    alt={`Page ${it.pageNumber}`}
                    style={{ transform: `rotate(${it.rotation}deg)` }}
                  />
                ) : (
                  <div style={{ color: '#64748b', fontSize: '0.78rem', fontWeight: 600 }}>
                    {it.type === 'blank' ? 'Blank Page' : `Page ${it.pageNumber}`}
                  </div>
                )}
              </div>

              {(mode === 'rotate' || mode === 'reorder') && (
                <div className="page-card-actions" onClick={(e) => e.stopPropagation()}>
                  {mode === 'reorder' && (
                    <button className="mini-btn" onClick={() => move(idx, -1)} disabled={idx === 0} title="Move left">
                      <ChevronLeft size={14} />
                    </button>
                  )}
                  <button className="mini-btn" onClick={() => rotateOne(it.uid, -90)} title="Rotate left">
                    <RotateCcw size={13} />
                  </button>
                  <button className="mini-btn" onClick={() => rotateOne(it.uid, 90)} title="Rotate right">
                    <RotateCw size={13} />
                  </button>
                  {mode === 'reorder' && (
                    <>
                      <button className="mini-btn" onClick={() => duplicate(idx)} title="Duplicate">
                        <Copy size={13} />
                      </button>
                      <button className="mini-btn danger" onClick={() => removeAt(idx)} disabled={items.length <= 1} title="Remove">
                        <Trash2 size={13} />
                      </button>
                      <button className="mini-btn" onClick={() => move(idx, 1)} disabled={idx === items.length - 1} title="Move right">
                        <ChevronRight size={14} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
