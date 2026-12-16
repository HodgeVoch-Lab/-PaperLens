import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const settingsFile = fileURLToPath(new URL('../.local/ai-settings.json', import.meta.url))

export function createAiSettingsStore(path = settingsFile) {
  return {
    async read() {
      try {
        const settings = JSON.parse(await readFile(path, 'utf8'))
        return typeof settings?.deepseekApiKey === 'string' ? settings.deepseekApiKey : ''
      } catch (error) {
        if (error.code === 'ENOENT' || error instanceof SyntaxError) return ''
        throw error
      }
    },
    async save(key) {
      await mkdir(dirname(path), { recursive: true, mode: 0o700 })
      const temporary = `${path}.${randomUUID()}.tmp`
      try {
        await writeFile(temporary, JSON.stringify({ deepseekApiKey: key }), { flag: 'wx', mode: 0o600 })
        await rename(temporary, path)
      } finally {
        await rm(temporary, { force: true }).catch(() => {})
      }
    },
  }
}
