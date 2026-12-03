/**
 * Lighthouse audit (Phase 5).
 *
 * Launches the cached Chromium via Playwright, then runs Lighthouse
 * against the live page over the remote debugging port. Vexia has no
 * sign-in, so the pages are audited directly. This audits the real
 * production build served by `vite preview`, not the dev server.
 *
 * Usage: npm run build && npm run preview (port 4174) in another shell,
 * then: node scripts/lighthouse.mjs [path]  (default /)
 * Writes docs/LIGHTHOUSE.md with the scores, and prints them.
 */
import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import lighthouse from 'lighthouse'

const CHROME =
  process.env.PLAYWRIGHT_CHROMIUM_PATH ??
  '/home/hatch/.cache/ms-playwright/chromium-1148/chrome-linux/chrome'
const BASE = 'http://localhost:4174'
const PATH = process.argv[2] ?? '/'
const pageUrl = `${BASE}${PATH}`

const browser = await chromium.launch({
  executablePath: CHROME,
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
