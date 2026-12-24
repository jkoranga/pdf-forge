import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileStack,
  Home,
  LayoutGrid,
  Moon,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Sun,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import { CATEGORIES, TOOLS, getToolById } from './tools.js';
import { ToolIcon } from './components/ToolIcon.jsx';
import { ToolWorkspace } from './components/ToolWorkspace.jsx';
import { FilePreviewModal } from './components/FilePreviewModal.jsx';
import {
  addHistoryEntry,
  cacheSessionBlob,
  clearHistory,
  fmtSize,
  getSessionBlob,
  isAndroidApp,
  loadHistory,
  loadSettings,
  saveOutputFile,
  saveSettings,
  timeAgo,
} from './utils/platform.js';
import './index.css';

export default function App() {
  const [activeTool, setActiveTool] = useState(null);
  const [chainedFile, setChainedFile] = useState(null);
  const [activeCategory, setActiveCategory] = useState('all');
  const [query, setQuery] = useState('');
  const [modal, setModal] = useState(null); // 'history' | 'settings' | 'privacy' | null
  const [history, setHistory] = useState(() => loadHistory());
  const [settings, setSettings] = useState(() => loadSettings());
  const [toast, setToast] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);

  const searchRef = useRef(null);
  const toastTimer = useRef(null);

  // Sync theme to document root + mobile browser chrome + Android status bar
  useEffect(() => {
    const theme = settings.theme || 'dark';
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
      if (toolId) {
        const found = getToolById(toolId);
        setActiveTool(found);
      } else {
        setActiveTool(null);
        setChainedFile(null);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const goHome = useCallback(() => {
    setActiveTool(null);
    setChainedFile(null);
    setModal(null);
    try {
      if (window.location.hash) window.history.pushState({ toolId: null }, '', window.location.pathname);
    } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        if (modal) setModal(null);
        else if (activeTool) goHome();
      } else if (e.key === '/' && !activeTool && !modal && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, activeTool, goHome]);

  const showToast = (msg) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2800);
  };

  const openTool = (tool, file = null) => {
    setChainedFile(file);
    setActiveTool(tool);
    setModal(null);
    try { window.history.pushState({ toolId: tool.id }, '', `#${tool.id}`); } catch { /* ignore */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleChainTool = (nextTool, result) => {
    const nextFile = new File([result.blob], result.filename, { type: result.mimeType || 'application/pdf' });
    openTool(nextTool, nextFile);
  };

  const handleRecordHistory = (tool, res) => {
    const entry = {
      toolId: tool.id,
      toolName: tool.name,
      filename: res.filename,
      size: res.blob.size,
      mimeType: res.mimeType,
      summary: res.summary || '',
    };
    const updated = addHistoryEntry(entry);
    setHistory(updated);
    if (updated[0]?.id) {
      cacheSessionBlob(updated[0].id, res.blob, res.filename, res.mimeType);
    }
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

  const scanTool = getToolById('scan-to-pdf');
  const mergeTool = getToolById('merge');

  return (
    <div className="app-shell">
      {/* ── TOP NAV ── */}
      <header className="nav">
        <button className="nav-logo" onClick={goHome} aria-label="PDFForge home">
          <div className="nav-logo-mark">
            <FileStack size={18} strokeWidth={2.4} />
          </div>
          <span>PDFForge</span>
        </button>

        <nav className="nav-links" aria-label="Primary navigation">
          <button className="nav-link-btn" onClick={goHome}>
            <LayoutGrid size={15} /> All Tools ({TOOLS.length})
          </button>
          <button className="nav-link-btn" onClick={() => openTool(scanTool)}>
            <Camera size={15} /> Scan
          </button>
          <button className="nav-link-btn" onClick={() => setModal('privacy')}>
            <ShieldCheck size={15} /> Security
          </button>
        </nav>

        <div className="nav-actions">
          <button className="icon-btn" onClick={() => setModal('history')} title="Recent files" aria-label="Recent files">
            <Clock size={18} />
            {history.length > 0 && <span className="badge-dot">{history.length > 9 ? '9+' : history.length}</span>}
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
          key={`${activeTool.id}-${chainedFile?.name || 'empty'}-${chainedFile?.size || 0}`}
          tool={activeTool}
          initialFile={chainedFile}
          settings={settings}
          onBack={goHome}
          onChainTool={handleChainTool}
          onRecordHistory={handleRecordHistory}
          onToast={showToast}
        />
      ) : (
        <main>
          <section className="hero">
            <div className="hero-top">
              <div>
                <h1 className="hero-title">Every PDF tool,<br />private on your device.</h1>
                <p className="hero-sub">
                  {TOOLS.length} fully working tools to merge, split, compress, scan, OCR, sign, annotate, redact, encrypt, convert, summarize, and translate PDFs — zero uploads required.
                </p>
                <div className="hero-trust-row">
                  <span className="hero-trust-item"><ShieldCheck size={14} style={{ color: '#10b981' }} /> 100% client-side</span>
                  <span className="hero-trust-item"><WifiOff size={14} style={{ color: '#38bdf8' }} /> Works offline</span>
                  <span className="hero-trust-item"><Smartphone size={14} style={{ color: '#4f7cff' }} /> Mobile &amp; Android ready</span>
                  <span className="hero-trust-item"><Sparkles size={14} style={{ color: '#f59e0b' }} /> No account or limits</span>
                </div>
              </div>
              <div className="hero-quick-actions">
                <button className="btn-primary" onClick={() => openTool(scanTool)}>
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
                placeholder="Search 34 tools… merge, compress, OCR, sign, redact"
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
                No tools match &ldquo;{query}&rdquo;. Try searching &ldquo;merge&rdquo;, &ldquo;sign&rdquo;, or &ldquo;OCR&rdquo;.
              </div>
            )}
          </section>

          <footer className="footer">
            <div className="footer-inner">
              <span>PDFForge · {TOOLS.length} client-side PDF tools · Zero server storage</span>
              <div className="footer-links">
                <button onClick={() => setModal('privacy')}>Privacy &amp; Security</button>
                <button onClick={() => setModal('history')}>Recent Files</button>
                <button onClick={() => setModal('settings')}>Settings</button>
              </div>
            </div>
          </footer>
        </main>
      )}

      {/* ── MOBILE BOTTOM NAVIGATION ── */}
      <nav className="bottom-nav" aria-label="Mobile navigation">
        <button className={`bottom-nav-btn${!activeTool && !modal ? ' active' : ''}`} onClick={goHome}>
          <Home size={20} />
          <span>Home</span>
        </button>
        <button
          className={`bottom-nav-btn${!activeTool && !modal && activeCategory !== 'all' ? ' active' : ''}`}
          onClick={() => { goHome(); setTimeout(() => searchRef.current?.focus(), 120); }}
        >
          <Search size={20} />
          <span>Search</span>
        </button>
        <button className={`bottom-nav-btn${activeTool?.id === 'scan-to-pdf' ? ' active' : ''}`} onClick={() => openTool(scanTool)}>
          <Camera size={20} />
          <span>Scan</span>
        </button>
        <button className={`bottom-nav-btn${modal === 'history' ? ' active' : ''}`} onClick={() => setModal('history')}>
          <Clock size={20} />
          <span>Recent</span>
        </button>
        <button className={`bottom-nav-btn${modal === 'settings' ? ' active' : ''}`} onClick={() => setModal('settings')}>
          <Settings size={20} />
          <span>Settings</span>
        </button>
      </nav>

      {/* ── RECENT HISTORY MODAL ── */}
      {modal === 'history' && (
        <div className="modal-backdrop" onClick={() => setModal(null)}>
          <div className="modal-card" role="dialog" aria-modal="true" aria-label="Recent Files" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <h2>Recent Files</h2>
              <div style={{ display: 'flex', gap: 8 }}>
                {history.length > 0 && (
                  <button
                    className="btn-danger"
                    onClick={() => { clearHistory(); setHistory([]); showToast('History cleared.'); }}
                  >
                    <Trash2 size={14} /> Clear
                  </button>
                )}
                <button className="icon-btn" onClick={() => setModal(null)} aria-label="Close"><X size={18} /></button>
              </div>
            </div>
            {history.length === 0 ? (
              <p style={{ color: 'var(--text-secondary)', fontSize: '0.88rem', padding: '16px 0' }}>
                No processed files yet. Every document stays strictly on your device — this list stores local metadata only.
              </p>
            ) : (
              <div className="file-list" style={{ marginTop: 0 }}>
                {history.map((h) => {
                  const cached = getSessionBlob(h.id);
                  return (
                    <div className="file-item" key={h.id}>
                      <div
                        className={`file-item-meta${cached ? ' tappable' : ''}`}
                        onClick={() => {
                          if (cached) {
                            setPreviewFile({ blob: cached.blob, filename: cached.filename, mimeType: cached.mimeType });
                          } else {
                            showToast('File cached only during this session.');
                          }
                        }}
                        title={cached ? 'Tap to open & preview' : 'Metadata only'}
                      >
                        <div className="file-item-name" style={cached ? { textDecoration: 'underline', textUnderlineOffset: 2, textDecorationColor: 'var(--accent)' } : undefined}>
                          {h.filename}
                        </div>
                        <div className="file-item-sub">
                          {h.toolName} · {fmtSize(h.size)} · {timeAgo(h.ts)}{cached ? ' · Tap to open' : ''}
                        </div>
                      </div>
                      {cached && (
                        <>
                          <button
                            className="mini-btn"
                            title="Preview / Open"
                            aria-label={`Preview ${h.filename}`}
                            onClick={() => setPreviewFile({ blob: cached.blob, filename: cached.filename, mimeType: cached.mimeType })}
                          >
                            <Eye size={14} />
                          </button>
                          <button
                            className="mini-btn"
                            title="Download again"
                            aria-label={`Download ${h.filename}`}
                            onClick={async () => {
                              await saveOutputFile(cached.blob, cached.filename, cached.mimeType);
                              showToast(`Saved ${cached.filename}`);
                            }}
                          >
                            <Download size={14} />
                          </button>
                        </>
                      )}
                      <button
                        className="mini-btn"
                        title="Open tool"
                        aria-label={`Open ${h.toolName}`}
                        onClick={() => {
                          const t = getToolById(h.toolId);
                          if (t) openTool(t);
                        }}
                      >
                        <LayoutGrid size={14} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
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
                  className={`seg-btn${settings.theme === 'dark' ? ' active' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, theme: 'dark' }))}
                >
                  Dark Studio
                </button>
                <button
                  className={`seg-btn${settings.theme === 'light' ? ' active' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, theme: 'light' }))}
                >
                  Light Paper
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

            <button
              className="btn-secondary"
              style={{ width: '100%', marginTop: 4 }}
              onClick={() => setModal('privacy')}
            >
              <ShieldCheck size={16} style={{ color: '#10b981' }} /> Privacy &amp; Security Details
            </button>

            <div className="info-banner">
              <ShieldCheck size={16} style={{ flexShrink: 0, color: '#10b981' }} />
              <span>
                {isAndroidApp()
                  ? 'Running inside PDFForge Android App with native Downloads & Share Sheet integration.'
                  : 'All PDF processing runs directly inside your browser using pdf-lib & PDF.js.'}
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
                <span><strong style={{ color: 'var(--text-primary)' }}>Zero file uploads:</strong> Merge, split, compress, sign, redact, encrypt, unlock, and Office conversions run 100% locally in memory.</span>
              </div>
              <div className="file-item">
                <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
                <span><strong style={{ color: 'var(--text-primary)' }}>Permanent redaction:</strong> Redact PDF rasterizes every page into flat pixels so hidden text cannot be copied or recovered.</span>
              </div>
              <div className="file-item">
                <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
                <span><strong style={{ color: 'var(--text-primary)' }}>Real 128-bit encryption:</strong> Protect PDF applies standard RC4 128-bit PDF encryption with configurable print, copy, and edit permissions.</span>
              </div>
              <div className="file-item">
                <CheckCircle2 size={18} style={{ color: '#10b981', flexShrink: 0 }} />
                <span><strong style={{ color: 'var(--text-primary)' }}>Optional network tools:</strong> Only OCR language model download (first scan), Translate PDF, or user-configured Gemini/OpenAI keys access the internet.</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── FILE PREVIEW MODAL (FROM RECENT FILES) ── */}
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
