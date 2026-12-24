import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Camera,
  Eye,
  FileText,
  Plus,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Upload,
} from 'lucide-react';
import { ToolIcon } from './ToolIcon.jsx';
import { PageGridEditor } from './PageGridEditor.jsx';
import { SignWorkspace } from './SignWorkspace.jsx';
import { CanvasAnnotateWorkspace } from './CanvasAnnotateWorkspace.jsx';
import { ResultCard } from './ResultCard.jsx';
import { FilePreviewModal } from './FilePreviewModal.jsx';
import { PageStudioModal } from './PageStudioModal.jsx';
import {
  expandFilesToStudioItems,
  exportStudioItemsToPdf,
} from '../engines/studioOps.js';
import {
  applyAnnotationsPdf,
  applyPagePlan,
  applyRedactionsPdf,
  applySignaturesPdf,
  cropPdf,
  flattenPdf,
  imagesToPdf,
  mergePdfs,
  pageNumbersPdf,
  pdfToImages,
  protectPdf,
  rasterizePdf,
  readMetadata,
  repairPdf,
  splitPdf,
  unlockPdf,
  updateMetadata,
  watermarkPdf,
} from '../engines/pdfOps.js';
import {
  excelToPdf,
  htmlToPdf,
  listExcelSheets,
  ocrPdf,
  pdfToExcel,
  pdfToPpt,
  pdfToText,
  pdfToWord,
  pptToPdf,
  wordToPdf,
} from '../engines/officeOps.js';
import { comparePdfs, LANGUAGES, summarizePdf, translatePdf } from '../engines/aiOps.js';
import { inspectPdfFile, renderThumbnails } from '../engines/pdfjs.js';
import {
  fmtSize,
  haptic,
  openOutputFileExternally,
  saveOutputFile,
  shareOutputFile,
} from '../utils/platform.js';

function passwordStrength(pw) {
  if (!pw) return { pct: 0, label: '', color: '#64748b' };
  let score = 0;
  if (pw.length >= 6) score += 25;
  if (pw.length >= 10) score += 25;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 20;
  if (/\d/.test(pw)) score += 15;
  if (/[^A-Za-z0-9]/.test(pw)) score += 15;
  if (score < 45) return { pct: Math.max(18, score), label: 'Weak', color: '#f43f5e' };
  if (score < 75) return { pct: score, label: 'Good', color: '#f59e0b' };
  return { pct: score, label: 'Strong', color: '#10b981' };
}

export function ToolWorkspace({
  tool,
  initialFile,
  initialFiles,
  autoOpenStudio = false,
  settings,
  onBack,
  onChainTool,
  onRecordHistory,
  onToast,
}) {
  const [files, setFiles] = useState(() => {
    if (initialFiles?.length) return initialFiles;
    return initialFile ? [initialFile] : [];
  });
  const [dragging, setDragging] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusLabel, setStatusLabel] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [pageInfo, setPageInfo] = useState({});
  const [firstThumb, setFirstThumb] = useState(null);

  // Per-tool option state
  const [mergeName, setMergeName] = useState('merged_document');
  const [mergeBlankBetween, setMergeBlankBetween] = useState(false);

  const [splitMode, setSplitMode] = useState('range');
  const [splitRange, setSplitRange] = useState('1-2');
  const [splitEveryN, setSplitEveryN] = useState(1);

  const [pagePlan, setPagePlan] = useState([]);

  const [compressPreset, setCompressPreset] = useState('balanced');
  const [compressGrayscale, setCompressGrayscale] = useState(false);
  const [bwMode, setBwMode] = useState('grayscale');

  const [imgItems, setImgItems] = useState(() => {
    if (tool.id !== 'jpg-to-pdf' && tool.id !== 'scan-to-pdf') return [];
    const src = initialFiles?.length ? initialFiles : initialFile ? [initialFile] : [];
    return src.map((f, i) => ({
      id: `init-${Date.now()}-${i}`,
      file: f,
      url: URL.createObjectURL(f),
      rotation: 0,
      filter: tool.id === 'scan-to-pdf' ? 'enhance' : 'original',
    }));
  });
  const [imgPageSize, setImgPageSize] = useState('a4');
  const [imgOrientation, setImgOrientation] = useState('auto');
  const [imgMargin, setImgMargin] = useState(16);
  const [imgFit, setImgFit] = useState('contain');
  const [imgOutputName, setImgOutputName] = useState(tool.id === 'scan-to-pdf' ? 'scanned_document' : 'images_to_pdf');
  const [scanFilter, setScanFilter] = useState(tool.id === 'scan-to-pdf' ? 'enhance' : 'original');

  const [docPageSize, setDocPageSize] = useState('a4');
  const [docOrientation, setDocOrientation] = useState(tool.id === 'excel-to-pdf' ? 'landscape' : 'portrait');
  const [excelSheets, setExcelSheets] = useState([]);
  const [selectedSheet, setSelectedSheet] = useState('__all__');

  const [htmlMode, setHtmlMode] = useState('html');
  const [rawHtml, setRawHtml] = useState('<h1>Sample Report</h1>\n<p>Edit this HTML or upload a file to generate a clean PDF.</p>\n<ul><li>Fast &amp; private client-side rendering</li><li>Works completely offline</li></ul>');

  const [outImgFormat, setOutImgFormat] = useState('jpeg');
  const [outImgScale, setOutImgScale] = useState(2);
  const [outImgQuality, setOutImgQuality] = useState(0.88);
  const [outImgRange, setOutImgRange] = useState('');

  const [excelOutFormat, setExcelOutFormat] = useState('xlsx');
  const [textOutFormat, setTextOutFormat] = useState('txt');
  const [pptIncludeNotes, setPptIncludeNotes] = useState(true);

  const [ocrLang, setOcrLang] = useState('eng');
  const [ocrForce, setOcrForce] = useState(false);
  const [ocrOutput, setOcrOutput] = useState('searchable-pdf');
  const [ocrRange, setOcrRange] = useState('');

  const [wmType, setWmType] = useState('text');
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmImage, setWmImage] = useState(null);
  const [wmOpacity, setWmOpacity] = useState(0.28);
  const [wmSize, setWmSize] = useState(48);
  const [wmAngle, setWmAngle] = useState(40);
  const [wmColor, setWmColor] = useState('#4f7cff');
  const [wmPos, setWmPos] = useState('center');
  const [wmTiled, setWmTiled] = useState(false);
  const [wmRange, setWmRange] = useState('');

  const [pnPos, setPnPos] = useState('bottom-center');
  const [pnFormat, setPnFormat] = useState('page-of');
  const [pnStart, setPnStart] = useState(1);
  const [pnSize, setPnSize] = useState(11);
  const [pnSkipFirst, setPnSkipFirst] = useState(false);

  const [cropT, setCropT] = useState(5);
  const [cropR, setCropR] = useState(5);
  const [cropB, setCropB] = useState(5);
  const [cropL, setCropL] = useState(5);
  const [cropRange, setCropRange] = useState('');

  const [meta, setMeta] = useState({ title: '', author: '', subject: '', keywords: '', creator: '', producer: '' });
  const [metaWipe, setMetaWipe] = useState(false);

  const [protectPw, setProtectPw] = useState('');
  const [protectOwnerPw, setProtectOwnerPw] = useState('');
  const [permPrint, setPermPrint] = useState(true);
  const [permCopy, setPermCopy] = useState(false);
  const [permModify, setPermModify] = useState(false);
  const [permAnnotate, setPermAnnotate] = useState(true);

  const [unlockPw, setUnlockPw] = useState('');

  const [sigPlacements, setSigPlacements] = useState([]);
  const [annotations, setAnnotations] = useState({});
  const [redactions, setRedactions] = useState({});
  const [redactColor, setRedactColor] = useState('#000000');

  const [aiStyle, setAiStyle] = useState('concise');
  const [aiBullets, setAiBullets] = useState(6);
  const [trSource, setTrSource] = useState('en');
  const [trTarget, setTrTarget] = useState('hi');
  const [trFormat, setTrFormat] = useState('pdf');

  const [previewTarget, setPreviewTarget] = useState(null); // { blob, filename, mimeType }
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioItems, setStudioItems] = useState([]);
  const [studioInitIdx, setStudioInitIdx] = useState(0);
  const [studioDirty, setStudioDirty] = useState(false);

  const inputRef = useRef(null);
  const cameraRef = useRef(null);

  // Clean up object URLs for image batches
  useEffect(() => {
    return () => {
      imgItems.forEach((it) => { if (it.url) URL.revokeObjectURL(it.url); });
    };
  }, []);

  // Inspect incoming files (page counts, first thumbnail, metadata, excel sheets)
  useEffect(() => {
    if (!files.length) return;
    const f0 = files[0];
    if (/\.pdf$/i.test(f0.name) || f0.type === 'application/pdf') {
      files.forEach(async (f, idx) => {
        try {
          const info = await inspectPdfFile(f);
          setPageInfo((prev) => ({ ...prev, [idx]: info }));
        } catch {
          setPageInfo((prev) => ({ ...prev, [idx]: null }));
        }
      });

      if (['crop', 'watermark'].includes(tool.id)) {
        renderThumbnails(f0, { maxPages: 1, width: 320 })
          .then(({ thumbs }) => setFirstThumb(thumbs[0]?.dataUrl || null))
          .catch(() => setFirstThumb(null));
      }
      if (tool.id === 'metadata') {
        readMetadata(f0)
          .then((m) => setMeta(m))
          .catch(() => {});
      }
    } else if (tool.id === 'excel-to-pdf' && /\.(xlsx|xls|csv)$/i.test(f0.name)) {
      listExcelSheets(f0)
        .then((sheets) => {
          setExcelSheets(sheets);
          setSelectedSheet('__all__');
        })
        .catch(() => setExcelSheets([]));
    }
  }, [files, tool.id]);

  const addFiles = useCallback(
    (incoming) => {
      const arr = Array.from(incoming || []);
      if (!arr.length) return;
      setError('');
      setResult(null);
      setStudioDirty(false);
      setStudioItems([]);

      if (tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') {
        const added = arr.map((f) => ({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          file: f,
          url: URL.createObjectURL(f),
          rotation: 0,
          filter: tool.id === 'scan-to-pdf' ? scanFilter : 'original',
        }));
        setImgItems((prev) => [...prev, ...added]);
        setFiles((prev) => [...prev, ...arr]);
        haptic(10);
        return;
      }

      setFiles((prev) => (tool.multiple ? [...prev, ...arr] : arr.slice(0, 1)));
      haptic(10);
    },
    [tool.id, tool.multiple, scanFilter]
  );

  const removeFile = (idx) => {
    setStudioDirty(false);
    setStudioItems([]);
    setFiles((prev) => prev.filter((_, i) => i !== idx));
    if (tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') {
      setImgItems((prev) => {
        const target = prev[idx];
        if (target?.url) URL.revokeObjectURL(target.url);
        return prev.filter((_, i) => i !== idx);
      });
    }
  };

  const moveFile = (idx, dir) => {
    const next = idx + dir;
    if (next < 0 || next >= files.length) return;
    setStudioDirty(false);
    setStudioItems([]);
    setFiles((prev) => {
      const c = [...prev];
      [c[idx], c[next]] = [c[next], c[idx]];
      return c;
    });
    if (tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') {
      setImgItems((prev) => {
        const c = [...prev];
        [c[idx], c[next]] = [c[next], c[idx]];
        return c;
      });
    }
  };

  const rotateImg = (idx) => {
    setStudioDirty(false);
    setStudioItems([]);
    setImgItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, rotation: (it.rotation + 90) % 360 } : it))
    );
  };

  const applyFilterToAllScans = (nextFilter) => {
    setScanFilter(nextFilter);
    setStudioDirty(false);
    setStudioItems([]);
    setImgItems((prev) => prev.map((it) => ({ ...it, filter: nextFilter })));
  };

  const openStudio = async (startIdx = 0) => {
    if (!files.length) return;
    if (studioDirty && studioItems.length > 0) {
      setStudioInitIdx(Math.max(0, Math.min(studioItems.length - 1, startIdx)));
      setStudioOpen(true);
      return;
    }
    setError('');
    setProcessing(true);
    setProgress(8);
    setStatusLabel('Preparing One-by-One Studio…');
    try {
      const defMode = tool.id === 'scan-to-pdf' ? (scanFilter === 'enhance' ? 'magic' : scanFilter) : 'original';
      const expanded = await expandFilesToStudioItems(files, {
        defaultMode: defMode,
        onProgress: (p) => setProgress(p),
      });
      setStudioItems(expanded);
      setStudioInitIdx(Math.max(0, Math.min(expanded.length - 1, startIdx)));
      setStudioDirty(true);
      setStudioOpen(true);
    } catch (err) {
      setError(err?.message || 'Could not open One-by-One Studio.');
    } finally {
      setProcessing(false);
    }
  };

  const autoOpenedRef = useRef(false);
  useEffect(() => {
    if (autoOpenStudio && !autoOpenedRef.current && files.length > 0) {
      autoOpenedRef.current = true;
      const t = setTimeout(() => { openStudio(0); }, 0);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [autoOpenStudio, files.length]);

  const runStudioExport = async (itemsOverride) => {
    const list = itemsOverride || studioItems;
    if (!list.length) return;
    setStudioOpen(false);
    setError('');
    setProcessing(true);
    setProgress(4);
    setStatusLabel('Exporting edited pages…');
    try {
      const outName =
        tool.id === 'merge'
          ? mergeName
          : tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf'
          ? imgOutputName
          : `${(files[0]?.name || 'document').replace(/\.[^.]+$/, '')}_studio`;
      const res = await exportStudioItemsToPdf(list, {
        outputName: outName,
        pageSize: tool.id === 'merge' ? 'auto' : imgPageSize === 'fit' ? 'auto' : imgPageSize,
        margin: tool.id === 'merge' ? 0 : imgMargin,
        onProgress: (p) => setProgress(p),
      });
      setResult(res);
      onRecordHistory?.(tool, res);
      haptic(20);
      onToast?.('Saved studio edits — tap file name to open!');
    } catch (err) {
      setError(err?.message || 'Failed to export studio pages.');
    } finally {
      setProcessing(false);
    }
  };

  const runTool = async () => {
    setError('');
    setProcessing(true);
    setProgress(2);
    setStatusLabel(`${tool.name}…`);

    const hooks = {
      onProgress: (p) => setProgress(p),
      onStatus: (s) => setStatusLabel(s),
    };

    try {
      let res;
      const f = files[0];

      switch (tool.id) {
        case 'merge': {
          if (files.length < 2 && !studioDirty) throw new Error('Add at least 2 files to merge (PDFs or images).');
          const hasImg = files.some((item) => !/\.pdf$/i.test(item.name) && item.type !== 'application/pdf');
          if (studioDirty && studioItems.length > 0) {
            res = await exportStudioItemsToPdf(studioItems, { outputName: mergeName, pageSize: 'auto', margin: 0, ...hooks });
          } else if (hasImg) {
            const expanded = await expandFilesToStudioItems(files, { onProgress: (p) => setProgress(Math.round(p * 0.45)) });
            res = await exportStudioItemsToPdf(expanded, {
              outputName: mergeName,
              pageSize: 'auto',
              margin: 0,
              onProgress: (p) => setProgress(45 + Math.round(p * 0.55)),
            });
          } else {
            res = await mergePdfs(files, { outputName: mergeName, addBlankBetween: mergeBlankBetween, ...hooks });
          }
          break;
        }
        case 'split':
          res = await splitPdf(f, { mode: splitMode, range: splitRange, everyN: splitEveryN, ...hooks });
          break;
        case 'remove-pages':
          res = await applyPagePlan(f, pagePlan, { suffix: 'removed', summaryText: `Saved ${pagePlan.length} remaining page(s).`, ...hooks });
          break;
        case 'extract':
          res = await applyPagePlan(f, pagePlan, { suffix: 'extracted', summaryText: `Extracted ${pagePlan.length} selected page(s).`, ...hooks });
          break;
        case 'rotate':
          res = await applyPagePlan(f, pagePlan, { suffix: 'rotated', summaryText: `Saved ${pagePlan.length} page(s) with updated rotation.`, ...hooks });
          break;
        case 'reorder':
          res = await applyPagePlan(f, pagePlan, { suffix: 'organized', summaryText: `Saved reorganized document (${pagePlan.length} pages).`, ...hooks });
          break;
        case 'compress':
          res = await rasterizePdf(f, {
            preset: compressPreset,
            filter: compressGrayscale ? 'grayscale' : 'none',
            suffix: 'compressed',
            keepSmallerOnly: !compressGrayscale && compressPreset === 'light',
            ...hooks,
          });
          break;
        case 'grayscale':
          res = await rasterizePdf(f, { preset: 'print', filter: bwMode, suffix: bwMode, ...hooks });
          break;
        case 'flatten':
          res = await flattenPdf(f, hooks);
          break;
        case 'repair':
          res = await repairPdf(f, hooks);
          break;
        case 'ocr':
          res = await ocrPdf(f, { lang: ocrLang, forceOcr: ocrForce, range: ocrRange, outputFormat: ocrOutput, ...hooks });
          break;
        case 'scan-to-pdf':
        case 'jpg-to-pdf':
          if (!imgItems.length) throw new Error('Add or capture at least one image.');
          res = await imagesToPdf(imgItems, {
            pageSize: imgPageSize,
            orientation: imgOrientation,
            margin: imgMargin,
            fit: imgFit,
            outputName: imgOutputName,
            ...hooks,
          });
          break;
        case 'word-to-pdf':
          res = await wordToPdf(f, { pageSize: docPageSize, orientation: docOrientation, ...hooks });
          break;
        case 'ppt-to-pdf':
          res = await pptToPdf(f, hooks);
          break;
        case 'excel-to-pdf':
          res = await excelToPdf(f, { pageSize: docPageSize, orientation: docOrientation, sheetName: selectedSheet, ...hooks });
          break;
        case 'html-to-pdf':
          res = await htmlToPdf({ file: f || null, rawHtml, mode: htmlMode, pageSize: docPageSize, orientation: docOrientation, ...hooks });
          break;
        case 'pdf-to-jpg':
          res = await pdfToImages(f, { format: outImgFormat, scale: outImgScale, quality: outImgQuality, range: outImgRange, ...hooks });
          break;
        case 'pdf-to-word':
          res = await pdfToWord(f, hooks);
          break;
        case 'pdf-to-ppt':
          res = await pdfToPpt(f, { includeNotes: pptIncludeNotes, ...hooks });
          break;
        case 'pdf-to-excel':
          res = await pdfToExcel(f, { format: excelOutFormat, ...hooks });
          break;
        case 'pdf-to-text':
          res = await pdfToText(f, { format: textOutFormat, ...hooks });
          break;
        case 'watermark':
          res = await watermarkPdf(f, {
            type: wmType, text: wmText, imageFile: wmImage, opacity: wmOpacity,
            fontSize: wmSize, color: wmColor, angle: wmAngle, position: wmPos,
            tiled: wmTiled, range: wmRange, ...hooks,
          });
          break;
        case 'page-numbers':
          res = await pageNumbersPdf(f, {
            position: pnPos, format: pnFormat, startAt: pnStart,
            fontSize: pnSize, skipFirst: pnSkipFirst, ...hooks,
          });
          break;
        case 'crop':
          res = await cropPdf(f, { top: cropT, right: cropR, bottom: cropB, left: cropL, range: cropRange, ...hooks });
          break;
        case 'metadata':
          res = await updateMetadata(f, meta, { wipe: metaWipe, ...hooks });
          break;
        case 'protect':
          res = await protectPdf(f, {
            userPassword: protectPw,
            ownerPassword: protectOwnerPw,
            allowPrinting: permPrint,
            allowCopying: permCopy,
            allowModifying: permModify,
            allowAnnotating: permAnnotate,
            ...hooks,
          });
          break;
        case 'unlock':
          res = await unlockPdf(f, { password: unlockPw, ...hooks });
          break;
        case 'sign':
          res = await applySignaturesPdf(f, sigPlacements, hooks);
          break;
        case 'edit':
          res = await applyAnnotationsPdf(f, annotations, hooks);
          break;
        case 'redact':
          res = await applyRedactionsPdf(f, redactions, { redactColor, ...hooks });
          break;
        case 'ai-summarize':
          res = await summarizePdf(f, {
            style: aiStyle, maxBullets: aiBullets,
            aiProvider: settings.aiProvider, aiApiKey: settings.aiApiKey,
            ...hooks,
          });
          break;
        case 'translate':
          res = await translatePdf(f, {
            sourceLang: trSource, targetLang: trTarget, outputFormat: trFormat,
            aiProvider: settings.aiProvider, aiApiKey: settings.aiApiKey,
            ...hooks,
          });
          break;
        case 'compare':
          if (files.length < 2) throw new Error('Select 2 PDF files to compare.');
          res = await comparePdfs(files[0], files[1], hooks);
          break;
        default:
          throw new Error('Unknown tool.');
      }

      setResult(res);
      onRecordHistory?.(tool, res);
      haptic(20);
      onToast?.('Processed locally — ready to save!');
    } catch (err) {
      console.error(err);
      setError(err?.message || 'Processing failed. Please check the file and try again.');
    } finally {
      setProcessing(false);
    }
  };

  const handleDownload = async () => {
    if (!result) return;
    await saveOutputFile(result.blob, result.filename, result.mimeType);
    haptic(15);
    onToast?.(`Saved ${result.filename}`);
  };

  const handleShare = async () => {
    if (!result) return;
    const s = await shareOutputFile(result.blob, result.filename, result.mimeType);
    if (s.fallbackDownload) onToast?.('File downloaded (sharing unavailable here).');
  };

  const handleCopyText = async () => {
    if (!result?.textPreview) return;
    try {
      await navigator.clipboard.writeText(result.textPreview);
      onToast?.('Copied text to clipboard!');
    } catch {
      onToast?.('Select the text box to copy manually.');
    }
  };

  const handleOpenExternal = async () => {
    if (!result) return;
    const r = await openOutputFileExternally(result.blob, result.filename, result.mimeType);
    if (!r.opened) onToast?.('Use Preview or Download to open this file.');
  };

  const resetAll = () => {
    setFiles([]);
    setResult(null);
    setError('');
    setImgItems([]);
    setSigPlacements([]);
    setAnnotations({});
    setRedactions({});
    setPagePlan([]);
    setPageInfo({});
    setFirstThumb(null);
    setExcelSheets([]);
    setStudioItems([]);
    setStudioDirty(false);
    setStudioOpen(false);
    setPreviewTarget(null);
  };

  const canRun =
    tool.id === 'html-to-pdf'
      ? files.length > 0 || rawHtml.trim().length > 0
      : tool.id === 'merge'
      ? files.length >= 2 || (studioDirty && studioItems.length > 0)
      : tool.id === 'compare'
      ? files.length >= 2
      : tool.id === 'sign'
      ? files.length > 0 && sigPlacements.length > 0
      : files.length > 0;

  const pwInfo = passwordStrength(protectPw);
  const showUploadDropzone = !result && (tool.multiple || files.length === 0 || tool.id === 'html-to-pdf');

  return (
    <div className="tool-page">
      {processing && (
        <div className="processing-overlay">
          <div className="spinner" />
          <div style={{ fontWeight: 700, fontSize: '1.05rem' }}>{statusLabel || `${tool.name}…`}</div>
          <div className="progress-bar-wrap">
            <div className="progress-bar" style={{ width: `${progress}%` }} />
          </div>
          <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{Math.round(progress)}% · 100% on device</div>
        </div>
      )}

      <button className="btn-ghost" onClick={onBack} style={{ minHeight: 34, padding: '6px 12px' }}>
        <ArrowLeft size={15} /> All tools
      </button>

      <div className="tool-header">
        <div className="tool-header-icon" style={{ background: `${tool.accent}22`, color: tool.accent }}>
          <ToolIcon name={tool.icon} size={24} />
        </div>
        <div>
          <h1>{tool.name}</h1>
          <p>{tool.desc}</p>
        </div>
      </div>

      {result ? (
        <ResultCard
          result={result}
          onDownload={handleDownload}
          onShare={handleShare}
          onPreview={() => setPreviewTarget({ blob: result.blob, filename: result.filename, mimeType: result.mimeType })}
          onOpenExternal={handleOpenExternal}
          onCopyText={handleCopyText}
          onReset={resetAll}
          onChainTool={onChainTool}
        />
      ) : (
        <>
          {/* Upload / Camera Zone */}
          {showUploadDropzone && (
            <div
              className={`upload-area${dragging ? ' drag-over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => { e.preventDefault(); setDragging(false); addFiles(e.dataTransfer.files); }}
              onClick={() => inputRef.current?.click()}
            >
              <div className="upload-icon-circle">
                {tool.id === 'scan-to-pdf' ? <Camera size={26} /> : <Upload size={26} />}
              </div>
              <h3>
                {tool.id === 'scan-to-pdf'
                  ? 'Scan document pages'
                  : tool.multiple
                  ? `Drop files here${files.length ? ' to add more' : ''}`
                  : 'Drop your file here'}
              </h3>
              <p>
                {tool.id === 'scan-to-pdf'
                  ? 'Use your camera to capture pages or import images from gallery.'
                  : tool.id === 'compare'
                  ? 'Pick 2 PDF files to compare side by side.'
                  : `Processed privately on your device · ${tool.accepts.split(',').filter((x) => x.startsWith('.')).join(' ').toUpperCase() || 'All supported files'}`}
              </p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }} onClick={(e) => e.stopPropagation()}>
                {tool.id === 'scan-to-pdf' && (
                  <button className="btn-primary" onClick={() => cameraRef.current?.click()}>
                    <Camera size={16} /> Open Camera
                  </button>
                )}
                <button className={tool.id === 'scan-to-pdf' ? 'btn-secondary' : 'btn-primary'} onClick={() => inputRef.current?.click()}>
                  <Plus size={16} /> {files.length && tool.multiple ? 'Add more' : tool.multiple ? 'Choose files' : 'Choose file'}
                </button>
              </div>
              <input
                ref={inputRef}
                type="file"
                className="upload-input"
                accept={tool.accepts}
                multiple={tool.multiple}
                onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
              />
              <input
                ref={cameraRef}
                type="file"
                className="upload-input"
                accept="image/*"
                capture="environment"
                onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
              />
            </div>
          )}

          {/* Raw HTML / Markdown editor even without file upload */}
          {tool.id === 'html-to-pdf' && (
            <div className="panel">
              <div className="panel-title">
                <span>Content Mode</span>
              </div>
              <div className="segmented" style={{ marginBottom: 12 }}>
                <button className={`seg-btn${htmlMode === 'html' ? ' active' : ''}`} onClick={() => setHtmlMode('html')}>HTML</button>
                <button className={`seg-btn${htmlMode === 'markdown' ? ' active' : ''}`} onClick={() => setHtmlMode('markdown')}>Markdown</button>
              </div>
              <textarea
                className="textarea"
                value={rawHtml}
                onChange={(e) => setRawHtml(e.target.value)}
                placeholder={htmlMode === 'markdown' ? '# Title\n\nWrite markdown here…' : '<h1>Title</h1><p>Paste HTML here…</p>'}
              />
              <div className="controls-grid" style={{ marginTop: 12 }}>
                <div className="field">
                  <label>Page size</label>
                  <select className="select" value={docPageSize} onChange={(e) => setDocPageSize(e.target.value)}>
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                    <option value="legal">Legal</option>
                  </select>
                </div>
                <div className="field">
                  <label>Orientation</label>
                  <select className="select" value={docOrientation} onChange={(e) => setDocOrientation(e.target.value)}>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* Uploaded File List (except image batch which shows visual grid) */}
          {files.length > 0 && tool.id !== 'jpg-to-pdf' && tool.id !== 'scan-to-pdf' && (
            <div className="file-list">
              {files.map((f, idx) => (
                <div className="file-item" key={`${f.name}-${idx}`}>
                  <div className="tool-icon-box" style={{ width: 36, height: 36, background: 'var(--accent-soft)', color: 'var(--accent)' }}>
                    <FileText size={18} />
                  </div>
                  <div
                    className="file-item-meta tappable"
                    onClick={() => setPreviewTarget({ blob: f, filename: f.name, mimeType: f.type })}
                    title="Tap to preview / open"
                  >
                    <div className="file-item-name">{f.name}</div>
                    <div className="file-item-sub">
                      {fmtSize(f.size)}
                      {pageInfo[idx]?.numPages ? ` · ${pageInfo[idx].numPages} page${pageInfo[idx].numPages === 1 ? '' : 's'}` : ''}
                      {pageInfo[idx]?.needsPassword ? ' · Password protected' : ''}
                      {' · Tap to preview'}
                    </div>
                  </div>
                  <button
                    className="mini-btn"
                    onClick={() => setPreviewTarget({ blob: f, filename: f.name, mimeType: f.type })}
                    title="Preview / Open"
                    aria-label={`Preview ${f.name}`}
                  >
                    <Eye size={14} />
                  </button>
                  {tool.multiple && (
                    <>
                      <button className="mini-btn" disabled={idx === 0} onClick={() => moveFile(idx, -1)} title="Move up"><ArrowUp size={14} /></button>
                      <button className="mini-btn" disabled={idx === files.length - 1} onClick={() => moveFile(idx, 1)} title="Move down"><ArrowDown size={14} /></button>
                    </>
                  )}
                  <button className="mini-btn danger" onClick={() => removeFile(idx)} title="Remove"><Trash2 size={14} /></button>
                </div>
              ))}
            </div>
          )}

          {/* One-by-One Studio launcher for PDF page tools */}
          {files.length > 0 && ['merge', 'reorder', 'rotate', 'crop', 'remove-pages', 'extract'].includes(tool.id) && (
            <button type="button" className="studio-banner-btn" onClick={() => openStudio(0)}>
              <div>
                <strong>
                  {studioDirty && studioItems.length
                    ? `Resume One-by-One Studio (${studioItems.length} pages edited)`
                    : 'Open One-by-One Studio'}
                </strong>
                <span>Swipe left/right · 4-corner tilt/deskew · Crop · Rotate · Modes · Compare view</span>
              </div>
              <SlidersHorizontal size={20} style={{ color: 'var(--accent)', flexShrink: 0 }} />
            </button>
          )}

          {/* Image / Scan Visual Grid */}
          {(tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') && imgItems.length > 0 && (
            <div className="panel">
              <div className="panel-title">
                <span>{imgItems.length} image{imgItems.length === 1 ? '' : 's'} queued · tap image to edit</span>
              </div>
              <button type="button" className="studio-banner-btn" style={{ marginTop: 0, marginBottom: 14 }} onClick={() => openStudio(0)}>
                <div>
                  <strong>Open One-by-One Studio</strong>
                  <span>Swipe · 4-corner perspective tilt · Crop · Rotate · Document modes</span>
                </div>
                <SlidersHorizontal size={20} style={{ color: 'var(--accent)', flexShrink: 0 }} />
              </button>
              {tool.id === 'scan-to-pdf' && (
                <div className="segmented" style={{ marginBottom: 14 }}>
                  {[['original', 'Original'], ['enhance', 'Magic Color'], ['grayscale', 'Grayscale'], ['bw', 'Crisp B&W']].map(([id, label]) => (
                    <button key={id} className={`seg-btn${scanFilter === id ? ' active' : ''}`} onClick={() => applyFilterToAllScans(id)}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="page-grid">
                {imgItems.map((it, idx) => (
                  <div className="page-card" key={it.id} onClick={() => openStudio(idx)}>
                    <span className="page-badge">#{idx + 1}</span>
                    <div className="page-thumb-wrap">
                      <img
                        src={it.url}
                        alt={it.file.name}
                        style={{
                          transform: `rotate(${it.rotation}deg)`,
                          filter:
                            it.filter === 'grayscale'
                              ? 'grayscale(1)'
                              : it.filter === 'bw'
                              ? 'grayscale(1) contrast(2.2)'
                              : it.filter === 'enhance'
                              ? 'contrast(1.22) brightness(1.08)'
                              : 'none',
                        }}
                      />
                    </div>
                    <div className="page-card-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="mini-btn" disabled={idx === 0} onClick={() => moveFile(idx, -1)}><ArrowUp size={12} style={{ transform: 'rotate(-90deg)' }} /></button>
                      <button className="mini-btn" onClick={() => openStudio(idx)} title="Preview & Edit"><Eye size={13} /></button>
                      <button className="mini-btn" onClick={() => rotateImg(idx)}><RotateCw size={13} /></button>
                      <button className="mini-btn danger" onClick={() => removeFile(idx)}><Trash2 size={13} /></button>
                      <button className="mini-btn" disabled={idx === imgItems.length - 1} onClick={() => moveFile(idx, 1)}><ArrowDown size={12} style={{ transform: 'rotate(-90deg)' }} /></button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="controls-grid" style={{ marginTop: 16 }}>
                <div className="field">
                  <label>Output filename</label>
                  <input className="input" value={imgOutputName} onChange={(e) => setImgOutputName(e.target.value)} />
                </div>
                <div className="field">
                  <label>Page size</label>
                  <select className="select" value={imgPageSize} onChange={(e) => setImgPageSize(e.target.value)}>
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                    <option value="legal">Legal</option>
                    <option value="fit">Fit to image</option>
                  </select>
                </div>
                <div className="field">
                  <label>Orientation</label>
                  <select className="select" value={imgOrientation} onChange={(e) => setImgOrientation(e.target.value)}>
                    <option value="auto">Auto</option>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </div>
                <div className="field">
                  <label>Image fit</label>
                  <select className="select" value={imgFit} onChange={(e) => setImgFit(e.target.value)}>
                    <option value="contain">Contain (no crop)</option>
                    <option value="cover">Fill page</option>
                  </select>
                </div>
                <div className="field">
                  <label>Margin <span>{imgMargin}pt</span></label>
                  <input type="range" className="range-slider" min="0" max="60" value={imgMargin} onChange={(e) => setImgMargin(Number(e.target.value))} />
                </div>
              </div>
            </div>
          )}

          {/* ── PER-TOOL OPTIONS ── */}
          {files.length > 0 && tool.id === 'merge' && (
            <div className="panel">
              <div className="panel-title"><span>Merge Options</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Output filename</label>
                  <input className="input" value={mergeName} onChange={(e) => setMergeName(e.target.value)} placeholder="merged_document" />
                </div>
                <label className="toggle-row" style={{ alignSelf: 'end' }}>
                  <span>Insert blank separator page between files</span>
                  <input type="checkbox" checked={mergeBlankBetween} onChange={(e) => setMergeBlankBetween(e.target.checked)} />
                </label>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'split' && (
            <div className="panel">
              <div className="panel-title"><span>Split Mode</span></div>
              <div className="segmented" style={{ marginBottom: 14 }}>
                {[['range', 'Page Range'], ['all', 'Every Page (ZIP)'], ['every-n', 'Every N Pages'], ['odd', 'Odd Only'], ['even', 'Even Only']].map(([id, label]) => (
                  <button key={id} className={`seg-btn${splitMode === id ? ' active' : ''}`} onClick={() => setSplitMode(id)}>{label}</button>
                ))}
              </div>
              {splitMode === 'range' && (
                <div className="field">
                  <label>Pages to keep (e.g. 1-3, 5, 7-9)</label>
                  <input className="input" value={splitRange} onChange={(e) => setSplitRange(e.target.value)} placeholder="1-3, 5" />
                </div>
              )}
              {splitMode === 'every-n' && (
                <div className="field">
                  <label>Pages per split PDF</label>
                  <input className="input" type="number" min="1" value={splitEveryN} onChange={(e) => setSplitEveryN(Number(e.target.value) || 1)} />
                </div>
              )}
            </div>
          )}

          {files.length > 0 && ['remove-pages', 'extract', 'rotate', 'reorder'].includes(tool.id) && (
            <PageGridEditor
              file={files[0]}
              mode={tool.id}
              onPlanChange={(plan) => setPagePlan(plan)}
              onError={(m) => setError(m)}
            />
          )}

          {files.length > 0 && tool.id === 'compress' && (
            <div className="panel">
              <div className="panel-title"><span>Compression Level</span></div>
              <div className="segmented" style={{ marginBottom: 14 }}>
                {[['light', 'Light (High Quality)'], ['balanced', 'Balanced (Recommended)'], ['extreme', 'Extreme (Smallest)']].map(([id, label]) => (
                  <button key={id} className={`seg-btn${compressPreset === id ? ' active' : ''}`} onClick={() => setCompressPreset(id)}>{label}</button>
                ))}
              </div>
              <label className="toggle-row">
                <span>Also convert to Grayscale (saves even more size)</span>
                <input type="checkbox" checked={compressGrayscale} onChange={(e) => setCompressGrayscale(e.target.checked)} />
              </label>
            </div>
          )}

          {files.length > 0 && tool.id === 'grayscale' && (
            <div className="panel">
              <div className="panel-title"><span>Tone Mode</span></div>
              <div className="segmented">
                <button className={`seg-btn${bwMode === 'grayscale' ? ' active' : ''}`} onClick={() => setBwMode('grayscale')}>Smooth Grayscale</button>
                <button className={`seg-btn${bwMode === 'bw' ? ' active' : ''}`} onClick={() => setBwMode('bw')}>Crisp Black &amp; White (Text)</button>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'ocr' && (
            <div className="panel">
              <div className="panel-title"><span>OCR Settings</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Language</label>
                  <select className="select" value={ocrLang} onChange={(e) => setOcrLang(e.target.value)}>
                    <option value="eng">English</option>
                    <option value="hin">Hindi (हिन्दी)</option>
                    <option value="spa">Spanish</option>
                    <option value="fra">French</option>
                    <option value="deu">German</option>
                    <option value="por">Portuguese</option>
                    <option value="ara">Arabic</option>
                    <option value="ben">Bengali</option>
                    <option value="tam">Tamil</option>
                  </select>
                </div>
                <div className="field">
                  <label>Output format</label>
                  <select className="select" value={ocrOutput} onChange={(e) => setOcrOutput(e.target.value)}>
                    <option value="searchable-pdf">Searchable PDF</option>
                    <option value="txt">Plain Text (.txt)</option>
                    <option value="docx">Word Document (.docx)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Page range (optional)</label>
                  <input className="input" value={ocrRange} onChange={(e) => setOcrRange(e.target.value)} placeholder="All pages" />
                </div>
              </div>
              <label className="toggle-row" style={{ marginTop: 12 }}>
                <span>Force Tesseract OCR even if embedded text exists</span>
                <input type="checkbox" checked={ocrForce} onChange={(e) => setOcrForce(e.target.checked)} />
              </label>
            </div>
          )}

          {files.length > 0 && tool.id === 'word-to-pdf' && (
            <div className="panel">
              <div className="panel-title"><span>Document Layout</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Page size</label>
                  <select className="select" value={docPageSize} onChange={(e) => setDocPageSize(e.target.value)}>
                    <option value="a4">A4</option><option value="letter">Letter</option><option value="legal">Legal</option>
                  </select>
                </div>
                <div className="field">
                  <label>Orientation</label>
                  <select className="select" value={docOrientation} onChange={(e) => setDocOrientation(e.target.value)}>
                    <option value="portrait">Portrait</option><option value="landscape">Landscape</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'excel-to-pdf' && (
            <div className="panel">
              <div className="panel-title"><span>Spreadsheet Options</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Sheet</label>
                  <select className="select" value={selectedSheet} onChange={(e) => setSelectedSheet(e.target.value)}>
                    <option value="__all__">All worksheets ({excelSheets.length})</option>
                    {excelSheets.map((s) => <option key={s} value={s}>{s}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Orientation</label>
                  <select className="select" value={docOrientation} onChange={(e) => setDocOrientation(e.target.value)}>
                    <option value="landscape">Landscape (Best for wide tables)</option>
                    <option value="portrait">Portrait</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'pdf-to-jpg' && (
            <div className="panel">
              <div className="panel-title"><span>Export Options</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Format</label>
                  <select className="select" value={outImgFormat} onChange={(e) => setOutImgFormat(e.target.value)}>
                    <option value="jpeg">JPG</option>
                    <option value="png">PNG (Lossless)</option>
                    <option value="webp">WebP (Compact)</option>
                  </select>
                </div>
                <div className="field">
                  <label>Resolution</label>
                  <select className="select" value={outImgScale} onChange={(e) => setOutImgScale(Number(e.target.value))}>
                    <option value="1">1× Standard</option>
                    <option value="1.5">1.5× Crisp</option>
                    <option value="2">2× HD</option>
                    <option value="3">3× Print</option>
                  </select>
                </div>
                <div className="field">
                  <label>Quality <span>{Math.round(outImgQuality * 100)}%</span></label>
                  <input type="range" className="range-slider" min="0.4" max="1" step="0.05" value={outImgQuality} onChange={(e) => setOutImgQuality(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>Pages (optional)</label>
                  <input className="input" value={outImgRange} onChange={(e) => setOutImgRange(e.target.value)} placeholder="All pages" />
                </div>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'pdf-to-ppt' && (
            <div className="panel">
              <label className="toggle-row">
                <span>Include extracted page text as slide speaker notes</span>
                <input type="checkbox" checked={pptIncludeNotes} onChange={(e) => setPptIncludeNotes(e.target.checked)} />
              </label>
            </div>
          )}

          {files.length > 0 && tool.id === 'pdf-to-excel' && (
            <div className="panel">
              <div className="segmented">
                <button className={`seg-btn${excelOutFormat === 'xlsx' ? ' active' : ''}`} onClick={() => setExcelOutFormat('xlsx')}>Excel (.xlsx)</button>
                <button className={`seg-btn${excelOutFormat === 'csv' ? ' active' : ''}`} onClick={() => setExcelOutFormat('csv')}>CSV (.csv)</button>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'pdf-to-text' && (
            <div className="panel">
              <div className="segmented">
                <button className={`seg-btn${textOutFormat === 'txt' ? ' active' : ''}`} onClick={() => setTextOutFormat('txt')}>Plain Text (.txt)</button>
                <button className={`seg-btn${textOutFormat === 'md' ? ' active' : ''}`} onClick={() => setTextOutFormat('md')}>Markdown (.md)</button>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'watermark' && (
            <div className="panel">
              <div className="panel-title"><span>Watermark Designer</span></div>
              <div className="segmented" style={{ marginBottom: 14 }}>
                <button className={`seg-btn${wmType === 'text' ? ' active' : ''}`} onClick={() => setWmType('text')}>Text</button>
                <button className={`seg-btn${wmType === 'image' ? ' active' : ''}`} onClick={() => setWmType('image')}>Image / Logo</button>
              </div>
              <div className="controls-grid">
                {wmType === 'text' ? (
                  <div className="field">
                    <label>Text</label>
                    <input className="input" value={wmText} onChange={(e) => setWmText(e.target.value)} />
                  </div>
                ) : (
                  <div className="field">
                    <label>Logo image</label>
                    <input className="input" type="file" accept="image/png,image/jpeg" onChange={(e) => setWmImage(e.target.files?.[0] || null)} />
                  </div>
                )}
                <div className="field">
                  <label>Position</label>
                  <select className="select" value={wmPos} onChange={(e) => setWmPos(e.target.value)}>
                    <option value="center">Center</option>
                    <option value="top-left">Top left</option>
                    <option value="top-right">Top right</option>
                    <option value="bottom-left">Bottom left</option>
                    <option value="bottom-right">Bottom right</option>
                  </select>
                </div>
                <div className="field">
                  <label>Size <span>{wmSize}pt</span></label>
                  <input type="range" className="range-slider" min="16" max="96" value={wmSize} onChange={(e) => setWmSize(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>Opacity <span>{Math.round(wmOpacity * 100)}%</span></label>
                  <input type="range" className="range-slider" min="0.08" max="0.9" step="0.02" value={wmOpacity} onChange={(e) => setWmOpacity(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>Angle <span>{wmAngle}°</span></label>
                  <input type="range" className="range-slider" min="-90" max="90" value={wmAngle} onChange={(e) => setWmAngle(Number(e.target.value))} />
                </div>
                <div className="field">
                  <label>Color &amp; Pages</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input type="color" value={wmColor} onChange={(e) => setWmColor(e.target.value)} style={{ width: 44, height: 42, border: 'none', background: 'none', cursor: 'pointer' }} />
                    <input className="input" placeholder="All pages" value={wmRange} onChange={(e) => setWmRange(e.target.value)} />
                  </div>
                </div>
              </div>
              <label className="toggle-row" style={{ marginTop: 12 }}>
                <span>Repeat / tile watermark across whole page</span>
                <input type="checkbox" checked={wmTiled} onChange={(e) => setWmTiled(e.target.checked)} />
              </label>
              {firstThumb && wmType === 'text' && (
                <div style={{ textAlign: 'center', marginTop: 16 }}>
                  <div className="watermark-preview-box">
                    <img src={firstThumb} alt="Watermark preview" />
                    <div className="watermark-live-overlay">
                      <span
                        style={{
                          color: wmColor,
                          opacity: wmOpacity,
                          fontSize: Math.max(12, wmSize * 0.45),
                          fontWeight: 800,
                          transform: `rotate(${wmPos === 'center' ? -wmAngle : 0}deg)`,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {wmText}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {files.length > 0 && tool.id === 'page-numbers' && (
            <div className="panel">
              <div className="panel-title"><span>Page Number Style</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Position</label>
                  <select className="select" value={pnPos} onChange={(e) => setPnPos(e.target.value)}>
                    <option value="bottom-center">Bottom center</option>
                    <option value="bottom-right">Bottom right</option>
                    <option value="bottom-left">Bottom left</option>
                    <option value="top-center">Top center</option>
                    <option value="top-right">Top right</option>
                    <option value="top-left">Top left</option>
                  </select>
                </div>
                <div className="field">
                  <label>Format</label>
                  <select className="select" value={pnFormat} onChange={(e) => setPnFormat(e.target.value)}>
                    <option value="page-of">Page 1 of N</option>
                    <option value="slash">1 / N</option>
                    <option value="number">1, 2, 3</option>
                    <option value="dash">— 1 —</option>
                    <option value="roman">i, ii, iii</option>
                  </select>
                </div>
                <div className="field">
                  <label>Start number</label>
                  <input className="input" type="number" min="1" value={pnStart} onChange={(e) => setPnStart(Number(e.target.value) || 1)} />
                </div>
                <div className="field">
                  <label>Font size <span>{pnSize}pt</span></label>
                  <input type="range" className="range-slider" min="8" max="24" value={pnSize} onChange={(e) => setPnSize(Number(e.target.value))} />
                </div>
              </div>
              <label className="toggle-row" style={{ marginTop: 12 }}>
                <span>Skip cover page (page 1)</span>
                <input type="checkbox" checked={pnSkipFirst} onChange={(e) => setPnSkipFirst(e.target.checked)} />
              </label>
            </div>
          )}

          {files.length > 0 && tool.id === 'crop' && (
            <div className="panel">
              <div className="panel-title"><span>Trim Margins</span></div>
              {firstThumb && (
                <div style={{ textAlign: 'center', marginBottom: 16 }}>
                  <div className="crop-preview-box">
                    <img src={firstThumb} alt="Crop preview" />
                    <div className="crop-mask" style={{ top: 0, left: 0, right: 0, height: `${cropT}%` }} />
                    <div className="crop-mask" style={{ bottom: 0, left: 0, right: 0, height: `${cropB}%` }} />
                    <div className="crop-mask" style={{ top: `${cropT}%`, bottom: `${cropB}%`, left: 0, width: `${cropL}%` }} />
                    <div className="crop-mask" style={{ top: `${cropT}%`, bottom: `${cropB}%`, right: 0, width: `${cropR}%` }} />
                  </div>
                </div>
              )}
              <div className="controls-grid">
                <div className="field"><label>Top <span>{cropT}%</span></label><input type="range" className="range-slider" min="0" max="40" value={cropT} onChange={(e) => setCropT(Number(e.target.value))} /></div>
                <div className="field"><label>Bottom <span>{cropB}%</span></label><input type="range" className="range-slider" min="0" max="40" value={cropB} onChange={(e) => setCropB(Number(e.target.value))} /></div>
                <div className="field"><label>Left <span>{cropL}%</span></label><input type="range" className="range-slider" min="0" max="40" value={cropL} onChange={(e) => setCropL(Number(e.target.value))} /></div>
                <div className="field"><label>Right <span>{cropR}%</span></label><input type="range" className="range-slider" min="0" max="40" value={cropR} onChange={(e) => setCropR(Number(e.target.value))} /></div>
                <div className="field"><label>Pages (optional)</label><input className="input" placeholder="All pages" value={cropRange} onChange={(e) => setCropRange(e.target.value)} /></div>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'metadata' && (
            <div className="panel">
              <div className="panel-title"><span>Document Properties</span></div>
              <label className="toggle-row" style={{ marginBottom: 14 }}>
                <span>Strip all metadata completely (maximum privacy)</span>
                <input type="checkbox" checked={metaWipe} onChange={(e) => setMetaWipe(e.target.checked)} />
              </label>
              {!metaWipe && (
                <div className="controls-grid">
                  {[['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'], ['keywords', 'Keywords (comma-separated)'], ['creator', 'Creator'], ['producer', 'Producer']].map(([k, label]) => (
                    <div className="field" key={k}>
                      <label>{label}</label>
                      <input className="input" value={meta[k] || ''} onChange={(e) => setMeta((m) => ({ ...m, [k]: e.target.value }))} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {files.length > 0 && tool.id === 'protect' && (
            <div className="panel">
              <div className="panel-title"><span>128-bit Encryption &amp; Permissions</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>Password to open <span>{pwInfo.label}</span></label>
                  <input className="input" type="password" value={protectPw} onChange={(e) => setProtectPw(e.target.value)} placeholder="Enter strong password…" />
                  <div className="pw-meter"><div className="pw-meter-fill" style={{ width: `${pwInfo.pct}%`, background: pwInfo.color }} /></div>
                </div>
                <div className="field">
                  <label>Owner password (optional)</label>
                  <input className="input" type="password" value={protectOwnerPw} onChange={(e) => setProtectOwnerPw(e.target.value)} placeholder="Defaults to user password" />
                </div>
              </div>
              <div className="controls-grid" style={{ marginTop: 12 }}>
                <label className="toggle-row"><span>Allow printing</span><input type="checkbox" checked={permPrint} onChange={(e) => setPermPrint(e.target.checked)} /></label>
                <label className="toggle-row"><span>Allow copying text</span><input type="checkbox" checked={permCopy} onChange={(e) => setPermCopy(e.target.checked)} /></label>
                <label className="toggle-row"><span>Allow editing</span><input type="checkbox" checked={permModify} onChange={(e) => setPermModify(e.target.checked)} /></label>
                <label className="toggle-row"><span>Allow comments / forms</span><input type="checkbox" checked={permAnnotate} onChange={(e) => setPermAnnotate(e.target.checked)} /></label>
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'unlock' && (
            <div className="panel">
              <div className="panel-title"><span>Decrypt PDF</span></div>
              <div className="field">
                <label>Current PDF password (leave blank if only restricted)</label>
                <input className="input" type="password" value={unlockPw} onChange={(e) => setUnlockPw(e.target.value)} placeholder="Enter PDF password…" />
              </div>
            </div>
          )}

          {files.length > 0 && tool.id === 'sign' && (
            <SignWorkspace
              file={files[0]}
              placements={sigPlacements}
              setPlacements={setSigPlacements}
              onError={(m) => setError(m)}
            />
          )}

          {files.length > 0 && tool.id === 'edit' && (
            <CanvasAnnotateWorkspace
              file={files[0]}
              mode="edit"
              data={annotations}
              setData={setAnnotations}
              onError={(m) => setError(m)}
              onToast={onToast}
            />
          )}

          {files.length > 0 && tool.id === 'redact' && (
            <CanvasAnnotateWorkspace
              file={files[0]}
              mode="redact"
              data={redactions}
              setData={setRedactions}
              redactColor={redactColor}
              setRedactColor={setRedactColor}
              onError={(m) => setError(m)}
              onToast={onToast}
            />
          )}

          {files.length > 0 && tool.id === 'ai-summarize' && (
            <div className="panel">
              <div className="panel-title">
                <span>Summary Engine: {settings.aiProvider === 'offline' || !settings.aiApiKey ? 'Offline Smart NLP' : settings.aiProvider.toUpperCase()}</span>
              </div>
              <div className="controls-grid">
                <div className="field">
                  <label>Style</label>
                  <select className="select" value={aiStyle} onChange={(e) => setAiStyle(e.target.value)}>
                    <option value="concise">Concise Executive Summary</option>
                    <option value="detailed">Detailed Structured Notes</option>
                    <option value="study">Study Notes &amp; Key Quiz</option>
                  </select>
                </div>
                <div className="field">
                  <label>Key points <span>{aiBullets}</span></label>
                  <input type="range" className="range-slider" min="3" max="12" value={aiBullets} onChange={(e) => setAiBullets(Number(e.target.value))} />
                </div>
              </div>
              {(!settings.aiApiKey || settings.aiProvider === 'offline') && (
                <div className="info-banner">Runs 100% offline with zero API keys. Add your own Gemini or OpenAI key in Settings for generative LLM summaries.</div>
              )}
            </div>
          )}

          {files.length > 0 && tool.id === 'translate' && (
            <div className="panel">
              <div className="panel-title"><span>Translation Options</span></div>
              <div className="controls-grid">
                <div className="field">
                  <label>From language</label>
                  <select className="select" value={trSource} onChange={(e) => setTrSource(e.target.value)}>
                    {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>To language</label>
                  <select className="select" value={trTarget} onChange={(e) => setTrTarget(e.target.value)}>
                    {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
                  </select>
                </div>
                <div className="field">
                  <label>Export as</label>
                  <select className="select" value={trFormat} onChange={(e) => setTrFormat(e.target.value)}>
                    <option value="pdf">PDF (Unicode safe)</option>
                    <option value="docx">Word (.docx)</option>
                    <option value="txt">Plain Text (.txt)</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {error && (
            <div className="error-banner">
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
              <span>{error}</span>
            </div>
          )}

          {canRun && (
            <div className="action-bar">
              <button className="btn-primary btn-lg" onClick={runTool} disabled={processing}>
                <ToolIcon name={tool.icon} size={18} />
                Run {tool.name}
              </button>
              {files.length > 0 && !tool.multiple && (
                <button className="btn-ghost" onClick={resetAll}>Change file</button>
              )}
            </div>
          )}
        </>
      )}

      {/* ── FILE PREVIEW MODAL (tap filename / preview during edit or after processing) ── */}
      {previewTarget && (
        <FilePreviewModal
          blob={previewTarget.blob}
          filename={previewTarget.filename}
          mimeType={previewTarget.mimeType}
          onClose={() => setPreviewTarget(null)}
          onToast={onToast}
        />
      )}

      {/* ── ONE-BY-ONE SWIPE STUDIO (crop, 4-corner tilt, rotate, modes, views, merge) ── */}
      {studioOpen && studioItems.length > 0 && (
        <PageStudioModal
          items={studioItems}
          setItems={setStudioItems}
          initialIndex={studioInitIdx}
          title={tool.id === 'merge' ? 'Merge Studio · One-by-One' : `${tool.name} Studio`}
          saveLabel={tool.id === 'merge' ? 'Merge PDF' : 'Save PDF'}
          onClose={() => setStudioOpen(false)}
          onSaveAndMerge={() => runStudioExport(studioItems)}
          onToast={onToast}
        />
      )}
    </div>
  );
}
