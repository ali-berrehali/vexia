# Lighthouse results

Audited 4 December 2026 with lighthouse 13.7.0, headless Chromium
(cached build), against the production build served by `vite preview`
on http://localhost:4174. Each page was audited in its own run via
`scripts/lighthouse.mjs` (`node scripts/lighthouse.mjs /` and
`node scripts/lighthouse.mjs /analytics`).

| Page | Performance | Accessibility | Best practices | SEO |
| ---- | ----------: | ------------: | -------------: | --: |
| Agent workspace (`/`) | 96 | 100 | 100 | 100 |
| Analytics (`/analytics`) | 97 | 100 | 100 | 100 |

All four categories score ≥ 90 on both pages, meeting the Phase 5 bar.

## Notes

- **SEO is 100 on both pages.** An earlier run scored 91 because
  Vexia shipped no `robots.txt` — the request for `/robots.txt` was
  answered by the SPA fallback (`index.html`), which Lighthouse
  counts as invalid. Fixed by adding `public/robots.txt` (allow
  all); the re-audit confirms SEO 100.
- **Performance varies a little run to run** (the Agent page scored
  100 in the first audit, 96 in the re-audit after the `robots.txt`
  fix). Both runs are above the ≥90 bar; the figures above are the
  latest run.
