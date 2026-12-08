import { expect, test } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { launchWorkspaceBrowser, openWorkspace } from '../scripts/open-workspace.mjs'
import { inspectPanel } from './native-panel.mjs'

test('toolbar opens the real panel beside the unchanged lesson and captures its exact selection', async () => {
  const context = await launchWorkspaceBrowser()
  try {
    const lesson = context.pages()[0]
    const url = 'http://lesson.test/python-lists'
    await lesson.route(url, route => route.fulfill({
      contentType: 'text/html', body: readFileSync('tests/fixtures/tutorial.html','utf8'),
    }))
    await lesson.goto(url)
    const host = () => lesson.evaluate(() => {
      const input = document.querySelector('input')!
      const style = getComputedStyle(input)
      return {url:location.href,title:document.title,html:document.body.innerHTML,value:input.value,
        css:[style.padding,style.color,style.backgroundColor,style.borderRadius,style.fontFamily],
        stylesheets:[...document.styleSheets].map(sheet => sheet.href)}
    })
    await lesson.locator('input').fill('learner-owned value')
    const before = await host()
    const actual = await openWorkspace(context)
    const panel = await inspectPanel(actual)
    await expect.poll(() => panel.read('document.title')).toBe('CodePilot AI')
    await expect.poll(() => panel.read('document.querySelector("h1")?.textContent')).toBe('CodePilot')
    expect(await panel.read('!!document.querySelector(".cm-editor [aria-label=Source]")')).toBe(true)
    expect(await panel.read('!!document.querySelector("textarea[aria-label=Input]")')).toBe(true)
    expect(await panel.read('!!document.querySelector("#ask")')).toBe(true)
    expect(await panel.read('document.querySelector(".resulthead strong").textContent')).toBe('Output')
    expect(await panel.read('[...document.querySelectorAll("button")].some(b=>b.textContent==="Run")')).toBe(true)
    expect(await host()).toEqual(before)
    const active = await actual.worker.evaluate(() => chrome.tabs.query({active:true,currentWindow:true}))
    expect(active).toHaveLength(1)
    expect(active[0].url).toBe(url)
    await lesson.locator('pre').evaluate(el => {
      const range = document.createRange()
      range.selectNodeContents(el)
      ;(document.activeElement as HTMLElement)?.blur()
      window.getSelection()!.removeAllRanges()
      window.getSelection()!.addRange(range)
    })
    await panel.click('Selection')
    await expect.poll(() => panel.read('document.querySelector("#excerpt")?.value')).toBe('print(sum([1, 2, 3]))')
    await panel.click('Remove')
    expect(await panel.read('document.querySelector("#excerpt")===null')).toBe(true)
    await panel.click('Page text')
    const excerpt = () => panel.read('document.querySelector("#excerpt")?.value ?? ""')
    await expect.poll(excerpt).toContain('First, read the three integers.')
    expect(await excerpt()).not.toMatch(/private input|learner-owned value|hidden text/)
    await panel.click('Remove')
    await lesson.locator('input').evaluate(input => {input.focus();input.select()})
    await panel.click('Selection')
    await expect.poll(() => panel.read('document.querySelector("label[for=excerpt]")?.textContent')).toBe('Paste an excerpt')
    expect(await excerpt()).toBe('')
    expect(await host()).toEqual(before)
  } finally {
    await context.close()
  }
})
