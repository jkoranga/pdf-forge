import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  build: {
    target: ['es2020', 'chrome90', 'safari14'],
    chunkSizeWarningLimit: 2000,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (id.includes('pdfjs-dist')) return 'pdf-render'
          if (id.includes('pdf-lib') || id.includes('@pdfsmaller') || id.includes('jszip')) return 'pdf-core'
          if (id.includes('docx') || id.includes('pptxgenjs') || id.includes('xlsx') || id.includes('mammoth')) return 'office'
          if (id.includes('tesseract')) return 'ocr'
          return undefined
        },
      },
    },
  },
  optimizeDeps: {
    include: ['pdf-lib', 'pdfjs-dist', 'jszip'],
  },
})
