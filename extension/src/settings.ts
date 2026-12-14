// Learner settings and long-term memory. Both live only in this browser
// (chrome.storage.local); the API key is sent to the CodePilot server when a
// session opens and is held there in memory for that session only.
declare const __CODEPILOT_API__: string

export type Provider = 'gemini' | 'openrouter' | 'huggingface'
export type Style = 'quick' | 'detailed' | 'teach'
export interface OwnKey {provider: Provider; key: string; model?: string}
export interface Settings {server: string; ownKey?: OwnKey; style: Style; memoryOn: boolean}
export interface Memory {id: string; text: string; created: number}

export const DEFAULT_SERVER = typeof __CODEPILOT_API__ === 'string' ? __CODEPILOT_API__ : 'http://127.0.0.1:8765'
export const PROVIDERS: {id: Provider; label: string; hint: string; model: string}[] = [
  {id: 'gemini', label: 'Google Gemini', hint: 'Free key: aistudio.google.com → Get API key', model: 'gemini-2.5-flash'},
  {id: 'openrouter', label: 'OpenRouter', hint: 'Free key: openrouter.ai → Settings → Keys', model: 'openrouter/free'},
  {id: 'huggingface', label: 'Hugging Face', hint: 'Token with Inference Providers permission', model: 'Qwen/Qwen3-235B-A22B-Instruct-2507'},
]
const SETTINGS = 'codepilot.settings'
const MEMORY = 'codepilot.memory'
export const MEMORY_LIMIT = 30

export function defaults(): Settings {
  return {server: DEFAULT_SERVER, style: 'detailed', memoryOn: true}
}

export function normalizeServer(value: string): string {
  const url = new URL(value.trim())
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)))
    throw Error('Use an https:// server address (http:// only for 127.0.0.1 or localhost).')
  return url.origin
}

export async function loadSettings(): Promise<Settings> {
  try {
    const saved = (await chrome.storage.local.get(SETTINGS))[SETTINGS] as Partial<Settings> | undefined
    return {...defaults(), ...saved}
  } catch {
    return defaults()
  }
}

export async function saveSettings(settings: Settings) {
  await chrome.storage.local.set({[SETTINGS]: settings})
}

export async function loadMemory(): Promise<Memory[]> {
  try {
    const saved = (await chrome.storage.local.get(MEMORY))[MEMORY]
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

export async function saveMemory(memory: Memory[]) {
  await chrome.storage.local.set({[MEMORY]: memory})
}

/** Add new memory items, skipping duplicates (case-insensitive) and keeping the newest MEMORY_LIMIT. */
export function addMemories(list: Memory[], items: string[], now = Date.now()): Memory[] {
  const seen = new Set(list.map(m => m.text.trim().toLowerCase()))
  const added: Memory[] = []
  for (const raw of items) {
    const text = raw.trim().slice(0, 300)
    if (!text || seen.has(text.toLowerCase())) continue
    seen.add(text.toLowerCase())
    added.push({id: crypto.randomUUID(), text, created: now})
  }
  return [...list, ...added].slice(-MEMORY_LIMIT)
}
