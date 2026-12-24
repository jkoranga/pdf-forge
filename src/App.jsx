import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  FilePlus2,
  FileStack,
  FolderOpen,
  Home,
  Images,
  LayoutGrid,
  Merge,
  Moon,
  PenTool,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  WifiOff,
  X,
  Minimize2,
} from 'lucide-react';
import { CATEGORIES, TOOLS, getToolById } from './tools.js';
import { ToolIcon } from './components/ToolIcon.jsx';
import { ToolWorkspace } from './components/ToolWorkspace.jsx';
import { FilePreviewModal } from './components/FilePreviewModal.jsx';
import { FilesView } from './components/FilesView.jsx';
import { ScannerModal } from './components/ScannerModal.jsx';
import {
  clearLibraryFiles,
  deleteLibraryFile,
  listLibraryFiles,
  saveLibraryFile,
  updateLibraryFile,
} from './utils/fileLibrary.js';
import {
  addHistoryEntry,
  clearHistory,
  isAndroidApp,
  loadSettings,
  saveSettings,
} from './utils/platform.js';
import './index.css';

export default function App() {
  const [navTab, setNavTab] = useState('files'); // 'files' | 'home'
  const [activeTool, setActiveTool] = useState(null);
  const [chainedFile, setChainedFile] = useState(null);
  const [chainedFiles, setChainedFiles] = useState(null);
  const [autoStudio, setAutoStudio] = useState(false);

  const [activeCategory, setActiveCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null); // 'settings' | 'privacy' | 'quick-add' | null
  const [scannerOpen, setScannerOpen] = useState(false);
  const [libraryFiles, setLibraryFiles] = useState([]);
  const [settings, setSettings] = useState(() => loadSettings());
  const [toast, setToast] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);

  const searchRef = useRef(null);
  const importRef = useRef(null);
  const toastTimer = useRef(null);

  // Load persistent IndexedDB Files library on startup
  const refreshLibrary = useCallback(async () => {
    const rows = await listLibraryFiles();
    setLibraryFiles(rows);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { refreshLibrary(); }, 0);
    return () => clearTimeout(t);
  }, [refreshLibrary]);

  // Sync theme to document root + mobile browser chrome + Android status bar
  useEffect(() => {
    const theme = settings.theme || 'light';
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'light' ? '#f4f6fb' : '#0b0d14');
    if (isAndroidApp() && typeof window.AndroidBridge.setTheme === 'function') {
      try { window.AndroidBridge.setTheme(theme === 'dark'); } catch { /* ignore */ }
    }
    saveSettings(settings);
  }, [settings]);

  // History API integration for Android hardware Back button & browser Back
  useEffect(() => {
    const onPop = (e) => {
      const toolId = e.state?.toolId || null;
      setModal(null);
      setScannerOpen(false);
      setPreviewFile(null);
      if (toolId) {
        const found = getToolById(toolId);
        setActiveTool(found);
      } else {
        setActiveTool(null);
        setChainedFile(null);
        setChainedFiles(null);
        setAutoStudio(false);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const showToast = useCallback((msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  }, []);

  const openTool = useCallback((tool, file = null, multiFiles = null, openStudioNow = false) => {
    setChainedFile(file);
    setChainedFiles(multiFiles);
    setAutoStudio(openStudioNow);
    setActiveTool(tool);
    setModal(null);
    setScannerOpen(false);
    try { window.history.pushState({ toolId: tool.id }, '', `#${tool.id}`); } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const goTab = useCallback((tab) => {
    setActiveTool(null);
    setChainedFile(null);
    setChainedFiles(null);
    setAutoStudio(false);
    setModal(null);
    setScannerOpen(false);
    setNavTab(tab);
    try {
      if (window.location.hash) window.history.pushState({ toolId: null }, '', window.location.pathname);
    } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (previewFile) setPreviewFile(null);
        else if (scannerOpen) setScannerOpen(false);
        else if (modal) setModal(null);
        else if (activeTool) goTab(navTab);
      } else if (e.key === '/' && !activeTool && !modal && !scannerOpen && navTab === 'home' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, activeTool, scannerOpen, previewFile, navTab, goTab]);

  const handleChainTool = (nextTool, result) => {
    const nextFile = new File([result.blob], result.filename, { type: result.mimeType || 'application/pdf' });
    openTool(nextTool, nextFile);
  };

  // Persist every processed file into IndexedDB Files library automatically!
  const handleRecordHistory = async (tool, res) => {
    addHistoryEntry({
      toolId: tool.id,
      toolName: tool.name,
      filename: res.filename,
      size: res.blob.size,
      mimeType: res.mimeType,
      summary: res.summary || '',
    });
    await saveLibraryFile({
      blob: res.blob,
      filename: res.filename,
      mimeType: res.mimeType,
      toolId: tool.id,
      toolName: tool.name,
      summary: res.summary || '',
    });
    refreshLibrary();
  };

  const handleImportFiles = async (incoming) => {
    const arr = Array.from(incoming || []);
    if (!arr.length) return;
    let firstRec = null;
    for (const file of arr) {
      const rec = await saveLibraryFile({
        blob: file,
        filename: file.name,
        mimeType: file.type,
        toolId: 'import',
        toolName: 'Imported',
      });
      if (!firstRec) firstRec = rec;
    }
    await refreshLibrary();
    showToast(`Added ${arr.length} file${arr.length === 1 ? '' : 's'} to Files!`);
    setNavTab('files');
    setModal(null);
    if (arr.length === 1 && firstRec) {
      setPreviewFile({ blob: firstRec.blob, filename: firstRec.filename, mimeType: firstRec.mimeType });
    }
  };

  const handleOpenPreview = async (record) => {
    setPreviewFile({ blob: record.blob, filename: record.filename, mimeType: record.mimeType });
    await updateLibraryFile(record.id, { lastOpenedAt: Date.now() });
    refreshLibrary();
  };

  const handleToggleFavorite = async (id) => {
    const item = libraryFiles.find((f) => f.id === id);
    if (!item) return;
    await updateLibraryFile(id, { favorite: !item.favorite });
    refreshLibrary();
    showToast(!item.favorite ? 'Added to Favorites' : 'Removed from Favorites');
  };

  const handleRenameFile = async (id, nextName) => {
    await updateLibraryFile(id, { filename: nextName, updatedAt: Date.now() });
    refreshLibrary();
    showToast('File renamed.');
  };

  const handleDeleteFile = async (id) => {
    await deleteLibraryFile(id);
    refreshLibrary();
    showToast('Deleted from Files.');
  };

  const handleBatchDelete = async (ids) => {
    for (const id of ids) await deleteLibraryFile(id);
    refreshLibrary();
    showToast(`Deleted ${ids.length} file(s).`);
  };

  const handleBatchMerge = (records) => {
    const fileObjs = records.map((r) => new File([r.blob], r.filename, { type: r.mimeType || 'application/pdf' }));
    openTool(getToolById('merge'), null, fileObjs, true);
  };

  const handleOpenInTool = (tool, record) => {
    const f = new File([record.blob], record.filename, { type: record.mimeType || 'application/pdf' });
    openTool(tool, f);
  };

  const handleScannerFinish = (capturedFiles) => {
    const scanTool = getToolById('scan-to-pdf');
    openTool(scanTool, null, capturedFiles, true);
  };

  const toggleTheme = () =>
    setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }));

  const filteredTools = useMemo(() => {
    const q = query.trim().toLowerCase();
    return TOOLS.filter((t) => {
      const catOk = activeCategory === 'all' || t.category === activeCategory;
      const qOk =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.desc.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [activeCategory, query]);

  const mergeTool = getToolById('merge');
  const imgTool = getToolById('jpg-to-pdf');
  const signTool = getToolById('sign');
  const compressTool = getToolById('compress');

  return (
    <div className="app-shell">
      {/* ── TOP NAV ── */}
      <header className="nav">
        <button className="nav-logo" onClick={() => goTab('files')} aria-label="PDFForge home">
          <div className="nav-logo-mark">
            <FileStack size={18} strokeWidth={2.4} />
          </div>
          <span>PDFForge</span>
        </button>

        <nav className="nav-links" aria-label="Primary navigation">
          <button
            className="nav-link-btn"
            style={navTab === 'files' && !activeTool ? { color: 'var(--accent)', background: 'var(--accent-soft)' } : undefined}
            onClick={() => goTab('files')}
          >
            <FolderOpen size={15} /> Files ({libraryFiles.length})
          </button>
          <button
            className="nav-link-btn"
            style={navTab === 'home' && !activeTool ? { color: 'var(--accent)', background: 'var(--accent-soft)' } : undefined}
            onClick={() => goTab('home')}
          >
            <LayoutGrid size={15} /> Tools ({TOOLS.length})
          </button>
          <button className="nav-link-btn" onClick={() => setScannerOpen(true)}>
            <Camera size={15} /> Scan
          </button>
          <button className="nav-link-btn" onClick={() => setModal('privacy')}>
            <ShieldCheck size={15} /> Security
          </button>
        </nav>

        <div className="nav-actions">
          <button className="icon-btn" onClick={() => setModal('quick-add')} title="Quick create / scan" aria-label="Quick create">
            <Plus size={19} />
          </button>
          <button className="icon-btn" onClick={toggleTheme} title="Toggle theme" aria-label="Toggle theme">
            {settings.theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <button className="icon-btn" onClick={() => setModal('settings')} title="Settings" aria-label="Settings">
            <Settings size={18} />
          </button>
        </div>
      </header>

      {/* ── MAIN CONTENT ── */}
      {activeTool ? (
        <ToolWorkspace
          key={`${activeTool.id}-${chainedFile?.name || ''}-${chainedFiles?.length || 0}-${autoStudio ? 's' : 'n'}`}
          tool={activeTool}
          initialFile={chainedFile}
          initialFiles={chainedFiles}
          autoOpenStudio={autoStudio}
          settings={settings}
          onBack={() => goTab(navTab)}
          onChainTool={handleChainTool}
          onRecordHistory={handleRecordHistory}
          onToast={showToast}
        />
      ) : navTab === 'files' ? (
        <FilesView
          files={libraryFiles}
          onImportFiles={handleImportFiles}
          onOpenPreview={handleOpenPreview}
          onToggleFavorite={handleToggleFavorite}
          onRenameFile={handleRenameFile}
          onDeleteFile={handleDeleteFile}
          onBatchDelete={handleBatchDelete}
          onBatchMerge={handleBatchMerge}
          onOpenInTool={handleOpenInTool}
          onScan={() => setScannerOpen(true)}
          onToast={showToast}
        />
      ) : (
        <main>
          <section className="hero">
            <div className="hero-top">
              <div>
                <h1 className="hero-title">All PDF tools, <br />simple &amp; offline.</h1>
                <p className="hero-sub">
                  {TOOLS.length} tools to scan, merge, crop, tilt, sign, compress, convert, summarize, and translate — saved right inside your device Files library.
                </p>
                <div className="hero-trust-row">
                  <span className="hero-trust-item"><ShieldCheck size={14} style={{ color: '#10b981' }} /> 100% private</span>
                  <span className="hero-trust-item"><WifiOff size={14} style={{ color: '#38bdf8' }} /> Works offline</span>
                  <span className="hero-trust-item"><Smartphone size={14} style={{ color: '#4f7cff' }} /> Android ready</span>
                  <span className="hero-trust-item"><Sparkles size={14} style={{ color: '#f59e0b' }} /> Free, no limits</span>
                </div>
              </div>
              <div className="hero-quick-actions">
                <button className="btn-primary" onClick={() => setScannerOpen(true)}>
                  <Camera size={16} /> Scan to PDF
                </button>
                <button className="btn-secondary" onClick={() => openTool(mergeTool)}>
                  <FileStack size={16} /> Merge PDFs
                </button>
              </div>
            </div>
          </section>

          <section className="toolbar">
            <div className="search-wrap">
              <Search size={17} className="search-icon" />
              <input
                ref={searchRef}
                className="search-input"
                placeholder="Search 34 tools…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search PDF tools"
              />
              {query && (
                <button className="search-clear" onClick={() => setQuery('')} aria-label="Clear search">
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="filter-tabs" role="tablist" aria-label="Tool categories">
              {CATEGORIES.map((c) => (
                <button
                  key={c.id}
                  role="tab"
                  aria-selected={activeCategory === c.id}
                  className={`filter-tab${activeCategory === c.id ? ' active' : ''}`}
                  onClick={() => setActiveCategory(c.id)}
                >
                  {c.label}
                </button>
              ))}
            </div>
          </section>

          <section className="tools-section">
            <div className="tools-grid">
              {filteredTools.map((tool) => (
                <button
                  key={tool.id}
                  className="tool-card"
                  onClick={() => openTool(tool)}
                >
                  <div className="tool-card-top">
                    <div
                      className="tool-icon-box"
                      style={{ background: `${tool.accent}1f`, color: tool.accent }}
                    >
                      <ToolIcon name={tool.icon} size={21} />
                    </div>
                    {tool.badge && (
                      <span className={`tool-badge ${tool.badge.toLowerCase()}`}>
                        {tool.badge}
                      </span>
                    )}
                  </div>
                  <div className="tool-name">{tool.name}</div>
                  <div className="tool-desc">{tool.desc}</div>
                </button>
              ))}
            </div>

            {filteredTools.length === 0 && (
              <div style={{ textAlign: 'center', padding: '48px 16px', color: 'var(--text-muted)' }}>
                No tools match &ldquo;{query}&rdquo;.
              </div>
            )}
          </section>

          <footer className="footer">
            <div className="footer-inner">
              <span>PDFForge · {TOOLS.length} client-side PDF tools · Zero server storage</span>
              <div className="footer-links">
                <button onClick={() => setModal('privacy')}>Privacy &amp; Security</button>
                <button onClick={() => goTab('files')}>Files Library</button>
                <button onClick={() => setModal('settings')}>Settings</button>
              </div>
            </div>
          </footer>
        </main>
      )}

      {/* ── MOBILE BOTTOM NAVIGATION WITH CENTER + FAB ── */}
      <nav className="bottom-nav" aria-label="Mobile navigation">
        <button className={`bottom-nav-btn${!activeTool && navTab === 'home' ? ' active' : ''}`} onClick={() => goTab('home')}>
          <Home size={20} />
          <span>Home</span>
        </button>
        <button className={`bottom-nav-btn${!activeTool && navTab === 'files' ? ' active' : ''}`} onClick={() => goTab('files')}>
          <FolderOpen size={20} />
          <span>Files</span>
        </button>

        <div className="bottom-fab-slot">
          <button className="bottom-fab-btn" onClick={() => setModal('quick-add')} aria-label="Create or scan PDF">
            <Plus size={28} strokeWidth={2.6} />
          </button>
        </div>

        <button className="bottom-nav-btn" onClick={() => setScannerOpen(true)}>
          <Camera size={20} />
          <span>Scan</span>
        </button>
        <button className={`bottom-nav-btn${modal === 'settings' ? ' active' : ''}`} onClick={() => setModal('settings')}>
          <Settings size={20} />
          <span>Settings</span>
        </button>
      </nav>

      {/* Hidden global import input for Quick Add */}
      <input
        ref={importRef}
        type="file"
        multiple
        accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.ppt,.pptx,.jpg,.jpeg,.png,.webp,.txt,.md,application/pdf,image/*"
        className="upload-input"
        onChange={(e) => {
          if (e.target.files?.length) handleImportFiles(e.target.files);
          e.target.value = '';
        }}
      />

      {/* ── QUICK ADD (+) BOTTOM SHEET ── */}
      {modal === 'quick-add' && (
        <div className="modal-backdrop sheet-backdrop" onClick={() => setModal(null)}>
          <div className="action-sheet" role="dialog" aria-modal="true" aria-label="Quick create" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-handle" />
            <div className="sheet-file-head">
              <strong>Create or Import</strong>
              <span>Everything runs privately offline on your device</span>
            </div>
            <div className="sheet-actions-grid">
              <button className="sheet-action-btn" onClick={() => { setModal(null); setScannerOpen(true); }}>
                <Camera size={22} style={{ color: '#10b981' }} /> Scan PDF
              </button>
              <button className="sheet-action-btn" onClick={() => openTool(imgTool)}>
                <Images size={22} style={{ color: '#f43f5e' }} /> Img → PDF
              </button>
              <button className="sheet-action-btn" onClick={() => importRef.current?.click()}>
                <FilePlus2 size={22} style={{ color: '#3b82f6' }} /> Import File
              </button>
              <button className="sheet-action-btn" onClick={() => openTool(mergeTool)}>
                <Merge size={22} style={{ color: '#4f7cff' }} /> Merge
              </button>
              <button className="sheet-action-btn" onClick={() => openTool(compressTool)}>
                <Minimize2 size={22} style={{ color: '#f59e0b' }} /> Compress
              </button>
              <button className="sheet-action-btn" onClick={() => openTool(signTool)}>
                <PenTool size={22} style={{ color: '#0d9488' }} /> Sign PDF
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── SETTINGS MODAL ── */}
      {modal === 'settings' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="Settings" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Settings</h2>
              <button className="icon-btn" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button>
            </div>

            <div className="field" style={{ marginBottom: 18 }}>
              <label>Appearance</label>
              <div className="segmented">
                <button
                  className={`seg-btn${settings.theme === 'light' ? ' active' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, theme: 'light' }))}
                >
                  Light Paper
                </button>
                <button
                  className={`seg-btn${settings.theme === 'dark' ? ' active' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, theme: 'dark' }))}
                >
                  Dark Studio
                </button>
              </div>
            </div>

            <div className="field" style={{ marginBottom: 14 }}>
              <label>AI &amp; Translation Engine</label>
              <select
                className="select"
                value={settings.aiProvider}
                onChange={(e) => setSettings((s) => ({ ...s, aiProvider: e.target.value }))}
              >
                <option value="offline">Offline NLP + Free Translate</option>
                <option value="gemini">Google Gemini (Your API key)</option>
                <option value="openai">OpenAI (Your API key)</option>
              </select>
            </div>

            {settings.aiProvider !== 'offline' && (
              <div className="field" style={{ marginBottom: 14 }}>
                <label>Your {settings.aiProvider.toUpperCase()} API Key (local only)</label>
                <input
                  className="input"
                  type="password"
                  placeholder="Paste API key…"
                  value={settings.aiApiKey}
                  onChange={(e) => setSettings((s) => ({ ...s, aiApiKey: e.target.value }))}
                />
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6 }}>
              <button className="btn-secondary" style={{ width: '100%' }} onClick={() => setModal('privacy')}>
                <ShieldCheck size={16} style={{ color: '#10b981' }} /> Privacy &amp; Security Details
              </button>
              {libraryFiles.length > 0 && (
                <button
                  className="btn-danger"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={async () => {
                    await clearLibraryFiles();
                    clearHistory();
                    await refreshLibrary();
                    showToast('Cleared saved Files library.');
                  }}
                >
                  <Trash2 size={15} /> Clear Saved Files ({libraryFiles.length})
                </button>
              )}
            </div>

            <div className="info-banner">
              <Clock size={16} style={{ flexShrink: 0, color: 'var(--accent)' }} />
              <span>
                {isAndroidApp()
                  ? 'Android APK: outputs save to Downloads/PDFForge/ and stay in Files.'
                  : 'All files stay privately on this device inside IndexedDB.'}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ── PRIVACY & SECURITY MODAL ── */}
      {modal === 'privacy' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="Privacy & Security" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Privacy &amp; Security</h2>
              <button className="icon-btn" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12, fontSize: '0.88rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
              <div className="file-item">
                <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
                <span><strong style={{ color: 'var(--text-primary)' }}>Zero file uploads:</strong> Merge, split, compress, sign, redact, encrypt, unlock, and Office conversions run 100% locally.</span>
              </div>
              <div className="file-item">
                <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
                <span><strong style={{ color: 'var(--text-primary)' }}>Permanent redaction:</strong> Redact PDF rasterizes every page so hidden text cannot be recovered.</span>
              </div>
              <div className="file-item">
                <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
                <span><strong style={{ color: 'var(--text-primary)' }}>Real 128-bit encryption:</strong> Protect PDF uses RC4 128-bit PDF encryption with permission controls.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── FULL-SCREEN CAMERA SCANNER MODAL ── */}
      {scannerOpen && (
        <ScannerModal
          onClose={() => setScannerOpen(false)}
          onFinishCaptures={handleScannerFinish}
          onToast={showToast}
        />
      )}

      {/* ── FILE PREVIEW MODAL ── */}
      {previewFile && (
        <FilePreviewModal
          blob={previewFile.blob}
          filename={previewFile.filename}
          mimeType={previewFile.mimeType}
          onClose={() => setPreviewFile(null)}
          onToast={showToast}
        />
      )}

      {/* ── TOAST ── */}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={16} style={{ color: '#10b981' }} />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
