import { expect, test } from '@playwright/test'
import { launchWorkspaceBrowser, openWorkspace } from '../scripts/open-workspace.mjs'
import { inspectPanel } from './native-panel.mjs'

test('the native panel renders a review of the selected real Python output', async () => {
  const context = await launchWorkspaceBrowser()
  try {
    const panel = await inspectPanel(await openWorkspace(context))
    await expect.poll(() => panel.read('!!document.querySelector(".cm-content")')).toBe(true)
    await panel.click('Connect backend for AI chat')
    await panel.fill('input[type=password]', 'browser-test-only')
    await panel.click('Connect')
    await expect.poll(() => panel.read('document.querySelector(".connection").textContent')).toBe('Connected')
    await panel.fill('.cm-content', 'print(int(input()) * 2)')
    await panel.fill('textarea[aria-label=Input]', '7')
    await panel.click('Run')
    await expect.poll(() => panel.read('document.querySelector(".result pre[aria-label]")?.textContent')).toBe('14\n')
    await panel.click('Explain this run')
    await expect.poll(() => panel.read('document.querySelector("article .explanation h2")?.textContent')).toBe('Explanation')
    await expect.poll(() => panel.read('document.querySelector("article .explanation .md")?.textContent')).toContain('14')
    expect(context.pages().map(page => page.url())).toEqual(['about:blank'])
  } finally {
    await context.close()
  }
})
