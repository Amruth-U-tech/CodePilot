import { expect, test } from '@playwright/test'
import { mkdir, writeFile } from 'node:fs/promises'
import { launchWorkspaceBrowser, openWorkspace } from '../scripts/open-workspace.mjs'
import { inspectPanel } from './native-panel.mjs'

// Complete learner workflow in the real toolbar-opened side panel:
// Generate -> Run -> Output -> Explain -> Correct -> Rerun -> Edit -> Run -> Explain.
// Inference is the deterministic fixture API; Python is real Pyodide in the sandbox.
const shots = '../output/playwright/workflow'
test('native side panel completes generate, run, explain, correct, rerun and edit', async () => {
  test.setTimeout(420000)
  await mkdir(shots, { recursive: true })
  const context = await launchWorkspaceBrowser()
  try {
    const panel = await inspectPanel(await openWorkspace(context))
    const shot = async (name: string, focus: string) => {
      await panel.read(`document.querySelector(${JSON.stringify(focus)}).scrollIntoView({block:'center'})`)
      await writeFile(`${shots}/${name}.png`, await panel.screenshot())
    }
    const card = 'article section.turn:nth-child(2)'
    const read = (expression: string) => panel.read(expression)
    const status = () => read(`document.querySelector("${card} .resulthead [role=status]")?.textContent`)
    const stdout = () => read(`document.querySelector("${card} pre[aria-label='Standard output']")?.textContent`)
    const runs = () => read(`[...document.querySelectorAll("${card} select[aria-label='Run history'] option")].map(o=>o.textContent)`)

    await expect.poll(() => read('!!document.querySelector(".cm-content")')).toBe(true)
    await panel.click('Connect backend for AI chat')
    await panel.fill('input[type=password]', 'browser-test-only')
    await panel.click('Connect')
    await expect.poll(() => read('document.querySelector(".connection").textContent')).toBe('Connected')

    // Generate
    await panel.fill('#ask', 'Generate a failure example I can study')
    await panel.click('Send')
    await expect.poll(() => read(`document.querySelector("${card} .cm-content")?.textContent`)).toBe('print(4 / 0)')
    expect(await read(`document.querySelector("${card} .answer").textContent`)).toBe('Inspect this example and run it.')
    expect(await status()).toBe('Ready')
    await shot('01-generated', `${card} .workspace`)

    // Run -> Output (real traceback)
    await panel.click('Run', card)
    await expect.poll(status, { timeout: 90000 }).toBe('python_error')
    const traceback = await read(`document.querySelector("${card} pre.err").textContent`)
    expect(traceback).toMatch(/^Traceback \(most recent call last\):\n {2}File "solution\.py", line 1/)
    expect(traceback).toContain('ZeroDivisionError')
    expect(traceback).not.toContain('_pyodide')
    await shot('02-run-error', `${card} .result`)

    // Explain -> the assistant receives the observed result and proposes one repair
    await panel.click('Explain this run', card)
    await expect.poll(() => read(`document.querySelector("${card} .explanation .md")?.textContent ?? ""`)).toContain('python_error')
    await expect.poll(() => read(`!!document.querySelector("${card} aside")`)).toBe(true)
    expect(await read(`[...document.querySelectorAll("${card} .answer .md p")].map(p => p.textContent)`))
      .toEqual(['Inspect this example and run it.', 'This revision fixes the division.'])
    await shot('03-explained-with-proposal', `${card} aside`)

    // Correct -> apply the proposed revision, then Rerun
    await panel.click('Apply revision', card)
    await expect.poll(() => read(`document.querySelector("${card} .cm-content").textContent`)).toBe('print(4 / 2)')
    await panel.click('Run', card)
    await expect.poll(status, { timeout: 90000 }).toBe('completed')
    expect(await stdout()).toBe('2.0\n')
    await panel.click('Explain this run', card)
    await expect.poll(() => read(`document.querySelector("${card} .explanation .md").textContent`)).toContain('2.0')
    await shot('04-corrected-rerun', `${card} .result`)

    // Edit -> Run with stdin -> Explain the learner's own revision
    await panel.fill(`${card} .cm-content`, 'value = int(input())\nprint(value / 2)')
    await panel.fill(`${card} textarea[aria-label=Input]`, '9')
    await panel.click('Run', card)
    await expect.poll(stdout, { timeout: 90000 }).toBe('4.5\n')
    expect(await status()).toBe('completed')
    const history = await runs()
    expect(history).toHaveLength(3)
    expect(history.map((label: string) => label.split(' · ')[1])).toEqual(['revision 1', 'revision 2', 'revision 3'])
    await panel.click('Explain this run', card)
    await expect.poll(() => read('document.querySelectorAll("article section.turn").length')).toBe(3)
    await expect.poll(() => read('document.querySelector("article section.turn:nth-child(3) .explanation .md")?.textContent ?? ""')).toContain('4.5')
    await shot('05-edited-run-explained', 'article section.turn:nth-child(3)')
    expect(context.pages().map(page => page.url())).toEqual(['about:blank'])
  } finally {
    await context.close()
  }
})
