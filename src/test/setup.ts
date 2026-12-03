import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterEach } from 'vitest'

// Testing Library only auto-registers cleanup when the test runner
// exposes globals; Vitest runs with globals off, so register it here.
afterEach(() => {
  cleanup()
})
