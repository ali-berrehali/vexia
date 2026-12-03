import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// Vitest configuration for Vexia. The app config lives in
// vite.config.ts; this file adds the test environment, the Testing
// Library setup, and coverage thresholds for the agent/data layers
// (target: at least 80% on src/agent + src/data).
export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // Playwright E2E specs live in e2e/ and run with `npx playwright
    // test`; Vitest must not collect them (they import @playwright/test).
    exclude: ['node_modules/**', 'dist/**', 'coverage/**', '.git/**', 'e2e/**'],
    coverage: {
      provider: 'v8',
      include: ['src/agent/**', 'src/data/**'],
      thresholds: {
        lines: 80,
        functions: 80,
        statements: 80,
        branches: 80,
      },
    },
  },
})
