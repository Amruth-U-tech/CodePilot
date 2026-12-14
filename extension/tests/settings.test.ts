import {test,expect} from 'vitest'
import {addMemories,MEMORY_LIMIT,normalizeServer} from '../src/settings'
import {normalizeMath} from '../src/markdown'
import {card,compactHistory,fresh,remember} from '../src/store'

test('memories are de-duplicated, trimmed and capped', () => {
  let list = addMemories([], ['Preparing for placements', '  preparing for PLACEMENTS ', ''], 1)
  expect(list.map(m => m.text)).toEqual(['Preparing for placements'])
  list = addMemories(list, Array.from({length: 40}, (_, i) => 'fact ' + i), 2)
  expect(list).toHaveLength(MEMORY_LIMIT)
  expect(list.at(-1)!.text).toBe('fact 39')
})

test('only https servers (or local http) are accepted', () => {
  expect(normalizeServer('https://codepilot-api.onrender.com/')).toBe('https://codepilot-api.onrender.com')
  expect(normalizeServer('http://127.0.0.1:8765')).toBe('http://127.0.0.1:8765')
  expect(() => normalizeServer('http://example.com')).toThrow(/https/)
})

test('compact history keeps the newest turns with code, run evidence and explanations', () => {
  const chat = fresh()
  for (let i = 0; i < 10; i++) {
    const c = card(`print(${i})`)
    remember(c, {id: 'r' + i, revision: 1, source: c.source, stdin: '', digest: 'd', status: 'completed', stdout: String(i), stderr: '', duration_ms: 1})
    chat.turns.push({id: 't' + i, question: 'question ' + i, answer: 'answer '.repeat(1000), explanation: 'why ' + i, error: '', card: c})
  }
  const history = compactHistory(chat)
  expect(history).toHaveLength(24)
  expect(history.at(-1)).toEqual({role: 'explanation', text: 'why 9'})
  expect(history.find(h => h.role === 'run')!.text).toContain('completed')
  expect(Math.max(...history.map(h => h.text.length))).toBeLessThanOrEqual(3002)
})

test('LaTeX written with \( \) and \[ \] is converted for KaTeX', () => {
  expect(normalizeMath(String.raw`cost \(O(n)\) and \[x^2\]`)).toBe('cost $O(n)$ and $$x^2$$')
})
