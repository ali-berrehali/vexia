/**
 * Lighthouse audit (Phase 5).
 *
 * Starts Playwright's own Chromium, then runs Lighthouse against the
 * live page through Chromium's remote debugging port. Vexia has no
 * sign-in, so pages are audited directly. This measures the real
 * production build served by `vite preview`, never the dev server.
 *
 * Usage — the preview server must already be running:
 *
 *   npm run build
 *   npm run preview -- --port 4174 --strictPort     # in another shell
 *   node scripts/lighthouse.mjs [path ...]          # default: /
 *
 * e.g. `node scripts/lighthouse.mjs / /analytics`. It prints a
 * Markdown table (one row per path, the same format as
 * docs/LIGHTHOUSE.md) and writes that table plus the raw scores to
 * lighthouse-results/ (git-ignored). It never touches a tracked file:
 * docs/LIGHTHOUSE.md is updated by hand from this output.
 *
 * The debugging port is chosen from the free ports on this machine
 * (nothing is fixed to 9222). --no-sandbox is passed to Chromium only
 * when running as root, where Chromium refuses to start without it.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { chromium } from '@playwright/test'
import lighthouse from 'lighthouse'

// The browser is Playwright's installed Chromium (`npx playwright
// install chromium`). PLAYWRIGHT_CHROMIUM_PATH may point at another
// binary instead; leave it unset for the default.
const CHROME = process.env.PLAYWRIGHT_CHROMIUM_PATH
const BASE = 'http://localhost:4174'
const PATHS = process.argv.length > 2 ? process.argv.slice(2) : ['/']
const LABELS = { '/': 'Agent workspace', '/analytics': 'Analytics', '/conversations': 'Conversations', '/playbooks': 'Playbooks', '/settings': 'Settings' }

/** Ask the OS for an unused TCP port on localhost. */
function pickFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

// Fail early, with instructions, when no preview server is running.
try {
  const response = await fetch(BASE, { signal: AbortSignal.timeout(5000) })
  if (!response.ok) throw new Error(`status ${response.status}`)
} catch (error) {
  console.error(`lighthouse: nothing is serving ${BASE} (${error instanceof Error ? error.message : error}).`)
  console.error('Start the production preview first, in another shell:')
  console.error('  npm run build && npm run preview -- --port 4174 --strictPort')
  process.exit(1)
}

const port = await pickFreePort()
const runningAsRoot = typeof process.getuid === 'function' && process.getuid() === 0
const sandboxFlags = runningAsRoot ? ['--no-sandbox'] : []

const browser = await chromium.launch({
  ...(CHROME ? { executablePath: CHROME } : {}),
  args: [...sandboxFlags, `--remote-debugging-port=${port}`],
})

const rows = []
try {
  for (const path of PATHS) {
    const pageUrl = `${BASE}${path}`
    const page = await browser.newPage()
    await page.goto(pageUrl)
    await page.waitForLoadState('networkidle')
    const result = await lighthouse(pageUrl, {
      port,
      output: 'json',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
    })
    await page.close()
    if (!result) throw new Error(`Lighthouse returned no result for ${pageUrl}`)
    const scores = Object.fromEntries(
      Object.entries(result.lhr.categories).map(([key, value]) => [key, Math.round((value.score ?? 0) * 100)]),
    )
    rows.push({ path, url: pageUrl, lighthouseVersion: result.lhr.lighthouseVersion, scores })
  }
} finally {
  await browser.close()
}

const table = [
  '| Page | Performance | Accessibility | Best practices | SEO |',
  '| ---- | ----------: | ------------: | -------------: | --: |',
  ...rows.map(
    ({ path, scores }) =>
      `| ${LABELS[path] ?? path} (\`${path}\`) | ${scores.performance} | ${scores.accessibility} | ${scores['best-practices']} | ${scores.seo} |`,
  ),
].join('\n')

const date = new Date().toISOString().slice(0, 10)
const header = `Lighthouse ${rows[0]?.lighthouseVersion ?? ''} — ${date} — ${BASE} (production build via vite preview)`
console.log(header)
console.log('')
console.log(table)

const outDir = new URL('../lighthouse-results/', import.meta.url)
mkdirSync(outDir, { recursive: true })
writeFileSync(new URL('lighthouse.md', outDir), `${header}\n\n${table}\n`)
writeFileSync(new URL('lighthouse.json', outDir), `${JSON.stringify({ date, base: BASE, rows }, null, 2)}\n`)
console.log('')
console.log('Wrote lighthouse-results/lighthouse.md and lighthouse-results/lighthouse.json (git-ignored).')
