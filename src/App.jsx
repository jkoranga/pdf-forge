import { useState, useRef, useCallback } from 'react'
import { TOOLS, CATEGORIES } from './tools.js'
import './index.css'

// ── Icons (inline SVG via lucide paths) ──────────────────────────────────────
const Icon = ({ d, size = 16, ...rest }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none"
    stroke="currentColor" strokeWidth="2" strokeLinecap="round"
    strokeLinejoin="round" {...rest}>
    <path d={d} />
  </svg>
)
const ArrowRight = (p) => <Icon {...p} d="M5 12h14M12 5l7 7-7 7" />
const ArrowLeft  = (p) => <Icon {...p} d="M19 12H5M12 19l-7-7 7-7" />
const Search     = (p) => <Icon {...p} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
const X          = (p) => <Icon {...p} d="M18 6L6 18M6 6l12 12" />
const Upload     = (p) => <Icon {...p} d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M17 8l-5-5-5 5M12 3v12" />
const Download   = (p) => <Icon {...p} d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4M7 10l5 5 5-5M12 15V3" />
const Shield     = (p) => <Icon {...p} d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
const Zap        = (p) => <Icon {...p} d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" />
const Globe      = (p) => <Icon {...p} d="M12 2a10 10 0 100 20A10 10 0 0012 2zm0 0c-1.657 0-3 4.477-3 10s1.343 10 3 10 3-4.477 3-10-1.343-10-3-10zm-10 10h20" />
const Lock       = (p) => <Icon {...p} d="M19 11H5a2 2 0 00-2 2v7a2 2 0 002 2h14a2 2 0 002-2v-7a2 2 0 00-2-2zM7 11V7a5 5 0 0110 0v4" />
const Star       = (p) => <Icon {...p} d="M12 2l3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14 2 9.27l6.91-1.01z" />
const File       = (p) => <Icon {...p} d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z M14 2v6h6" />

// ── Utilities ─────────────────────────────────────────────────────────────────
function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1048576).toFixed(1) + ' MB'
}

function mockProcess(tool, files, onProgress) {
  return new Promise((resolve) => {
    let p = 0
    const iv = setInterval(() => {
      p += Math.random() * 18 + 8
      onProgress(Math.min(p, 95))
      if (p >= 95) { clearInterval(iv); setTimeout(() => { onProgress(100); setTimeout(resolve, 300) }, 400) }
    }, 180)
  })
}

function downloadMock(tool, files) {
  const name = files[0]?.name?.replace(/\.[^.]+$/, '') || 'output'
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['PDF output placeholder'], { type: 'application/pdf' }))
  a.download = `${name}_${tool.id}.pdf`
  a.click()
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ msg, icon }) {
  return msg ? (
    <div className="toast">
      <span>{icon || '✅'}</span> {msg}
    </div>
  ) : null
}

// ── Processing overlay ────────────────────────────────────────────────────────
function ProcessingOverlay({ progress, label }) {
  return (
    <div className="processing-overlay">
      <div className="spinner" />
      <div className="processing-text">{label || 'Processing…'}</div>
      <div className="progress-bar-wrap">
        <div className="progress-bar" style={{ width: `${progress}%` }} />
      </div>
      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{Math.round(progress)}%</div>
    </div>
  )
}

// ── Tool Page ─────────────────────────────────────────────────────────────────
function ToolPage({ tool, onBack }) {
  const [files, setFiles] = useState([])
  const [dragging, setDragging] = useState(false)
  const [processing, setProcessing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [done, setDone] = useState(false)
  const [toast, setToast] = useState(null)
  const inputRef = useRef()

  const addFiles = (incoming) => {
    const arr = Array.from(incoming)
    setFiles(prev => tool.multiple ? [...prev, ...arr] : arr.slice(0, 1))
    setDone(false)
  }

  const onDrop = useCallback((e) => {
    e.preventDefault(); setDragging(false)
    addFiles(e.dataTransfer.files)
  }, [tool])

  const onDragOver = (e) => { e.preventDefault(); setDragging(true) }
  const onDragLeave = () => setDragging(false)

  const process = async () => {
    if (!files.length) return
    setProcessing(true); setProgress(0)
    await mockProcess(tool, files, setProgress)
    setProcessing(false); setDone(true)
    showToast('✅', 'File processed successfully!')
  }

  const download = () => { downloadMock(tool, files); showToast('⬇️', 'Download started!') }

  const showToast = (icon, msg) => {
    setToast({ icon, msg })
    setTimeout(() => setToast(null), 3000)
  }

  return (
    <div className="tool-page">
      {processing && <ProcessingOverlay progress={progress} label={`${tool.name}…`} />}
      {toast && <Toast {...toast} />}

      <button className="back-btn" onClick={onBack}>
        <ArrowLeft size={15} /> Back to all tools
      </button>

      <div className="tool-page-header">
        <div className="tool-icon-wrap" style={{ background: tool.bg }}>
          {tool.icon}
        </div>
        <h1>{tool.name}</h1>
        <p>{tool.desc}</p>
      </div>

      {!done ? (
        <>
          <div
            className={`upload-area${dragging ? ' drag-over' : ''}`}
            onDrop={onDrop}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onClick={() => inputRef.current?.click()}
          >
            <span className="upload-area-icon"><Upload size={40} style={{ color: 'var(--accent)' }} /></span>
            <h3>Drop your file{tool.multiple ? 's' : ''} here</h3>
            <p>or click to browse — {tool.accepts.toUpperCase().replace(/\./g, '').replace(/,/g, ', ')} supported</p>
            <button className="upload-btn" onClick={e => { e.stopPropagation(); inputRef.current?.click() }}>
              Choose File{tool.multiple ? 's' : ''}
            </button>
            <input
              ref={inputRef}
              type="file"
              className="upload-input"
              accept={tool.accepts}
              multiple={tool.multiple}
              onChange={e => addFiles(e.target.files)}
            />
          </div>

          {files.length > 0 && (
            <>
              <div className="file-list">
                {files.map((f, i) => (
                  <div className="file-item" key={i}>
                    <div className="file-item-name">
                      <File size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                      <span>{f.name}</span>
                    </div>
                    <span className="file-item-size">{fmtSize(f.size)}</span>
                    <button className="file-remove" onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
              <div className="process-btn-wrap">
                <button className="process-btn" onClick={process}>
                  {tool.name} →
                </button>
              </div>
            </>
          )}
        </>
      ) : (
        <div style={{ textAlign: 'center', padding: '40px 20px', background: 'var(--bg-card)', borderRadius: 'var(--radius)', border: '1px solid var(--border)' }}>
          <div style={{ fontSize: 56, marginBottom: 16 }}>🎉</div>
          <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", marginBottom: 8 }}>Ready to download!</h2>
          <p style={{ color: 'var(--text-secondary)', marginBottom: 28 }}>Your file has been processed.</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="process-btn" onClick={download}>
              <Download size={16} style={{ display: 'inline', marginRight: 8 }} />
              Download
            </button>
            <button className="btn-ghost" onClick={() => { setFiles([]); setDone(false) }}>
              Process another
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

// ── Nav ───────────────────────────────────────────────────────────────────────
function Nav({ onHome }) {
  return (
    <nav className="nav">
      <a className="nav-logo" href="#" onClick={e => { e.preventDefault(); onHome() }}>
        <div className="nav-logo-icon">📄</div>
        PDFForge
      </a>
      <ul className="nav-links">
        <li><a href="#">Tools</a></li>
        <li><a href="#">Pricing</a></li>
        <li><a href="#">Security</a></li>
        <li><a href="#">Blog</a></li>
      </ul>
      <div className="nav-actions">
        <button className="btn-ghost">Log in</button>
        <button className="btn-primary">Sign up free</button>
      </div>
    </nav>
  )
}

// ── Home Page ─────────────────────────────────────────────────────────────────
function HomePage({ onSelect }) {
  const [activeCategory, setActiveCategory] = useState('all')
  const [query, setQuery] = useState('')

  const filtered = TOOLS.filter(t => {
    const matchCat = activeCategory === 'all' || t.category === activeCategory
    const q = query.toLowerCase()
    const matchQ = !q || t.name.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q)
    return matchCat && matchQ
  })

  return (
    <>
      {/* HERO */}
      <section className="hero">
        <div className="hero-badge">
          <Star size={12} /> Free online PDF tools — no signup needed
        </div>
        <h1>Every PDF tool<br />you'll ever need</h1>
        <p>Merge, split, compress, convert, edit and secure your PDFs — completely in your browser, with zero file size limits.</p>

        <div className="hero-stats">
          <div className="hero-stat"><strong>28+</strong><span>Tools</span></div>
          <div className="hero-stat"><strong>100%</strong><span>Free</span></div>
          <div className="hero-stat"><strong>No login</strong><span>Required</span></div>
          <div className="hero-stat"><strong>256-bit</strong><span>SSL</span></div>
        </div>

        {/* SEARCH */}
        <div className="search-wrap">
          <Search size={16} className="search-icon" style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            className="search-input"
            placeholder="Search tools… merge, compress, convert…"
            value={query}
            onChange={e => setQuery(e.target.value)}
          />
        </div>
      </section>

      {/* FILTERS + GRID */}
      <div className="filter-section">
        <div className="filter-tabs">
          {CATEGORIES.map(c => (
            <button
              key={c.id}
              className={`filter-tab${activeCategory === c.id ? ' active' : ''}`}
              onClick={() => setActiveCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      <div className="tools-grid">
        {filtered.map(tool => (
          <div
            key={tool.id}
            className="tool-card"
            style={{ '--card-accent-color': tool.color }}
            onClick={() => onSelect(tool)}
          >
            <div className="tool-icon-wrap" style={{ background: tool.bg }}>
              {tool.icon}
            </div>
            <div>
              <div className="tool-name">{tool.name}</div>
              <div className="tool-desc">{tool.desc}</div>
            </div>
            <div className="tool-arrow"><ArrowRight size={15} /></div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div style={{ gridColumn: '1/-1', textAlign: 'center', padding: 60, color: 'var(--text-muted)' }}>
            No tools match "{query}"
          </div>
        )}
      </div>

      {/* FEATURES */}
      <section className="features-section">
        <div className="features-inner">
          <div className="section-label">Why PDFForge</div>
          <h2 className="section-title">Built for speed,<br />designed for everyone</h2>
          <div className="features-grid">
            {[
              { icon: '⚡', title: 'Lightning fast', desc: 'All processing happens client-side where possible — no waiting for server uploads.' },
              { icon: '🔒', title: 'Private by default', desc: 'Your files are never stored. Processed entirely in your browser and deleted immediately.' },
              { icon: '📱', title: 'Works everywhere', desc: 'Fully responsive — use it on desktop, tablet, or phone with the same great experience.' },
              { icon: '🆓', title: 'Actually free', desc: 'No hidden paywalls, no file size caps, no account required. Every tool is free to use.' },
              { icon: '🌍', title: '30+ languages', desc: 'PDFForge is available in over 30 languages so you can work in yours.' },
              { icon: '🤖', title: 'AI-powered tools', desc: 'Summarize, translate, and extract insights from PDFs using built-in AI.' },
            ].map(f => (
              <div className="feature-card" key={f.title}>
                <span className="feature-icon">{f.icon}</span>
                <h3>{f.title}</h3>
                <p>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECURITY */}
      <section style={{ padding: '80px 2rem', maxWidth: 1100, margin: '0 auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 60, alignItems: 'center' }}>
          <div>
            <div className="section-label">Security</div>
            <h2 className="section-title" style={{ marginBottom: 20 }}>Your files stay yours</h2>
            <p style={{ color: 'var(--text-secondary)', lineHeight: 1.7, marginBottom: 28 }}>
              We use 256-bit TLS encryption on all data in transit. Files are automatically purged from our servers within 2 hours. No human ever reads your documents.
            </p>
            <div className="security-badges">
              {[
                { icon: '🔐', text: '256-bit SSL' },
                { icon: '🗑️', text: 'Auto-deleted' },
                { icon: '🕵️', text: 'No tracking' },
                { icon: '🇪🇺', text: 'GDPR compliant' },
              ].map(b => (
                <div className="security-badge" key={b.text}>
                  <span>{b.icon}</span> {b.text}
                </div>
              ))}
            </div>
          </div>
          <div style={{
            background: 'var(--bg-card)',
            border: '1px solid var(--border)',
            borderRadius: 'var(--radius)',
            padding: 48,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 16,
            aspectRatio: '1',
          }}>
            <Shield size={72} style={{ color: 'var(--accent)', opacity: 0.7 }} />
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: '1.1rem', fontWeight: 600 }}>Enterprise-grade security</div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: 6 }}>ISO 27001 certified infrastructure</div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA BANNER */}
      <section style={{
        margin: '0 2rem 80px',
        maxWidth: 1100,
        marginLeft: 'auto',
        marginRight: 'auto',
        background: 'linear-gradient(135deg, rgba(124,106,247,0.15), rgba(92,79,214,0.08))',
        border: '1px solid rgba(124,106,247,0.25)',
        borderRadius: 20,
        padding: '60px 40px',
        textAlign: 'center',
      }}>
        <div style={{ fontSize: '0.75rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'var(--accent)', marginBottom: 12, fontWeight: 600 }}>Get started today</div>
        <h2 style={{ fontFamily: "'Space Grotesk', sans-serif", fontSize: 'clamp(1.6rem, 3vw, 2.2rem)', fontWeight: 700, marginBottom: 12, letterSpacing: '-0.02em' }}>
          No account? No problem.
        </h2>
        <p style={{ color: 'var(--text-secondary)', maxWidth: 440, margin: '0 auto 28px', lineHeight: 1.65 }}>
          Pick any tool above and start working with your PDFs right now. Create an account to save your work and access advanced features.
        </p>
        <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button className="btn-primary" style={{ padding: '12px 32px', fontSize: '0.95rem' }}>
            Create free account
          </button>
          <button className="btn-ghost" style={{ padding: '12px 32px', fontSize: '0.95rem' }}>
            See pricing
          </button>
        </div>
      </section>

      {/* FOOTER */}
      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-grid">
            <div className="footer-brand">
              <div className="nav-logo" style={{ display: 'inline-flex', textDecoration: 'none', marginBottom: 12 }}>
                <div className="nav-logo-icon">📄</div>
                <span style={{ fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700, fontSize: '1.2rem', color: 'var(--text-primary)' }}>PDFForge</span>
              </div>
              <p>The complete online PDF toolkit. Free, fast, and secure — 28 tools in one place.</p>
              <div style={{ display: 'flex', gap: 10 }}>
                {['𝕏', 'in', 'f'].map(s => (
                  <div key={s} style={{
                    width: 34, height: 34, background: 'var(--bg-card-hover)',
                    border: '1px solid var(--border)', borderRadius: 8,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '0.85rem', color: 'var(--text-muted)', cursor: 'pointer'
                  }}>{s}</div>
                ))}
              </div>
            </div>
            <div className="footer-col">
              <h4>Tools</h4>
              <ul>
                {['Merge PDF', 'Split PDF', 'Compress PDF', 'PDF to Word', 'JPG to PDF', 'Sign PDF'].map(t => (
                  <li key={t}><a href="#">{t}</a></li>
                ))}
              </ul>
            </div>
            <div className="footer-col">
              <h4>Company</h4>
              <ul>
                {['About us', 'Blog', 'Pricing', 'Security', 'Contact', 'Careers'].map(t => (
                  <li key={t}><a href="#">{t}</a></li>
                ))}
              </ul>
            </div>
            <div className="footer-col">
              <h4>Legal</h4>
              <ul>
                {['Terms of Service', 'Privacy Policy', 'Cookie Policy', 'GDPR', 'Accessibility'].map(t => (
                  <li key={t}><a href="#">{t}</a></li>
                ))}
              </ul>
            </div>
          </div>
          <div className="footer-bottom">
            <p>© 2026 PDFForge. All rights reserved.</p>
            <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>Made with ❤️ for PDF lovers</p>
          </div>
        </div>
      </footer>
    </>
  )
}

// ── Root ───────────────────────────────────────────────────────────────────────
export default function App() {
  const [activeTool, setActiveTool] = useState(null)

  return (
    <>
      <Nav onHome={() => setActiveTool(null)} />
      {activeTool
        ? <ToolPage tool={activeTool} onBack={() => setActiveTool(null)} />
        : <HomePage onSelect={setActiveTool} />
      }
    </>
  )
}
