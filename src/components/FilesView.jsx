import { useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  CheckSquare,
  Download,
  ExternalLink,
  Eye,
  FileText,
  FolderPlus,
  Merge,
  MoreVertical,
  Pencil,
  Search,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { FILE_BADGE_META, fmtShortDate } from '../utils/fileLibrary.js';
import { fmtSize, openOutputFileExternally, saveOutputFile, shareOutputFile } from '../utils/platform.js';
import { getToolById } from '../tools.js';

const TABS = [
  { id: 'all', label: 'All Files' },
  { id: 'recent', label: 'Recent' },
  { id: 'favorites', label: 'Favorites' },
];

const TYPE_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'pdf', label: 'PDF' },
  { id: 'word', label: 'Word' },
  { id: 'excel', label: 'Excel' },
  { id: 'ppt', label: 'PPT' },
  { id: 'image', label: 'Images' },
];

const SORT_OPTIONS = [
  { id: 'date-desc', label: 'Newest first' },
  { id: 'date-asc', label: 'Oldest first' },
  { id: 'name-asc', label: 'Name (A → Z)' },
  { id: 'size-desc', label: 'Largest first' },
];

export function FilesView({
  files,
  onImportFiles,
  onOpenPreview,
  onToggleFavorite,
  onRenameFile,
  onDeleteFile,
  onBatchDelete,
  onBatchMerge,
  onOpenInTool,
  onScan,
  onToast,
}) {
  const [tab, setTab] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [showSearch, setShowSearch] = useState(false);
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('date-desc');
  const [showSort, setShowSort] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [menuFile, setMenuFile] = useState(null);
  const [renameTarget, setRenameTarget] = useState(null);
  const [renameValue, setRenameValue] = useState('');

  const importInputRef = useRef(null);

  const visibleFiles = useMemo(() => {
    let list = [...files];
    if (tab === 'favorites') list = list.filter((f) => f.favorite);
    else if (tab === 'recent') list = [...list].sort((a, b) => (b.lastOpenedAt || b.updatedAt || 0) - (a.lastOpenedAt || a.updatedAt || 0)).slice(0, 20);

    if (typeFilter !== 'all') list = list.filter((f) => f.kind === typeFilter);
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((f) => f.filename.toLowerCase().includes(q) || (f.toolName || '').toLowerCase().includes(q));

    if (tab !== 'recent') {
      list.sort((a, b) => {
        if (sortBy === 'date-asc') return (a.updatedAt || 0) - (b.updatedAt || 0);
        if (sortBy === 'name-asc') return a.filename.localeCompare(b.filename);
        if (sortBy === 'size-desc') return (b.size || 0) - (a.size || 0);
        return (b.updatedAt || 0) - (a.updatedAt || 0);
      });
    }
    return list;
  }, [files, tab, typeFilter, query, sortBy]);

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
  };

  const handleRenameSubmit = (e) => {
    e.preventDefault();
    if (!renameTarget || !renameValue.trim()) return;
    onRenameFile(renameTarget.id, renameValue.trim());
    setRenameTarget(null);
  };

  const quickToolsFor = (kind) => {
    if (kind === 'pdf') return ['compress', 'sign', 'edit', 'watermark', 'protect', 'split', 'pdf-to-jpg', 'ai-summarize'];
    if (kind === 'image') return ['jpg-to-pdf', 'scan-to-pdf', 'ocr'];
    if (kind === 'word') return ['word-to-pdf'];
    if (kind === 'excel') return ['excel-to-pdf'];
    if (kind === 'ppt') return ['ppt-to-pdf'];
    return [];
  };

  return (
    <main className="files-hub">
      {/* Header matching clean Play Store reader layout */}
      <div className="files-header">
        <h1>Files</h1>
        <div className="files-header-actions">
          <button
            className={`icon-btn-clean${showSearch ? ' active' : ''}`}
            onClick={() => { setShowSearch((s) => !s); if (showSearch) setQuery(''); }}
            aria-label="Search files"
            title="Search"
          >
            <Search size={20} />
          </button>
          <button
            className={`icon-btn-clean${selectMode ? ' active' : ''}`}
            onClick={() => (selectMode ? exitSelectMode() : setSelectMode(true))}
            aria-label="Multi-select"
            title="Select multiple"
          >
            <CheckSquare size={20} />
          </button>
          <button
            className={`icon-btn-clean${showSort ? ' active' : ''}`}
            onClick={() => setShowSort((s) => !s)}
            aria-label="Sort files"
            title="Sort"
          >
            <ArrowDownUp size={20} />
          </button>
          <button
            className="icon-btn-clean"
            onClick={() => importInputRef.current?.click()}
            aria-label="Import files"
            title="Import files"
          >
            <FolderPlus size={20} />
          </button>
          <input
            ref={importInputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt,.md,application/pdf,image/*"
            className="upload-input"
            onChange={(e) => {
              if (e.target.files?.length) onImportFiles(Array.from(e.target.files));
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Expandable Search Bar */}
      {showSearch && (
        <div className="files-search-row">
          <div className="search-wrap" style={{ maxWidth: '100%' }}>
            <Search size={16} className="search-icon" />
            <input
              autoFocus
              className="search-input"
              style={{ height: 42 }}
              placeholder="Search your files…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <button className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">
                <X size={13} />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Sort Dropdown Bar */}
      {showSort && (
        <div className="files-sort-strip">
          {SORT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              className={`studio-pill${sortBy === opt.id ? ' active' : ''}`}
              onClick={() => { setSortBy(opt.id); setShowSort(false); }}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}

      {/* Primary Pill Tabs: All Files | Recent | Favorites */}
      <div className="files-pill-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={tab === t.id}
            className={`files-pill-tab${tab === t.id ? ' active' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Secondary Type Filter Strip */}
      <div className="files-type-strip">
        {TYPE_FILTERS.map((tf) => (
          <button
            key={tf.id}
            className={`files-type-chip${typeFilter === tf.id ? ' active' : ''}`}
            onClick={() => setTypeFilter(tf.id)}
          >
            {tf.label}
          </button>
        ))}
      </div>

      {/* Multi-Select Batch Action Bar */}
      {selectMode && (
        <div className="files-batch-bar">
          <span>{selectedIds.length} selected</span>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className="btn-primary"
              style={{ minHeight: 34, padding: '4px 12px', fontSize: '0.8rem' }}
              disabled={selectedIds.length < 2}
              onClick={() => {
                const picked = files.filter((f) => selectedIds.includes(f.id) && (f.kind === 'pdf' || f.kind === 'image'));
                if (picked.length < 2) {
                  onToast?.('Select at least 2 PDF or image files to merge.');
                  return;
                }
                onBatchMerge(picked);
                exitSelectMode();
              }}
            >
              <Merge size={14} /> Merge
            </button>
            <button
              className="btn-danger"
              style={{ minHeight: 34, padding: '4px 10px', fontSize: '0.8rem' }}
              disabled={selectedIds.length === 0}
              onClick={() => { onBatchDelete(selectedIds); exitSelectMode(); }}
            >
              <Trash2 size={14} /> Delete
            </button>
            <button className="btn-ghost" style={{ minHeight: 34, padding: '4px 10px', fontSize: '0.8rem' }} onClick={exitSelectMode}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* File Cards List */}
      {visibleFiles.length === 0 ? (
        <div className="files-empty">
          <div className="files-empty-icon">
            <FileText size={32} />
          </div>
          <h3>{query ? 'No matching files' : tab === 'favorites' ? 'No favorites yet' : 'Your library is empty'}</h3>
          <p>
            {query
              ? `Nothing matched "${query}".`
              : tab === 'favorites'
              ? 'Tap the ⋮ menu on any file to star it for quick access.'
              : 'Import PDFs, Word, Excel, PowerPoint, or images — or tap + to scan documents straight to PDF.'}
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap', marginTop: 14 }}>
            <button className="btn-primary" onClick={onScan}>Scan Document</button>
            <button className="btn-secondary" onClick={() => importInputRef.current?.click()}>Import File</button>
          </div>
        </div>
      ) : (
        <div className="reader-list">
          {visibleFiles.map((f) => {
            const badge = FILE_BADGE_META[f.kind] || FILE_BADGE_META.file;
            const isSelected = selectedIds.includes(f.id);
            return (
              <div
                key={f.id}
                className={`reader-card${isSelected ? ' selected' : ''}`}
                onClick={() => (selectMode ? toggleSelect(f.id) : onOpenPreview(f))}
              >
                {selectMode && (
                  <input
                    type="checkbox"
                    checked={isSelected}
                    onChange={() => toggleSelect(f.id)}
                    onClick={(e) => e.stopPropagation()}
                    className="reader-checkbox"
                    aria-label={`Select ${f.filename}`}
                  />
                )}

                <div className="reader-thumb">
                  {f.thumbUrl ? (
                    <img src={f.thumbUrl} alt={f.filename} />
                  ) : (
                    <div className="reader-thumb-fallback" style={{ color: badge.color, background: badge.bg }}>
                      <FileText size={24} />
                    </div>
                  )}
                  <span className="reader-type-badge" style={{ background: badge.color }}>
                    {badge.label}
                  </span>
                </div>

                <div className="reader-meta">
                  <div className="reader-name">
                    {f.favorite && <Star size={13} fill="#f59e0b" color="#f59e0b" style={{ flexShrink: 0, marginRight: 4, verticalAlign: '-1px' }} />}
                    {f.filename}
                  </div>
                  <div className="reader-sub">
                    {f.pageCount ? <span className="reader-page-chip">{f.pageCount}</span> : null}
                    <span>{fmtShortDate(f.updatedAt)}</span>
                    <span>{fmtSize(f.size)}</span>
                  </div>
                </div>

                {!selectMode && (
                  <div className="reader-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      className="reader-icon-btn"
                      aria-label={`Share ${f.filename}`}
                      onClick={async () => {
                        await shareOutputFile(f.blob, f.filename, f.mimeType);
                      }}
                    >
                      <Share2 size={18} />
                    </button>
                    <button
                      className="reader-icon-btn"
                      aria-label={`More actions for ${f.filename}`}
                      onClick={() => setMenuFile(f)}
                    >
                      <MoreVertical size={18} />
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Action Bottom Sheet for a file */}
      {menuFile && (
        <div className="modal-backdrop sheet-backdrop" onClick={() => setMenuFile(null)}>
          <div className="action-sheet" role="dialog" aria-modal="true" aria-label={menuFile.filename} onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-file-head">
              <strong className="ellipsis">{menuFile.filename}</strong>
              <span>{fmtSize(menuFile.size)}{menuFile.pageCount ? ` · ${menuFile.pageCount} page(s)` : ''} · {menuFile.toolName || 'Saved'}</span>
            </div>

            <div className="sheet-actions-grid">
              <button className="sheet-action-btn" onClick={() => { onOpenPreview(menuFile); setMenuFile(null); }}>
                <Eye size={18} /> Preview
              </button>
              <button className="sheet-action-btn" onClick={async () => { await openOutputFileExternally(menuFile.blob, menuFile.filename, menuFile.mimeType); setMenuFile(null); }}>
                <ExternalLink size={18} /> Open App
              </button>
              <button className="sheet-action-btn" onClick={() => { onToggleFavorite(menuFile.id); setMenuFile(null); }}>
                <Star size={18} fill={menuFile.favorite ? '#f59e0b' : 'none'} color={menuFile.favorite ? '#f59e0b' : 'currentColor'} />
                {menuFile.favorite ? 'Unstar' : 'Favorite'}
              </button>
              <button className="sheet-action-btn" onClick={() => { setRenameTarget(menuFile); setRenameValue(menuFile.filename); setMenuFile(null); }}>
                <Pencil size={18} /> Rename
              </button>
              <button className="sheet-action-btn" onClick={async () => { await saveOutputFile(menuFile.blob, menuFile.filename, menuFile.mimeType); onToast?.(`Saved ${menuFile.filename}`); setMenuFile(null); }}>
                <Download size={18} /> Save Copy
              </button>
              <button className="sheet-action-btn" onClick={async () => { await shareOutputFile(menuFile.blob, menuFile.filename, menuFile.mimeType); setMenuFile(null); }}>
                <Share2 size={18} /> Share
              </button>
            </div>

            {quickToolsFor(menuFile.kind).length > 0 && (
              <div style={{ marginTop: 14 }}>
                <div className="chain-label">Edit / Convert with Tool</div>
                <div className="chain-chips">
                  {quickToolsFor(menuFile.kind).map((tid) => {
                    const tool = getToolById(tid);
                    if (!tool) return null;
                    return (
                      <button
                        key={tid}
                        className="btn-ghost"
                        style={{ minHeight: 34, padding: '5px 10px', fontSize: '0.78rem' }}
                        onClick={() => { onOpenInTool(tool, menuFile); setMenuFile(null); }}
                      >
                        {tool.shortName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              className="btn-danger"
              style={{ width: '100%', justifyContent: 'center', marginTop: 16 }}
              onClick={() => { onDeleteFile(menuFile.id); setMenuFile(null); }}
            >
              <Trash2 size={16} /> Delete from Files
            </button>
          </div>
        </div>
      )}

      {/* Rename Dialog */}
      {renameTarget && (
        <div className="modal-backdrop" onClick={() => setRenameTarget(null)}>
          <form className="modal-card" role="dialog" aria-modal="true" aria-label="Rename file" onClick={(e) => e.stopPropagation()} onSubmit={handleRenameSubmit}>
            <div className="modal-head">
              <h2>Rename file</h2>
              <button type="button" className="icon-btn" onClick={() => setRenameTarget(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <input
              autoFocus
              className="input"
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
            />
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', marginTop: 16 }}>
              <button type="button" className="btn-ghost" onClick={() => setRenameTarget(null)}>Cancel</button>
              <button type="submit" className="btn-primary">Save name</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
