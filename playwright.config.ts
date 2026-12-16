import { defineConfig, devices } from '@playwright/test'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'

const profile = process.env.PAPERLENS_TEST_URL || 'http://127.0.0.1:4317'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 35_000,
  workers: 2,
  use: { baseURL: profile, trace: 'retain-on-failure' },
  webServer: process.env.PAPERLENS_TEST_URL ? undefined : {
    command: 'node server/index.mjs',
    url: profile,
    env: {
      PAPERLENS_PORT: '4317', PAPERLENS_HOST: '127.0.0.1', PAPERLENS_AI_PROVIDER: 'offline', DEEPSEEK_API_KEY: '', OPENAI_API_KEY: '',
      PAPERLENS_AI_SETTINGS_FILE: join(process.cwd(), '.local', `playwright-${randomUUID()}.json`),
    },
  },
  projects: [
    { name: 'desktop', testMatch: 'desktop.spec.ts',
      use: { ...devices['Desktop Edge'], channel: process.env.PAPERLENS_BROWSER === 'chrome' ? 'chrome' :
        process.platform === 'win32' ? 'msedge' : undefined, viewport: { width: 1440, height: 900 } } },
    { name: 'tablet', testMatch: 'tablet.spec.ts', use: { ...devices['iPad (gen 7)'], browserName: 'webkit' } },
  ],
})
