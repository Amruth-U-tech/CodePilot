import { defineConfig } from 'vite'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import Ajv from 'ajv'
import standalone from 'ajv/dist/standalone/index.js'

export default defineConfig({
  base: './',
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
    input: { panel: resolve('panel.html'), background: resolve('src/background.ts'), sandbox: resolve('sandbox.html') },
    output: { entryFileNames: '[name].js' }
  } }
})
