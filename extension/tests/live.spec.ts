import {expect} from '@playwright/test'
import {existsSync} from 'node:fs'
import {test} from './browser'
test('real hosted model produces editable Python that runs and explains observed output',async({panel})=>{
  if(existsSync('../.env'))process.loadEnvFile('../.env')
  expect(Boolean(process.env.HF_TOKEN),'Set HF_TOKEN in the backend environment or local .env').toBe(true)
  const secret=process.env.CODEPILOT_PAIRING_SECRET
  expect(Boolean(secret),'Set the backend pairing secret').toBe(true)
  await panel.getByRole('button',{name:'Connect backend for AI chat'}).click()
  await panel.getByLabel('Backend pairing code').fill(secret!)
  await panel.getByRole('button',{name:'Connect',exact:true}).click()
  await expect(panel.getByRole('button',{name:'Connected',exact:true})).toBeVisible()
  await panel.getByLabel('Message',{exact:true}).fill('Write runnable Python that prints the sum of 19 and 23. Only print the numeric answer.')
  await panel.getByRole('button',{name:'Send',exact:true}).click()
  const c=panel.locator('.workspace').nth(1)
  await expect(c.getByLabel('Source',{exact:true})).toBeVisible({timeout:60000})
  await c.getByRole('button',{name:'Run',exact:true}).click()
  await expect(c.getByLabel('Standard output')).toHaveText('42')
  await c.getByRole('button',{name:'Explain this run'}).click()
  await expect(panel.locator('.explanation')).toContainText('42',{timeout:60000})
})

// Live, native side panel: real hosted model (Hugging Face, then Gemini, then OpenRouter) and real Pyodide.
test('live native workflow: generate, run, explain, edit, error, explain, correct, rerun', async () => {
  test.setTimeout(600000)
  const {mkdir, writeFile} = await import('node:fs/promises')
  const {launchWorkspaceBrowser, openWorkspace} = await import('../scripts/open-workspace.mjs')
  const {inspectPanel} = await import('./native-panel.mjs')
  if (existsSync('../.env')) process.loadEnvFile('../.env')
  const shots = '../output/playwright/live'
  await mkdir(shots, {recursive: true})
  const context = await launchWorkspaceBrowser()
  try {
    const panel = await inspectPanel(await openWorkspace(context))
    const read = (expression: string) => panel.read(expression)
    const card = 'article section.turn:nth-child(2)'
    const shot = async (name: string, focus: string) => {
      await read(`document.querySelector(${JSON.stringify(focus)}).scrollIntoView({block:'center'})`)
      await writeFile(`${shots}/${name}.png`, await panel.screenshot())
    }
    const status = () => read(`document.querySelector("${card} .resulthead [role=status]")?.textContent`)
    const stdout = () => read(`document.querySelector("${card} pre[aria-label='Standard output']")?.textContent ?? ""`)
    const waiting = () => read('!!document.querySelector("article [role=status]:not(.resulthead span)") && [...document.querySelectorAll("article small[role=status]")].length>0')
    const errors = () => read('[...document.querySelectorAll("article .err[role=alert]")].map(e=>e.textContent)')

    await expect.poll(() => read('!!document.querySelector(".cm-content")')).toBe(true)
    await panel.click('Connect backend for AI chat')
    await panel.fill('input[type=password]', process.env.CODEPILOT_PAIRING_SECRET!)
    await panel.click('Connect')
    await expect.poll(() => read('document.querySelector(".connection").textContent')).toBe('Connected')

    // Generate
    await panel.fill('#ask', 'Write a short Python program that reads integers from standard input, one per line, until input ends, and prints only their sum.')
    await panel.click('Send')
    await expect.poll(async () => (await errors()).join(' ') || await read(`document.querySelector("${card} .cm-content")?.textContent ?? ""`), {timeout: 180000}).toMatch(/input|stdin/)
    await expect.poll(waiting, {timeout: 60000}).toBe(false)
    console.log('Generated source:\n' + await read(`document.querySelector("${card} .cm-content").innerText`))
    await shot('01-generated', `${card} .workspace`)

    // Run -> Output
    await panel.fill(`${card} textarea[aria-label=Input]`, '19\n23')
    await panel.click('Run', card)
    await expect.poll(status, {timeout: 90000}).toMatch(/completed|python_error/)
    console.log('Run 1:', await status(), JSON.stringify(await stdout()))
    expect(await status()).toBe('completed')
    expect((await stdout()).trim()).toBe('42')
    await shot('02-run-output', `${card} .result`)

    // Explain the AI's run
    await panel.click('Explain this run', card)
    await expect.poll(() => read(`document.querySelector("${card} .explanation .md")?.textContent?.length ?? 0`), {timeout: 180000}).toBeGreaterThan(20)
    await expect.poll(waiting, {timeout: 120000}).toBe(false)
    console.log('Explanation 1:', await read(`document.querySelector("${card} .explanation .md").textContent`))
    await panel.read('new Promise(r => setTimeout(r, 3000))')
    console.log('Rich content:', JSON.stringify(await read(`({diagrams: document.querySelectorAll(".diagram svg").length,
      diagramSources: document.querySelectorAll(".diagram-source").length, emptyDiagrams: [...document.querySelectorAll(".diagram")].filter(d => !d.querySelector("svg")).length,
      maths: document.querySelectorAll(".katex").length, tables: document.querySelectorAll(".md table").length,
      gutterOk: [...document.querySelectorAll("${card} .cm-lineNumbers .cm-gutterElement")].slice(1, 4).every((g, i) => Math.abs(g.getBoundingClientRect().height - document.querySelectorAll("${card} .cm-line")[i].getBoundingClientRect().height) < 2)})`)))
    await shot('03-explained', `${card} .explanation`)

    // Edit -> the learner introduces a mistake -> Run -> traceback
    await panel.fill(`${card} .cm-content`, 'numbers = [int(x) for x in input().split()]\nprint(sum(numbers) / len(numbers)')
    await panel.fill(`${card} textarea[aria-label=Input]`, '19 23')
    await panel.click('Run', card)
    await expect.poll(status, {timeout: 90000}).toBe('python_error')
    await shot('04-edited-error', `${card} .result`)

    // Explain the learner's failing revision (a new turn grounded in that run)
    await panel.click('Explain this run', card)
    const third = 'article section.turn:nth-child(3)'
    await expect.poll(() => read(`document.querySelector("${third} .explanation .md")?.textContent?.length ?? 0`), {timeout: 180000}).toBeGreaterThan(20)
    await expect.poll(waiting, {timeout: 120000}).toBe(false)
    console.log('Explanation 2:', await read(`document.querySelector("${third} .explanation .md").textContent`))
    await shot('05-error-explained', `${third} .explanation`)

    // Correct -> Rerun
    await panel.fill(`${card} .cm-content`, 'numbers = [int(x) for x in input().split()]\nprint(sum(numbers) / len(numbers))')
    await panel.click('Run', card)
    await expect.poll(stdout, {timeout: 90000}).toBe('21.0\n')
    expect(await status()).toBe('completed')
    const history = await read(`[...document.querySelectorAll("${card} select[aria-label='Run history'] option")].map(o=>o.textContent)`)
    console.log('Run history:', JSON.stringify(history))
    await shot('06-corrected-rerun', `${card} .result`)
    expect(await errors()).toEqual([])
  } finally {
    await context.close()
  }
})
