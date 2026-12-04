/**
 * Lighthouse audit (Phase 5).
 *
 * Starts Playwright's own Chromium, then runs Lighthouse against the
 * live page through the remote debugging port. Vexia has no sign-in,
 * so pages are audited directly. This measures the real production
 * build served by `vite preview`, never the dev server.
 *
 * Usage: npm run build, then npm run preview (port 4174) in another
 * shell, then: node scripts/lighthouse.mjs [path]  (default /)
 * Prints the scores and writes them to docs/LIGHTHOUSE.md.
 */
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import lighthouse from 'lighthouse'

// The browser is Playwright's installed Chromium (`npx playwright
// install chromium`). PLAYWRIGHT_CHROMIUM_PATH may point at another
// binary instead; leave it unset for the default.
const CHROME = process.env.PLAYWRIGHT_CHROMIUM_PATH
const BASE = 'http://localhost:4174'
const PATH = process.argv[2] ?? '/'
const pageUrl = `${BASE}${PATH}`

const browser = await chromium.launch({
  ...(CHROME ? { executablePath: CHROME } : {}),
  args: ['--no-sandbox', '--remote-debugging-port=9222'],
})
const page = await browser.newPage()
await page.goto(pageUrl)
await page.waitForLoadState('networkidle')

const result = await lighthouse(pageUrl, {
  port: 9222,
  output: 'json',
  onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
  chromeFlags: ['--no-sandbox'],
})
await browser.close()

if (!result) throw new Error('Lighthouse returned no result')
const categories = result.lhr.categories
const scores = Object.fromEntries(
  Object.entries(categories).map(([key, value]) => [
    key,
    Math.round((value.score ?? 0) * 100),
  ]),
)
console.log(`Lighthouse — ${pageUrl}`)
for (const [key, score] of Object.entries(scores)) {
  console.log(`  ${key}: ${score}`)
}

const label = PATH === '/' ? 'Agent workspace' : PATH
const md = [
  '# Lighthouse results',
  '',
  `Audited: ${pageUrl} (${label}).`,
  `Run: ${new Date().toISOString().slice(0, 10)}. Tool: lighthouse ${'13.7.0'}, headless Chromium (cached build).`,
  '',
  '| Category | Score |',
  '| -------- | ----- |',
  `| Performance | ${scores.performance} |`,
  `| Accessibility | ${scores.accessibility} |`,
  `| Best practices | ${scores['best-practices']} |`,
  `| SEO | ${scores.seo} |`,
  '',
]
writeFileSync(new URL('../docs/LIGHTHOUSE.md', import.meta.url), md.join('\n'))
console.log('Wrote docs/LIGHTHOUSE.md')
