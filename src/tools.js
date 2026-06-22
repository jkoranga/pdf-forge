export const TOOLS = [
  // Organize
  { id: 'merge', name: 'Merge PDF', desc: 'Combine multiple PDFs into one document in seconds.', icon: '🔗', color: '#7c6af7', bg: 'rgba(124,106,247,0.12)', category: 'organize', accepts: '.pdf', multiple: true },
  { id: 'split', name: 'Split PDF', desc: 'Separate pages or extract a page range from any PDF.', icon: '✂️', color: '#4090ff', bg: 'rgba(64,144,255,0.12)', category: 'organize', accepts: '.pdf', multiple: false },
  { id: 'remove-pages', name: 'Remove Pages', desc: 'Delete specific pages from a PDF with ease.', icon: '🗑️', color: '#ff4f6a', bg: 'rgba(255,79,106,0.12)', category: 'organize', accepts: '.pdf', multiple: false },
  { id: 'extract', name: 'Extract Pages', desc: 'Pull out selected pages into a brand new PDF file.', icon: '📤', color: '#f0a050', bg: 'rgba(240,160,80,0.12)', category: 'organize', accepts: '.pdf', multiple: false },
  { id: 'rotate', name: 'Rotate PDF', desc: 'Rotate all or individual pages to the correct orientation.', icon: '🔄', color: '#00d4a0', bg: 'rgba(0,212,160,0.12)', category: 'organize', accepts: '.pdf', multiple: false },
  { id: 'reorder', name: 'Organize PDF', desc: 'Drag and reorder pages to build your perfect document.', icon: '📋', color: '#c070ff', bg: 'rgba(192,112,255,0.12)', category: 'organize', accepts: '.pdf', multiple: false },

  // Optimize
  { id: 'compress', name: 'Compress PDF', desc: 'Shrink file size without visible quality loss.', icon: '🗜️', color: '#7c6af7', bg: 'rgba(124,106,247,0.12)', category: 'optimize', accepts: '.pdf', multiple: false },
  { id: 'repair', name: 'Repair PDF', desc: 'Restore corrupted or broken PDF files automatically.', icon: '🔧', color: '#f0a050', bg: 'rgba(240,160,80,0.12)', category: 'optimize', accepts: '.pdf', multiple: false },
  { id: 'ocr', name: 'OCR PDF', desc: 'Make scanned documents searchable and selectable text.', icon: '🔍', color: '#4090ff', bg: 'rgba(64,144,255,0.12)', category: 'optimize', accepts: '.pdf', multiple: false },

  // Convert to PDF
  { id: 'jpg-to-pdf', name: 'JPG to PDF', desc: 'Turn images into PDF files — one or a whole batch.', icon: '🖼️', color: '#ff4f6a', bg: 'rgba(255,79,106,0.12)', category: 'convert-to', accepts: '.jpg,.jpeg,.png,.webp', multiple: true },
  { id: 'word-to-pdf', name: 'Word to PDF', desc: 'Convert DOCX to PDF while preserving all formatting.', icon: '📝', color: '#4090ff', bg: 'rgba(64,144,255,0.12)', category: 'convert-to', accepts: '.doc,.docx', multiple: false },
  { id: 'ppt-to-pdf', name: 'PowerPoint to PDF', desc: 'Save any presentation as a high-quality PDF.', icon: '📊', color: '#f0a050', bg: 'rgba(240,160,80,0.12)', category: 'convert-to', accepts: '.ppt,.pptx', multiple: false },
  { id: 'excel-to-pdf', name: 'Excel to PDF', desc: 'Export spreadsheets to shareable PDF documents.', icon: '📈', color: '#00d4a0', bg: 'rgba(0,212,160,0.12)', category: 'convert-to', accepts: '.xls,.xlsx', multiple: false },
  { id: 'html-to-pdf', name: 'HTML to PDF', desc: 'Capture any webpage or HTML file as a PDF.', icon: '🌐', color: '#c070ff', bg: 'rgba(192,112,255,0.12)', category: 'convert-to', accepts: '.html,.htm', multiple: false },

  // Convert from PDF
  { id: 'pdf-to-jpg', name: 'PDF to JPG', desc: 'Extract every page as a high-res JPG image.', icon: '🖼️', color: '#7c6af7', bg: 'rgba(124,106,247,0.12)', category: 'convert-from', accepts: '.pdf', multiple: false },
  { id: 'pdf-to-word', name: 'PDF to Word', desc: 'Convert PDF back to editable DOCX documents.', icon: '📝', color: '#4090ff', bg: 'rgba(64,144,255,0.12)', category: 'convert-from', accepts: '.pdf', multiple: false },
  { id: 'pdf-to-ppt', name: 'PDF to PowerPoint', desc: 'Turn PDF slides back into editable presentations.', icon: '📊', color: '#f0a050', bg: 'rgba(240,160,80,0.12)', category: 'convert-from', accepts: '.pdf', multiple: false },
  { id: 'pdf-to-excel', name: 'PDF to Excel', desc: 'Extract tables from PDFs into editable spreadsheets.', icon: '📈', color: '#00d4a0', bg: 'rgba(0,212,160,0.12)', category: 'convert-from', accepts: '.pdf', multiple: false },

  // Edit
  { id: 'watermark', name: 'Add Watermark', desc: 'Stamp text or image watermarks on your PDFs.', icon: '💧', color: '#4090ff', bg: 'rgba(64,144,255,0.12)', category: 'edit', accepts: '.pdf', multiple: false },
  { id: 'page-numbers', name: 'Add Page Numbers', desc: 'Insert page numbers in any corner or position.', icon: '#️⃣', color: '#c070ff', bg: 'rgba(192,112,255,0.12)', category: 'edit', accepts: '.pdf', multiple: false },
  { id: 'crop', name: 'Crop PDF', desc: 'Trim margins and crop pages to any dimension.', icon: '✂️', color: '#7c6af7', bg: 'rgba(124,106,247,0.12)', category: 'edit', accepts: '.pdf', multiple: false },
  { id: 'edit', name: 'Edit PDF', desc: 'Add text, shapes, highlights and annotations.', icon: '✏️', color: '#f0a050', bg: 'rgba(240,160,80,0.12)', category: 'edit', accepts: '.pdf', multiple: false },

  // Security
  { id: 'unlock', name: 'Unlock PDF', desc: 'Remove password protection from any PDF file.', icon: '🔓', color: '#00d4a0', bg: 'rgba(0,212,160,0.12)', category: 'security', accepts: '.pdf', multiple: false },
  { id: 'protect', name: 'Protect PDF', desc: 'Encrypt PDFs and set a secure password.', icon: '🔒', color: '#ff4f6a', bg: 'rgba(255,79,106,0.12)', category: 'security', accepts: '.pdf', multiple: false },
  { id: 'sign', name: 'Sign PDF', desc: 'Draw, type, or upload your signature on PDFs.', icon: '✍️', color: '#7c6af7', bg: 'rgba(124,106,247,0.12)', category: 'security', accepts: '.pdf', multiple: false },
  { id: 'redact', name: 'Redact PDF', desc: 'Permanently black out sensitive text or images.', icon: '⬛', color: '#4090ff', bg: 'rgba(64,144,255,0.12)', category: 'security', accepts: '.pdf', multiple: false },

  // AI
  { id: 'ai-summarize', name: 'AI Summarize', desc: 'Get a smart summary of any PDF using AI.', icon: '🤖', color: '#c070ff', bg: 'rgba(192,112,255,0.12)', category: 'ai', accepts: '.pdf', multiple: false },
  { id: 'translate', name: 'Translate PDF', desc: 'Translate your PDF into 30+ languages instantly.', icon: '🌍', color: '#00d4a0', bg: 'rgba(0,212,160,0.12)', category: 'ai', accepts: '.pdf', multiple: false },
];

export const CATEGORIES = [
  { id: 'all', label: 'All Tools' },
  { id: 'organize', label: 'Organize' },
  { id: 'optimize', label: 'Optimize' },
  { id: 'convert-to', label: 'To PDF' },
  { id: 'convert-from', label: 'From PDF' },
  { id: 'edit', label: 'Edit' },
  { id: 'security', label: 'Security' },
  { id: 'ai', label: '✨ AI' },
];
