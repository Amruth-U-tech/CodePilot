// Renders the extension icon (one SVG) to the PNG sizes Chrome uses. Run: node scripts/make-icons.mjs
import {chromium} from '@playwright/test'
import {mkdir} from 'node:fs/promises'
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2a7a58"/><stop offset="1" stop-color="#173f37"/></linearGradient></defs>
  <rect x="4" y="4" width="120" height="120" rx="28" fill="url(#g)"/>
  <path d="M30 90 L54 64 L71 79 L98 46" fill="none" stroke="#cee9ae" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M79 42 H101 V64" fill="none" stroke="#cee9ae" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="30" cy="90" r="9.5" fill="#ffffff"/>
</svg>`
await mkdir('public/icons', {recursive: true})
const browser = await chromium.launch()
try {
  const page = await browser.newPage()
  for (const size of [16, 32, 48, 128]) {
    await page.setViewportSize({width: size, height: size})
    await page.setContent(`<body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</div></body>`)
    await page.locator('div').screenshot({path: `public/icons/icon-${size}.png`, omitBackground: true})
  }
} finally { await browser.close() }
console.log('icons written to public/icons')
