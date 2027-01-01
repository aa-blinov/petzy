import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import path from 'node:path'

// https://vitest.dev/config/
export default defineConfig({
  plugins: [react()],
  resolve: {
    // Force @lit/react's browser entry in jsdom; Vitest's node condition selects NODE_MODE which skips useLayoutEffect.
    alias: {
      '@lit/react': path.resolve(__dirname, 'node_modules/@lit/react/index.js'),
    },
  },
  test: {
    // Pure TypeScript logic runs in fast Node workers; component tests opt into jsdom.
    // Keep forks so vi.stubEnv('TZ', ...) works reliably in timezone/date tests.
    environment: 'node',
    pool: 'forks',
    setupFiles: ['./tests/setup.ts'],
    // Two workers keep CPU and memory use gentle even when backend tests run alongside.
    maxWorkers: 2,
    projects: [
      {
        extends: true,
        test: {
          name: 'node',
          environment: 'node',
          include: ['tests/unit/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'jsdom',
          environment: 'jsdom',
          include: ['tests/unit/**/*.test.tsx'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      // The app's own logic, not the markup around it.
      include: ['src/utils/**', 'src/hooks/**'],
      reporter: ['text-summary', 'json-summary'],
    },
  },
})
