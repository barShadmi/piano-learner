import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

// The pdf.js data files (decoders for scanned pictures, standard fonts, character maps) are copied to
// out/renderer/pdfjs/<folder>/ with their own names, because pdf.js asks for them by name. The dev server
// serves the same paths. Same origin only: nothing comes from the network.
const PDFJS_FOLDERS = ['wasm', 'standard_fonts', 'cmaps']
const pdfjsRoot = resolve(__dirname, 'node_modules/pdfjs-dist')
function pdfjsData(): Plugin {
  return {
    name: 'pdfjs-data',
    generateBundle() {
      for (const folder of PDFJS_FOLDERS) {
        for (const name of readdirSync(resolve(pdfjsRoot, folder))) {
          this.emitFile({
            type: 'asset',
            fileName: `pdfjs/${folder}/${name}`,
            source: readFileSync(resolve(pdfjsRoot, folder, name))
          })
        }
      }
    },
    configureServer(server) {
      server.middlewares.use('/pdfjs', (req, res, next) => {
        const match = /^\/(wasm|standard_fonts|cmaps)\/([\w.-]+)$/.exec((req.url ?? '').split('?')[0])
        if (!match) return next()
        try {
          res.end(readFileSync(resolve(pdfjsRoot, match[1], match[2])))
        } catch {
          next()
        }
      })
    }
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      rollupOptions: {
        // Two main entries: the app, and the import worker (out/main/importWorker.js).
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          importWorker: resolve(__dirname, 'src/main/import/importWorker.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    plugins: [react(), pdfjsData()]
  }
})
