import { CheckCircle2, Copy, Download, ExternalLink, Eye, RotateCcw, Share2, ArrowRight } from 'lucide-react';
import { QUICK_CHAIN_TOOLS, getToolById } from '../tools.js';
import { fmtSize, isAndroidApp } from '../utils/platform.js';
import { ToolIcon } from './ToolIcon.jsx';

export function ResultCard({
  result,
  onDownload,
  onShare,
  onPreview,
  onOpenExternal,
  onCopyText,
  onReset,
  onChainTool,
}) {
  const canChain = result?.mimeType === 'application/pdf';
  const chainIds = canChain ? QUICK_CHAIN_TOOLS['application/pdf'] : [];
  const savedPct =
    result.originalSize && result.outputSize && result.outputSize < result.originalSize
      ? Math.round(((result.originalSize - result.outputSize) / result.originalSize) * 100)
      : 0;

  return (
    <div className="result-card">
      <div className="result-icon">
        <CheckCircle2 size={32} />
      </div>
      <h2>Done — ready to save!</h2>
      <p className="result-summary">
        {result.summary || 'Your file has been processed locally on your device.'}
      </p>

      <div>
        <button
          type="button"
          className="filename-open-btn"
          onClick={onPreview || onOpenExternal}
          title="Tap to preview or open file"
        >
          <Eye size={16} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span className="fn-text">{result.filename}</span>
          <span className="fn-size">{fmtSize(result.blob.size)}</span>
        </button>
        <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: -10, marginBottom: 14 }}>
          Tap file name to preview &amp; open
        </div>
      </div>

      {savedPct > 0 && (
        <div>
          <span className="savings-pill">
            Saved {savedPct}% ({fmtSize(result.originalSize)} → {fmtSize(result.outputSize)})
          </span>
        </div>
      )}

      <div className="action-bar" style={{ marginTop: 8 }}>
        <button className="btn-primary btn-lg" onClick={onDownload}>
          <Download size={18} />
          {isAndroidApp() ? 'Save to Downloads' : 'Download'}
        </button>
        <button className="btn-secondary btn-lg" onClick={onPreview}>
          <Eye size={18} />
          Preview
        </button>
        <button className="btn-secondary btn-lg" onClick={onOpenExternal}>
          <ExternalLink size={18} />
          Open
        </button>
        <button className="btn-secondary btn-lg" onClick={onShare}>
          <Share2 size={18} />
          Share
        </button>
        {result.textPreview && (
          <button className="btn-secondary btn-lg" onClick={onCopyText}>
            <Copy size={18} />
            Copy text
          </button>
        )}
        <button className="btn-ghost" onClick={onReset}>
          <RotateCcw size={15} />
          Start over
        </button>
      </div>

      {/* AI Summarize rich breakdown */}
      {result.aiSummary && (
        <div style={{ marginTop: 22, textAlign: 'left', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 12, padding: 16 }}>
          {result.aiSummary.warning && (
            <div className="info-banner" style={{ marginTop: 0, marginBottom: 12 }}>{result.aiSummary.warning}</div>
          )}
          <div className="stat-row" style={{ marginTop: 0 }}>
            <div className="stat-tile"><strong>{result.aiSummary.pageCount}</strong><span>Pages</span></div>
            <div className="stat-tile"><strong>{result.aiSummary.stats?.words}</strong><span>Words</span></div>
            <div className="stat-tile"><strong>{result.aiSummary.stats?.readingMins}m</strong><span>Read time</span></div>
            <div className="stat-tile"><strong>{result.aiSummary.mode.toUpperCase()}</strong><span>Engine</span></div>
          </div>
          <h3 style={{ fontSize: '0.92rem', marginBottom: 6 }}>Executive Overview</h3>
          <p style={{ fontSize: '0.86rem', color: 'var(--text-secondary)', whiteSpace: 'pre-wrap', lineHeight: 1.6 }}>
            {result.aiSummary.overview}
          </p>
          {result.aiSummary.mode === 'offline' && result.aiSummary.bullets?.length > 0 && (
            <>
              <h3 style={{ fontSize: '0.92rem', margin: '14px 0 6px' }}>Key Takeaways</h3>
              <ul style={{ paddingLeft: 18, fontSize: '0.85rem', color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {result.aiSummary.bullets.map((b, i) => <li key={i}>{b}</li>)}
              </ul>
            </>
          )}
          {result.aiSummary.keywords?.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h3 style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textTransform: 'uppercase' }}>Top Keywords</h3>
              <div className="keyword-chips">
                {result.aiSummary.keywords.map((kw) => <span key={kw} className="kw-chip">{kw}</span>)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Diff viewer for Compare PDFs */}
      {result.diffResult && (
        <div style={{ marginTop: 22, textAlign: 'left' }}>
          <div className="stat-row">
            <div className="stat-tile"><strong>{result.diffResult.similarity}%</strong><span>Similarity</span></div>
            <div className="stat-tile"><strong style={{ color: '#34d399' }}>+{result.diffResult.addedCount}</strong><span>Added</span></div>
            <div className="stat-tile"><strong style={{ color: '#fb7185' }}>-{result.diffResult.removedCount}</strong><span>Removed</span></div>
            <div className="stat-tile"><strong>{result.diffResult.pagesA} vs {result.diffResult.pagesB}</strong><span>Pages</span></div>
          </div>
          <div className="diff-list">
            {result.diffResult.added.map((line, i) => <div key={`a-${i}`} className="diff-add">+ {line}</div>)}
            {result.diffResult.removed.map((line, i) => <div key={`r-${i}`} className="diff-rem">- {line}</div>)}
            {result.diffResult.addedCount === 0 && result.diffResult.removedCount === 0 && (
              <div className="info-banner">Both PDFs contain identical extracted text!</div>
            )}
          </div>
        </div>
      )}

      {/* Image previews for PDF to Images */}
      {result.previews?.length > 0 && (
        <div className="preview-strip">
          {result.previews.map((p) => (
            <div key={p.pageNumber} style={{ textAlign: 'center' }}>
              <img src={p.url} alt={`Page ${p.pageNumber}`} />
              <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)', marginTop: 3 }}>Page {p.pageNumber}</div>
            </div>
          ))}
        </div>
      )}

      {/* Text preview for OCR / PDF-to-Text / Translate */}
      {result.textPreview && !result.aiSummary && !result.diffResult && (
        <div className="text-preview-box">{result.textPreview.slice(0, 8000)}</div>
      )}

      {/* Quick Chain workflow */}
      {canChain && chainIds.length > 0 && (
        <div className="chain-strip">
          <div className="chain-label">Continue with this PDF</div>
          <div className="chain-chips">
            {chainIds.map((id) => {
              const t = getToolById(id);
              if (!t) return null;
              return (
                <button
                  key={id}
                  className="btn-ghost"
                  onClick={() => onChainTool(t, result)}
                >
                  <ToolIcon name={t.icon} size={14} style={{ color: t.accent }} />
                  {t.shortName}
                  <ArrowRight size={12} />
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
