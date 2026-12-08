import { defineConfig, devices } from '@playwright/test'

const BASE_URL = 'http://127.0.0.1:3000'

export default defineConfig({
  testDir: './tests',
  // Playwright는 *.spec.ts만, Vitest는 *.test.ts만 수집한다 (docs/plan.md §2)
  testMatch: '**/*.spec.ts',
  fullyParallel: true,
  reporter: 'list',
  use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npm run start -- --hostname 127.0.0.1 --port 3000',
    url: `${BASE_URL}/widget`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    env: { CALENDAR_SOURCE: 'demo' },
  },
})
