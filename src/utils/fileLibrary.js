// Zero-dependency persistent IndexedDB file library for PDFForge
// Stores imported, scanned, converted & processed files on-device (offline!)

const DB_NAME = 'pdfforge_library_v1';
const STORE_NAME = 'files';
const DB_VERSION = 1;

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB unavailable'));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
        store.createIndex('favorite', 'favorite', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function detectFileKind(filename = '', mimeType = '') {
  const name = filename.toLowerCase();
  const mime = (mimeType || '').toLowerCase();
  if (name.endsWith('.pdf') || mime.includes('pdf')) return 'pdf';
  if (/\.(docx?|odt|rtf)$/i.test(name) || mime.includes('wordprocessingml') || mime.includes('msword')) return 'word';
  if (/\.(xlsx?|csv|ods)$/i.test(name) || mime.includes('spreadsheetml') || mime.includes('excel') || mime.includes('csv')) return 'excel';
  if (/\.(pptx?|odp)$/i.test(name) || mime.includes('presentationml') || mime.includes('powerpoint')) return 'ppt';
  if (/\.(png|jpe?g|webp|gif|bmp)$/i.test(name) || mime.startsWith('image/')) return 'image';
  if (/\.(txt|md|json|html?)$/i.test(name) || mime.startsWith('text/')) return 'text';
  if (/\.zip$/i.test(name) || mime.includes('zip')) return 'zip';
  return 'file';
}

export const FILE_BADGE_META = {
  pdf: { label: 'PDF', color: '#e11d48', bg: '#ffe4e6' },
  word: { label: 'Word', color: '#2563eb', bg: '#dbeafe' },
  excel: { label: 'Excel', color: '#16a34a', bg: '#dcfce7' },
  ppt: { label: 'PPT', color: '#ea580c', bg: '#ffedd5' },
  image: { label: 'IMG', color: '#0d9488', bg: '#ccfbf1' },
  text: { label: 'TXT', color: '#475569', bg: '#e2e8f0' },
  zip: { label: 'ZIP', color: '#7c3aed', bg: '#ede9fe' },
  file: { label: 'FILE', color: '#64748b', bg: '#f1f5f9' },
};

export async function generateThumbnailForBlob(blob, filename, mimeType) {
  const kind = detectFileKind(filename, mimeType);
  let thumbUrl = null;
  let pageCount = null;

  try {
    if (kind === 'pdf') {
      const { openPdfDocument } = await import('../engines/pdfjs.js');
      const doc = await openPdfDocument(new Uint8Array(await blob.arrayBuffer()));
      pageCount = doc.numPages;
      const page = await doc.getPage(1);
      const vp = page.getViewport({ scale: 1 });
      const scale = 140 / Math.max(1, vp.width);
      const tvp = page.getViewport({ scale });
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(tvp.width));
      cv.height = Math.max(1, Math.round(tvp.height));
      const ctx = cv.getContext('2d', { alpha: false });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await page.render({ canvasContext: ctx, viewport: tvp }).promise;
      thumbUrl = cv.toDataURL('image/jpeg', 0.65);
      await doc.destroy();
    } else if (kind === 'image') {
      const url = URL.createObjectURL(blob);
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload = () => resolve(im);
        im.onerror = reject;
        im.src = url;
      });
      const scale = Math.min(1, 140 / Math.max(img.naturalWidth, img.naturalHeight, 1));
      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(img.naturalWidth * scale));
      cv.height = Math.max(1, Math.round(img.naturalHeight * scale));
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      URL.revokeObjectURL(url);
      thumbUrl = cv.toDataURL('image/jpeg', 0.7);
      pageCount = 1;
    }
  } catch {
    // Graceful fallback to badge thumbnail
  }

  return { kind, thumbUrl, pageCount };
}

export async function saveLibraryFile({ blob, filename, mimeType, toolId = 'import', toolName = 'Imported', summary = '' }) {
  const { kind, thumbUrl, pageCount } = await generateThumbnailForBlob(blob, filename, mimeType);
  const id = `f-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const now = Date.now();
  const record = {
    id,
    filename,
    mimeType: mimeType || blob.type || 'application/octet-stream',
    kind,
    size: blob.size || 0,
    pageCount,
    thumbUrl,
    toolId,
    toolName,
    summary,
    favorite: false,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
    blob,
  };

  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('IndexedDB save failed:', err);
  }
  return record;
}

export async function listLibraryFiles() {
  try {
    const db = await openDb();
    const rows = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    rows.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    return rows;
  } catch {
    return [];
  }
}

export async function updateLibraryFile(id, patch) {
  try {
    const db = await openDb();
    const existing = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (!existing) { db.close(); return null; }
    const next = { ...existing, ...patch, updatedAt: patch.updatedAt ?? existing.updatedAt };
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(next);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return next;
  } catch {
    return null;
  }
}

export async function deleteLibraryFile(id) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export async function clearLibraryFiles() {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = resolve;
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch {
    return false;
  }
}

export function fmtShortDate(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yy = String(d.getFullYear()).slice(-2);
  const hh = String(d.getHours()).padStart(2, '0');
  const mn = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm}/${yy} ${hh}:${mn}`;
}
