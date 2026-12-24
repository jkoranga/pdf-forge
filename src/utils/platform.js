// Utilities for formatting, parsing, downloads, native Android bridge & local history

export const isAndroidApp = () =>
  typeof window !== 'undefined' && Boolean(window.AndroidBridge);

export function fmtSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(2)} MB`;
}

export function baseName(filename) {
  return (filename || 'document').replace(/\.[^.]+$/, '').replace(/[^\w\-() ]+/g, '_') || 'document';
}

export function safeFileName(name, fallback = 'output.pdf') {
  const cleaned = (name || fallback).replace(/[\\/:*?"<>|]+/g, '_').trim();
  return cleaned || fallback;
}

export function uint8ToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    binary += String.fromCharCode(...u8.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export async function blobToBase64(blob) {
  const buf = await blob.arrayBuffer();
  return uint8ToBase64(new Uint8Array(buf));
}

export async function saveOutputFile(blob, filename, mimeType) {
  const finalMime = mimeType || blob.type || 'application/octet-stream';
  const finalName = safeFileName(filename);

  // Android WebView native bridge saves straight to Downloads folder
  if (isAndroidApp() && typeof window.AndroidBridge.saveFile === 'function') {
    try {
      const b64 = await blobToBase64(blob);
      const ok = window.AndroidBridge.saveFile(b64, finalName, finalMime);
      if (ok) return { method: 'android', ok: true };
    } catch (err) {
      console.warn('Android saveFile fallback:', err);
    }
  }

  // Standard browser download
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = finalName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
  return { method: 'browser', ok: true };
}

export async function shareOutputFile(blob, filename, mimeType) {
  const finalMime = mimeType || blob.type || 'application/octet-stream';
  const finalName = safeFileName(filename);

  // Android native share sheet
  if (isAndroidApp() && typeof window.AndroidBridge.shareFile === 'function') {
    try {
      const b64 = await blobToBase64(blob);
      const ok = window.AndroidBridge.shareFile(b64, finalName, finalMime);
      if (ok) return { shared: true };
    } catch (err) {
      console.warn('Android shareFile fallback:', err);
    }
  }

  // Web Share API Level 2 (mobile Chrome / Safari)
  try {
    const file = new File([blob], finalName, { type: finalMime });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: finalName });
      return { shared: true };
    }
  } catch (err) {
    if (err?.name === 'AbortError') return { shared: false, cancelled: true };
  }

  // Fallback to save
  await saveOutputFile(blob, finalName, finalMime);
  return { shared: false, fallbackDownload: true };
}

export async function openOutputFileExternally(blob, filename, mimeType) {
  const finalMime = mimeType || blob.type || 'application/octet-stream';
  const finalName = safeFileName(filename);

  if (isAndroidApp() && typeof window.AndroidBridge.openFile === 'function') {
    try {
      const b64 = await blobToBase64(blob);
      const ok = window.AndroidBridge.openFile(b64, finalName, finalMime);
      if (ok) return { opened: true, method: 'android' };
    } catch (err) {
      console.warn('Android openFile failed:', err);
    }
  }

  // Browser fallback: open blob URL in a new tab (works for PDF, images, text)
  try {
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (win) return { opened: true, method: 'browser' };
  } catch {
    // ignore
  }
  return { opened: false };
}

export function canShareFiles() {
  if (isAndroidApp() && typeof window.AndroidBridge.shareFile === 'function') return true;
  return typeof navigator !== 'undefined' && typeof navigator.canShare === 'function';
}

export function haptic(ms = 12) {
  try {
    if (isAndroidApp() && typeof window.AndroidBridge.vibrate === 'function') {
      window.AndroidBridge.vibrate(ms);
    } else if (navigator?.vibrate) {
      navigator.vibrate(ms);
    }
  } catch {
    // ignore
  }
}

/**
 * Parse a 1-based page range string like "1-3, 5, 8-10" into sorted unique 0-based indices.
 */
export function parsePageRange(input, totalPages) {
  const raw = (input || '').trim();
  if (!raw) return Array.from({ length: totalPages }, (_, i) => i);
  const out = new Set();
  for (const part of raw.split(',')) {
    const token = part.trim();
    if (!token) continue;
    const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, parseInt(rangeMatch[1], 10));
      const b = Math.min(totalPages, parseInt(rangeMatch[2], 10));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let i = start; i <= end; i++) out.add(i - 1);
    } else if (/^\d+$/.test(token)) {
      const n = parseInt(token, 10);
      if (n >= 1 && n <= totalPages) out.add(n - 1);
    }
  }
  return Array.from(out).sort((a, b) => a - b);
}

/**
 * Format 0-based page indices into compact human string like "1-3, 5"
 */
export function formatPageIndices(indices) {
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  if (!sorted.length) return '';
  const ranges = [];
  let start = sorted[0];
  let end = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === end + 1) {
      end = sorted[i];
    } else {
      ranges.push(start === end ? `${start + 1}` : `${start + 1}-${end + 1}`);
      start = sorted[i];
      end = sorted[i];
    }
  }
  ranges.push(start === end ? `${start + 1}` : `${start + 1}-${end + 1}`);
  return ranges.join(', ');
}

export function toRoman(num) {
  const pairs = [
    [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'],
    [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'],
    [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
  ];
  let n = Math.max(1, num);
  let res = '';
  for (const [val, sym] of pairs) {
    while (n >= val) { res += sym; n -= val; }
  }
  return res;
}

export function hexToRgbNorm(hex) {
  const clean = (hex || '#000000').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16) || 0;
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

// Local recent history (metadata only — never stores external uploads)
const HISTORY_KEY = 'pdfforge_history_v1';
const SETTINGS_KEY = 'pdfforge_settings_v1';

export function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function addHistoryEntry(entry) {
  try {
    const list = loadHistory();
    const updated = [{ ...entry, id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, ts: Date.now() }, ...list].slice(0, 25);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
    return updated;
  } catch {
    return [];
  }
}

export function clearHistory() {
  try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
}

export function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? JSON.parse(raw) : { theme: 'light', aiProvider: 'offline', aiApiKey: '' };
  } catch {
    return { theme: 'light', aiProvider: 'offline', aiApiKey: '' };
  }
}

export function saveSettings(next) {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* ignore */ }
}

export function timeAgo(ts) {
  const diff = Math.max(0, Date.now() - ts);
  const s = Math.floor(diff / 1000);
  if (s < 60) return 'just now';
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

// In-memory recent Blob cache so users can re-download or chain files from History during the session
const sessionBlobs = new Map();
export function cacheSessionBlob(id, blob, filename, mimeType) {
  sessionBlobs.set(id, { blob, filename, mimeType });
  if (sessionBlobs.size > 12) {
    const oldest = sessionBlobs.keys().next().value;
    sessionBlobs.delete(oldest);
  }
}
export function getSessionBlob(id) {
  return sessionBlobs.get(id) || null;
}
