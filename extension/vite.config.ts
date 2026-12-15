import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import standalone from 'ajv/dist/standalone/index.js'

// The CodePilot server the extension talks to by default (testers can change it in Settings).
// Build for the hosted server with:  CODEPILOT_API=https://<name>.onrender.com npm run build
const api = process.env.CODEPILOT_API || 'http://127.0.0.1:8765'

export default defineConfig({
  base: './',
  define: { __CODEPILOT_API__: JSON.stringify(api) },
  plugins: [{
    name: 'codepilot-protocol',
    resolveId(id) { if (id === 'virtual:protocol') return '\0codepilot-protocol' },
    load(id) {
      if (id !== '\0codepilot-protocol') return
      const ajv = new Ajv({strict:false,code:{source:true,esm:true}})
      const schema = JSON.parse(readFileSync('../contracts/events.v1.json','utf8'))
      return standalone(ajv,ajv.compile(schema)).replaceAll('require("ajv/dist/runtime/ucs2length").default','(s => Array.from(s).length)')
    }
  }],
  build: { target: 'es2022', rollupOptions: {
    input: { panel: resolve('panel.html'), planner: resolve('planner.html'), background: resolve('src/background.ts'), sandbox: resolve('sandbox.html') },
    output: { entryFileNames: '[name].js' }
  } }
})
