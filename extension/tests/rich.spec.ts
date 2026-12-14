import {expect} from '@playwright/test'
import {test} from './browser'

// Prototype features: Markdown/KaTeX/Mermaid answers, saved memory, own API key, chat history.
test('rich answers, memory, own key and chat history', async ({panel}) => {
  const connect = async () => {
    await panel.getByRole('button', {name: 'Connect backend for AI chat'}).click()
    await panel.getByLabel('Backend pairing code').fill('browser-test-only')
    await panel.getByRole('button', {name: 'Connect', exact: true}).click()
    await expect(panel.getByRole('button', {name: 'Connected', exact: true})).toBeVisible()
  }
  await connect()

  // A table, LaTeX maths and a Mermaid diagram render as real elements, not raw text.
  await panel.getByLabel('Message', {exact: true}).fill('Show the sum formula as a diagram')
  await panel.getByRole('button', {name: 'Send', exact: true}).click()
  const answer = panel.locator('.answer').last()
  await expect(answer.locator('table td').first()).toHaveText('3')
  await expect(answer.locator('.katex').first()).toBeVisible()
  await expect(answer.locator('.diagram svg')).toBeVisible({timeout: 30000})
  expect(await answer.innerText()).not.toContain('```')

  // The model proposes durable facts; the panel saves them and shows them in Settings.
  await panel.getByLabel('Message', {exact: true}).fill('Please remember my goal')
  await panel.getByRole('button', {name: 'Send', exact: true}).click()
  await expect(panel.getByText('Memory updated:', {exact: false})).toBeVisible()
  await panel.getByRole('button', {name: 'Settings'}).click()
  const memories = panel.getByRole('list', {name: 'Saved memories'})
  await expect(memories).toContainText('Preparing for a C++ placement test')
  await memories.getByRole('button', {name: 'Forget Prefers step-by-step explanations'}).click()
  await expect(memories.locator('li')).toHaveCount(1)

  // Own API key: password field, stored only in this browser.
  await expect(panel.getByLabel('API key')).toHaveAttribute('type', 'password')
  await panel.getByLabel('Provider').selectOption('openrouter')
  await panel.getByLabel('API key').fill('sk-or-v1-browser-test-key')
  await panel.getByRole('button', {name: 'Save settings'}).click()
  await expect(panel.getByText('Saved. New conversations use these settings.')).toBeVisible()
  const stored = await panel.evaluate(async () => (await chrome.storage.local.get('codepilot.settings'))['codepilot.settings'])
  expect(stored.ownKey).toEqual({provider: 'openrouter', key: 'sk-or-v1-browser-test-key'})
  await panel.getByRole('button', {name: 'Close'}).click()

  // Chat history: a second chat appears in the list; chats survive a reload; one can be deleted.
  await panel.getByRole('button', {name: 'New', exact: true}).click()
  await panel.getByRole('button', {name: 'Chat history'}).click()
  const list = panel.getByLabel('Chat history list')
  await expect(list.locator('li')).toHaveCount(2)
  await expect(list).toContainText('Show the sum formula as a diagram')
  await panel.reload()
  await panel.getByRole('button', {name: 'Chat history'}).click()
  await expect(panel.getByLabel('Chat history list').locator('li')).toHaveCount(2)
  panel.once('dialog', dialog => dialog.accept())
  await panel.getByRole('button', {name: 'Delete New chat'}).click()
  await expect(panel.getByLabel('Chat history list').locator('li')).toHaveCount(1)
})
