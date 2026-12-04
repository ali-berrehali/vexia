# Lighthouse results

Audited 4 December 2026 with Lighthouse 13.7.0 in Playwright's headless
Chromium, against the production build served by `vite preview` on
http://localhost:4174. Both pages were audited in one run of
`scripts/lighthouse.mjs`:

```
npm run build
npm run preview -- --port 4174 --strictPort    # in another shell
node scripts/lighthouse.mjs / /analytics
```

The table below is that run's output, copied as printed (the script
prints this exact table and also writes it to the git-ignored
`lighthouse-results/` folder; it never edits this file).

| Page | Performance | Accessibility | Best practices | SEO |
| ---- | ----------: | ------------: | -------------: | --: |
| Agent workspace (`/`) | 100 | 100 | 100 | 100 |
| Analytics (`/analytics`) | 100 | 100 | 100 | 100 |

## Notes

- **Performance moves a little between runs** on the same build and
  machine. Earlier runs measured 96–100 on `/` and 97–98 on
  `/analytics`; every run so far is at or above the ≥ 90 bar. The
  table above is the latest run, not a best-of.
- **SEO depends on `public/robots.txt`.** Without it, the request for
  `/robots.txt` is answered by the SPA fallback (`index.html`), which
  Lighthouse counts as an invalid robots file (SEO 91 in an early run).
