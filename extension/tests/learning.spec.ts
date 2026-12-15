import {expect} from '@playwright/test'
import {test} from './browser'

// A 1x1 PNG stands in for a screenshot of a problem.
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64')

// Owner feedback, 15 Dec 2026: steady panel while typing, Enter sends, an attachment alone can be
// sent, screenshots, AI test cases with Run all cases, and an index of the 3 newest sandboxes.
test('enter sends, attachments alone, screenshots, test cases and the sandbox index',async({panel})=>{
  await panel.getByRole('button',{name:'Connect backend for AI chat'}).click()
  await panel.getByLabel('Backend pairing code').fill('browser-test-only')
  await panel.getByRole('button',{name:'Connect',exact:true}).click()
  await expect(panel.getByRole('button',{name:'Connected',exact:true})).toBeVisible()
  const message=panel.getByLabel('Message',{exact:true})
  const send=panel.getByRole('button',{name:'Send',exact:true})
  const turns=panel.locator('article section.turn')

  // Enter sends; Shift+Enter adds a line.
  await message.fill('first line')
  await message.press('Shift+Enter')
  await message.pressSequentially('show the sum as a diagram')
  await expect(turns).toHaveCount(1)
  await message.press('Enter')
  await expect(turns).toHaveCount(2)
  await expect(turns.nth(1).locator('.question p')).toContainText('show the sum as a diagram')
  await expect(message).toHaveValue('')
  const diagram=turns.nth(1).locator('.diagram svg')
  await expect(diagram).toBeVisible({timeout:30000})
  await expect(send).toBeVisible()

  // Typing must not rebuild earlier answers: the panel used to shake on every keystroke.
  await diagram.evaluate(el=>el.setAttribute('data-kept','yes'))
  const height=await panel.locator('article').evaluate(el=>el.scrollHeight)
  await message.pressSequentially('typing leaves the answers alone',{delay:15})
  await expect(turns.nth(1).locator('.diagram svg[data-kept="yes"]')).toHaveCount(1)
  expect(await panel.locator('article').evaluate(el=>el.scrollHeight)).toBe(height)
  await message.fill('')
  await expect(send).toBeDisabled()

  // Extracted page text alone is enough to ask.
  await panel.getByRole('button',{name:'Selection'}).click()
  await panel.getByLabel('Paste an excerpt').fill('Numbers are given on one line. Print their sum.')
  await expect(send).toBeEnabled()
  await message.press('Enter')
  await expect(turns).toHaveCount(3)
  await expect(turns.nth(2).locator('.question')).toContainText('Help me solve this problem.')
  await expect(turns.nth(2).getByText('Page text sent')).toBeVisible()
  await expect(turns.nth(2).locator('.workspace')).toBeVisible()

  // A screenshot alone is enough to ask, and it stays visible in the chat.
  await panel.locator('input[type=file]').setInputFiles({name:'problem.png',mimeType:'image/png',buffer:PNG})
  await expect(panel.getByAltText('Screenshot to send')).toBeVisible()
  await send.click()
  await expect(turns).toHaveCount(4)
  await expect(turns.nth(3).locator('.question')).toContainText('Solve the problem in my screenshot.')
  await expect(turns.nth(3).getByAltText('Attached screenshot')).toBeVisible()
  await expect(panel.getByAltText('Screenshot to send')).toHaveCount(0)
  await expect(turns.nth(3).locator('.workspace')).toBeVisible()

  // The AI's test cases: the first fills the Input box; Run all cases runs each in a fresh sandbox.
  await message.fill('give me test cases for a list sum')
  await message.press('Enter')
  await expect(turns).toHaveCount(5)
  const card=turns.nth(4).locator('.workspace')
  const cases=card.getByRole('group',{name:'Test cases'})
  await expect(cases.locator('li')).toHaveCount(4)
  await expect(card.getByLabel('Input',{exact:true})).toHaveValue('1 2 3')
  await cases.getByRole('button',{name:'Use Negatives'}).click()
  await expect(card.getByLabel('Input',{exact:true})).toHaveValue('-4 4 -1')
  await cases.getByRole('button',{name:'Run all cases'}).click()
  await expect(card.getByRole('status')).toHaveText('completed · 3 of 4 cases passed',{timeout:180000})
  await expect(cases.locator('.verdict.pass')).toHaveCount(3)
  await expect(cases.locator('.verdict.fail')).toHaveText('✗ fail')
  await expect(card.getByLabel('Standard output')).toContainText('Case 4 · Wrong expectation (normal) · completed · FAIL')
  await card.getByRole('button',{name:'Explain this run'}).click()
  await expect(turns.nth(4).locator('.explanation')).toContainText('Wrong expectation')

  // Four sandboxes: the index keeps the newest three; the oldest stays readable and can reopen.
  const bar=panel.getByRole('toolbar',{name:'Sandboxes in this chat'})
  await expect(bar.getByRole('button')).toHaveCount(3)
  await expect(bar.getByRole('button').nth(2)).toHaveText('3 · Sum of a list')
  await expect(turns.nth(1).getByText('Older sandbox')).toBeVisible()
  await expect(turns.nth(1).locator('.workspace')).toHaveCount(0)
  await bar.getByRole('button').first().click()
  await expect(bar.getByRole('button').first()).toHaveAttribute('aria-pressed','true')
  await expect(turns.nth(2).locator('.workspace')).toBeInViewport()
  await turns.nth(1).getByText('Older sandbox').click()
  await turns.nth(1).getByRole('button',{name:'Reopen as sandbox'}).click()
  await expect(turns.nth(1).locator('.workspace')).toBeVisible()
  await expect(turns.nth(2).locator('.expired')).toBeVisible()
  await expect(bar.getByRole('button')).toHaveCount(3)
  await panel.reload()
  await expect(panel.getByRole('toolbar',{name:'Sandboxes in this chat'}).getByRole('button')).toHaveCount(3)
  await expect(panel.locator('article section.turn').nth(4).getByRole('group',{name:'Test cases'}).locator('.verdict.pass')).toHaveCount(3)
})
