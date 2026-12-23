import { extractStructuredPages } from './pdfjs.js';
import { htmlStringToPdfBytes } from './officeOps.js';
import { Document as DocxDocument, Packer, Paragraph, TextRun } from 'docx';
import { baseName } from '../utils/platform.js';

const STOP_WORDS = new Set([
  'the','be','to','of','and','a','in','that','have','i','it','for','not','on','with','he','as','you','do','at',
  'this','but','his','by','from','they','we','say','her','she','or','an','will','my','one','all','would','there',
  'their','what','so','up','out','if','about','who','get','which','go','me','when','make','can','like','time','no',
  'just','him','know','take','people','into','year','your','good','some','could','them','see','other','than','then',
  'now','look','only','come','its','over','think','also','back','after','use','two','how','our','work','first','well',
  'way','even','new','want','because','any','these','give','day','most','us','is','are','was','were','been','being',
  'has','had','may','might','must','should','shall','very','more','such','both','each','few','many','much','own','same',
]);

export const LANGUAGES = [
  { code: 'es', name: 'Spanish' },
  { code: 'hi', name: 'Hindi (हिन्दी)' },
  { code: 'fr', name: 'French' },
  { code: 'de', name: 'German' },
  { code: 'pt', name: 'Portuguese' },
  { code: 'it', name: 'Italian' },
  { code: 'ru', name: 'Russian' },
  { code: 'zh-CN', name: 'Chinese (Simplified)' },
  { code: 'ja', name: 'Japanese' },
  { code: 'ko', name: 'Korean' },
  { code: 'ar', name: 'Arabic' },
  { code: 'bn', name: 'Bengali (বাংলা)' },
  { code: 'ta', name: 'Tamil (தமிழ்)' },
  { code: 'te', name: 'Telugu (తెలుగు)' },
  { code: 'mr', name: 'Marathi (मराठी)' },
  { code: 'gu', name: 'Gujarati (ગુજરાતી)' },
  { code: 'pa', name: 'Punjabi (ਪੰਜਾਬੀ)' },
  { code: 'ur', name: 'Urdu (اردو)' },
  { code: 'nl', name: 'Dutch' },
  { code: 'pl', name: 'Polish' },
  { code: 'tr', name: 'Turkish' },
  { code: 'vi', name: 'Vietnamese' },
  { code: 'th', name: 'Thai' },
  { code: 'id', name: 'Indonesian' },
  { code: 'sv', name: 'Swedish' },
  { code: 'no', name: 'Norwegian' },
  { code: 'da', name: 'Danish' },
  { code: 'fi', name: 'Finnish' },
  { code: 'el', name: 'Greek' },
  { code: 'uk', name: 'Ukrainian' },
  { code: 'en', name: 'English' },
];

// ── LOCAL EXTRACTIVE AI SUMMARIZER (100% OFFLINE) ─────────────────────────────
export function extractiveSummarize(rawText, { maxBullets = 6 } = {}) {
  const clean = (rawText || '').replace(/\s+/g, ' ').trim();
  const words = clean.split(' ').filter(Boolean);
  const readingMins = Math.max(1, Math.ceil(words.length / 220));

  if (words.length < 20) {
    return {
      mode: 'offline',
      overview: clean || 'No embedded text found in this PDF. Try OCR PDF first if it is a scanned document.',
      bullets: clean ? [clean] : [],
      keywords: [],
      stats: { words: words.length, readingMins, sentences: clean ? 1 : 0 },
    };
  }

  // Split into sentences
  const sentences = clean
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 28 && s.length <= 360);

  if (!sentences.length) {
    return {
      mode: 'offline',
      overview: clean.slice(0, 320),
      bullets: [clean.slice(0, 220)],
      keywords: [],
      stats: { words: words.length, readingMins, sentences: 1 },
    };
  }

  // Term frequency
  const freq = new Map();
  for (const w of words) {
    const token = w.toLowerCase().replace(/[^a-z0-9-]/g, '');
    if (token.length < 3 || STOP_WORDS.has(token) || /^\d+$/.test(token)) continue;
    freq.set(token, (freq.get(token) || 0) + 1);
  }

  const maxFreq = Math.max(1, ...freq.values());
  const keywords = Array.from(freq.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([k]) => k);

  // Score sentences by keyword density + position boost + moderate length
  const scored = sentences.map((s, idx) => {
    const sTokens = s.toLowerCase().split(/\W+/).filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
    const kwScore = sTokens.reduce((sum, t) => sum + (freq.get(t) || 0) / maxFreq, 0) / Math.max(4, Math.sqrt(sTokens.length));
    const posBoost = idx === 0 ? 0.35 : idx < 3 ? 0.18 : idx > sentences.length - 3 ? 0.1 : 0;
    const lenPenalty = s.length > 260 ? -0.15 : 0;
    const numBoost = /\d+%|\$\d+|\d{4}/.test(s) ? 0.12 : 0;
    return { s, idx, score: kwScore + posBoost + lenPenalty + numBoost };
  });

  const top = [...scored]
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.min(maxBullets, sentences.length))
    .sort((a, b) => a.idx - b.idx);

  const overview = top.slice(0, 2).map((t) => t.s).join(' ');
  const bullets = top.map((t) => t.s);

  return {
    mode: 'offline',
    overview,
    bullets,
    keywords,
    stats: { words: words.length, readingMins, sentences: sentences.length },
  };
}

async function callExternalLLM({ provider, apiKey, prompt }) {
  if (provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }] }),
    });
    if (!res.ok) throw new Error(`Gemini API error (${res.status})`);
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  if (provider === 'openai') {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model: 'gpt-4o-mini',
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API error (${res.status})`);
    const data = await res.json();
    return data?.choices?.[0]?.message?.content || '';
  }

  throw new Error('Unsupported AI provider');
}

export async function summarizePdf(file, {
  style = 'concise',
  maxBullets = 6,
  aiProvider = 'offline',
  aiApiKey = '',
  onProgress,
} = {}) {
  const pages = await extractStructuredPages(file, { onProgress: (p) => onProgress?.(Math.round(p * 0.6)) });
  const fullText = pages.map((p) => p.text).join('\n\n').trim();
  const local = extractiveSummarize(fullText, { maxBullets });

  let markdown = `# Summary: ${baseName(file.name)}\n\n## Overview\n${local.overview}\n\n## Key Points\n${local.bullets.map((b) => `- ${b}`).join('\n')}\n\n## Keywords\n${local.keywords.join(', ')}\n`;
  let finalResult = { ...local, pageCount: pages.length, markdown };

  if (aiProvider !== 'offline' && aiApiKey.trim() && fullText.length > 30) {
    try {
      onProgress?.(75);
      const styleMap = {
        concise: 'Write a crisp executive overview followed by 5-7 key bullet points and action items.',
        detailed: 'Write a structured detailed summary with sections, key facts/numbers, and takeaways.',
        study: 'Create study notes with main concepts, definitions, and 5 quick quiz questions.',
      };
      const llmText = await callExternalLLM({
        provider: aiProvider,
        apiKey: aiApiKey.trim(),
        prompt: `${styleMap[style] || styleMap.concise}\n\nDocument (${pages.length} pages):\n${fullText.slice(0, 24000)}`,
      });
      if (llmText) {
        finalResult = {
          mode: aiProvider,
          overview: llmText,
          bullets: local.bullets,
          keywords: local.keywords,
          stats: local.stats,
          pageCount: pages.length,
          markdown: llmText,
        };
      }
    } catch (err) {
      finalResult.warning = `AI API unavailable (${err.message}) — showing instant offline summary instead.`;
    }
  }

  onProgress?.(100);
  return {
    blob: new Blob([finalResult.markdown], { type: 'text/markdown;charset=utf-8' }),
    filename: `${baseName(file.name)}_summary.md`,
    mimeType: 'text/markdown',
    aiSummary: finalResult,
    textPreview: finalResult.markdown,
    summary: `Summarized ${pages.length} page(s) (${local.stats.words} words, ~${local.stats.readingMins} min read).`,
  };
}

// ── TRANSLATE PDF ─────────────────────────────────────────────────────────────
async function translateChunkMyMemory(text, sourceLang, targetLang) {
  const pair = `${sourceLang === 'auto' ? 'en' : sourceLang}|${targetLang}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Translation service returned ${res.status}`);
  const data = await res.json();
  if (data?.responseData?.translatedText) {
    return data.responseData.translatedText;
  }
  throw new Error('Empty translation response');
}

function splitIntoChunks(text, maxLen = 420) {
  const parts = [];
  const paragraphs = text.split(/\n+/);
  let cur = '';
  for (const para of paragraphs) {
    if ((cur + '\n' + para).length > maxLen) {
      if (cur.trim()) parts.push(cur.trim());
      if (para.length > maxLen) {
        const sents = para.split(/(?<=[.!?])\s+/);
        let sc = '';
        for (const s of sents) {
          if ((sc + ' ' + s).length > maxLen) {
            if (sc.trim()) parts.push(sc.trim());
            sc = s.slice(0, maxLen);
          } else {
            sc = sc ? `${sc} ${s}` : s;
          }
        }
        if (sc.trim()) parts.push(sc.trim());
        cur = '';
      } else {
        cur = para;
      }
    } else {
      cur = cur ? `${cur}\n${para}` : para;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

export async function translatePdf(file, {
  sourceLang = 'en',
  targetLang = 'hi',
  outputFormat = 'pdf',
  aiProvider = 'offline',
  aiApiKey = '',
  onProgress,
  onStatus,
} = {}) {
  const pages = await extractStructuredPages(file, { onProgress: (p) => onProgress?.(Math.round(p * 0.25)) });
  const rawText = pages.map((p) => p.text).join('\n\n').trim();
  if (!rawText) throw new Error('No embedded text found in this PDF. Run OCR PDF first for scanned documents.');

  const langLabel = LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang;
  let translated;

  if (aiProvider !== 'offline' && aiApiKey.trim()) {
    onStatus?.(`Translating via ${aiProvider.toUpperCase()}…`);
    translated = await callExternalLLM({
      provider: aiProvider,
      apiKey: aiApiKey.trim(),
      prompt: `Translate the following document accurately into ${langLabel}, preserving paragraph structure:\n\n${rawText.slice(0, 18000)}`,
    });
    onProgress?.(80);
  } else {
    const chunks = splitIntoChunks(rawText.slice(0, 12000), 400);
    const outChunks = [];
    for (let i = 0; i < chunks.length; i++) {
      onStatus?.(`Translating section ${i + 1} of ${chunks.length} to ${langLabel}…`);
      const t = await translateChunkMyMemory(chunks[i], sourceLang, targetLang);
      outChunks.push(t);
      onProgress?.(25 + Math.round(((i + 1) / chunks.length) * 55));
    }
    translated = outChunks.join('\n\n');
  }

  const stem = `${baseName(file.name)}_${targetLang}`;
  if (outputFormat === 'txt') {
    onProgress?.(100);
    return {
      blob: new Blob([translated], { type: 'text/plain;charset=utf-8' }),
      filename: `${stem}.txt`,
      mimeType: 'text/plain',
      textPreview: translated,
      translationSource: rawText.slice(0, 3000),
      summary: `Translated into ${langLabel} (${translated.length} characters).`,
    };
  }

  if (outputFormat === 'docx') {
    const doc = new DocxDocument({
      sections: [
        {
          children: translated.split(/\n+/).map((line) => new Paragraph({ children: [new TextRun(line)] })),
        },
      ],
    });
    const blob = await Packer.toBlob(doc);
    onProgress?.(100);
    return {
      blob,
      filename: `${stem}.docx`,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      textPreview: translated,
      translationSource: rawText.slice(0, 3000),
      summary: `Translated into ${langLabel} and exported as Word (.docx).`,
    };
  }

  // Default: PDF (uses HTML renderer so Unicode / Hindi / Arabic / CJK glyphs render cleanly!)
  const safeHtml = `<h1>${baseName(file.name)} (${langLabel})</h1>` +
    translated
      .split(/\n{2,}/)
      .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</p>`)
      .join('');
  const pdfBytes = await htmlStringToPdfBytes(safeHtml, { onProgress });
  onProgress?.(100);
  return {
    blob: new Blob([pdfBytes], { type: 'application/pdf' }),
    filename: `${stem}.pdf`,
    mimeType: 'application/pdf',
    textPreview: translated,
    translationSource: rawText.slice(0, 3000),
    summary: `Translated into ${langLabel} and exported as PDF.`,
  };
}

// ── COMPARE TWO PDFS ──────────────────────────────────────────────────────────
export async function comparePdfs(fileA, fileB, { onProgress } = {}) {
  const pagesA = await extractStructuredPages(fileA, { onProgress: (p) => onProgress?.(Math.round(p * 0.45)) });
  const pagesB = await extractStructuredPages(fileB, { onProgress: (p) => onProgress?.(45 + Math.round(p * 0.45)) });

  const linesA = pagesA.flatMap((p) => p.lines);
  const linesB = pagesB.flatMap((p) => p.lines);

  const setA = new Set(linesA);
  const setB = new Set(linesB);

  const removed = linesA.filter((l) => !setB.has(l));
  const added = linesB.filter((l) => !setA.has(l));
  const unchanged = linesA.filter((l) => setB.has(l));

  const totalUnique = new Set([...linesA, ...linesB]).size || 1;
  const similarity = Math.round((new Set(unchanged).size / totalUnique) * 100);

  const report = [
    `# PDF Comparison Report`,
    `- **File A:** ${fileA.name} (${pagesA.length} pages, ${linesA.length} lines)`,
    `- **File B:** ${fileB.name} (${pagesB.length} pages, ${linesB.length} lines)`,
    `- **Similarity:** ${similarity}%`,
    `- **Added lines:** ${added.length}`,
    `- **Removed lines:** ${removed.length}`,
    '',
    `## Added in ${fileB.name}`,
    ...added.map((l) => `+ ${l}`),
    '',
    `## Removed from ${fileA.name}`,
    ...removed.map((l) => `- ${l}`),
  ].join('\n');

  onProgress?.(100);
  return {
    blob: new Blob([report], { type: 'text/markdown;charset=utf-8' }),
    filename: `compare_${baseName(fileA.name)}_vs_${baseName(fileB.name)}.md`,
    mimeType: 'text/markdown',
    diffResult: {
      similarity,
      pagesA: pagesA.length,
      pagesB: pagesB.length,
      sizeA: fileA.size,
      sizeB: fileB.size,
      added: added.slice(0, 120),
      removed: removed.slice(0, 120),
      addedCount: added.length,
      removedCount: removed.length,
      unchangedCount: unchanged.length,
    },
    textPreview: report,
    summary: `Similarity: ${similarity}% — ${added.length} added, ${removed.length} removed line(s).`,
  };
}
