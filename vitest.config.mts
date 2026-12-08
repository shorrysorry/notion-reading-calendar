import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('.', import.meta.url)) },
  },
  test: {
    // Vitest는 *.test.ts만, Playwright는 *.spec.ts만 수집한다 (docs/plan.md §2)
    include: ['tests/**/*.test.ts'],
  },
})
