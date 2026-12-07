import { chromium } from 'playwright'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'

const dist = fileURLToPath(new URL('../dist/', import.meta.url))

// Use an isolated profile and Chrome's private debugging pipe. The learner's
// everyday browser and the production extension need neither debugging flag.
export function launchWorkspaceBrowser(headless = false) {
  return chromium.launchPersistentContext('', {
    // Google Chrome locally; CI sets CODEPILOT_BROWSER_CHANNEL=chromium (Playwright's bundled build).
    channel: process.env.CODEPILOT_BROWSER_CHANNEL || 'chrome',
    executablePath: process.env.CODEPILOT_CHROME_PATH || undefined,
    headless,
    viewport: null,
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging', '--window-size=1200,900'],
  })
}

export async function openWorkspace(context) {
  const browser = await context.browser().newBrowserCDPSession()
  const { id } = await browser.send('Extensions.loadUnpacked', { path: dist })
  const worker = context.serviceWorkers().find(w => w.url().startsWith('chrome-extension://' + id))
    ?? await context.waitForEvent('serviceworker', w => w.url().startsWith('chrome-extension://' + id))
  const ready = Date.now() + 10000
  while (!(await worker.evaluate(() => globalThis.chrome?.action?.onClicked.hasListeners()))) {
    if (Date.now() >= ready) throw Error('CodePilot did not register its toolbar action.')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  const tabs = await browser.send('Target.getTargets', { filter: [{ type: 'tab' }, { exclude: true }] })
  const active = tabs.targetInfos.filter(t => t.embedderData?.tabActive)
  if (active.length !== 1) throw Error('Expected one active tab in the dedicated Chrome window.')
  await browser.send('Extensions.triggerAction', { id, targetId: active[0].targetId })
  const url = 'chrome-extension://' + id + '/panel.html'
  const deadline = Date.now() + 15000
  while (Date.now() < deadline) {
    const panels = await worker.evaluate(() => chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }))
    const { targetInfos } = await browser.send('Target.getTargets')
    const panel = targetInfos.find(t => t.type === 'page' && t.url === url)
    if (panel && panels.some(p => p.documentUrl === url)) return { browser, panel, worker, url }
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw Error('The toolbar action did not open the registered CodePilot side panel.')
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const context = await launchWorkspaceBrowser()
  try {
    const { url } = await openWorkspace(context)
    console.log('CodePilot is open in the Chrome side panel:', url)
    await new Promise(done => context.once('close', done))
  } finally {
    await context.close()
  }
}
