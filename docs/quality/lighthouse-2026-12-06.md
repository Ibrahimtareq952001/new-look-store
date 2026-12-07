# Lighthouse, mobile, local: baseline

- Label: baseline
- Date: 2026-12-06
- Machine: the local Mac, not a phone and not the server. Lighthouse 13.7.0, default config: mobile form factor, simulated slow 4G (150 ms RTT, 1.6 Mbps, 4× CPU slowdown), in HeadlessChrome/159.0.0.0 (Playwright's Chrome for Testing).
- Load average (`uptime`, 1/5/15 min): 5.36, 8.10, 10.15 when the runs started, 5.47, 6.86, 9.35 when they ended. The runs took 2.1 min.
- Runs: 3 per page, after one warm-up visit per page; each number is the median of its own runs.
- Server: the e2e build (`next start`, data from newlook_e2e) on http://localhost:3100, built and served with `SITE_PUBLIC=true` and `SITE_URL=http://localhost:3100`: without SITE_PUBLIC every page is noindex and the SEO score is not the launch-day one.
- Photos: the demo products have no photos, so the product-page numbers have no product images in them; `/` carries the brand photos.
- Raw JSON: `apps/web/lighthouse/` (not committed).

**baseline**

| Page        | Performance | Accessibility | Best practices | SEO | LCP (s) | TBT (ms) |   CLS |  KB |
| ----------- | ----------: | ------------: | -------------: | --: | ------: | -------: | ----: | --: |
| /           |          96 |           100 |            100 | 100 |     2.9 |       35 | 0.009 | 740 |
| /collection |         100 |           100 |            100 | 100 |     1.1 |       23 | 0.009 | 437 |
| /p/NL-0001  |         100 |           100 |            100 | 100 |     0.9 |       20 | 0.007 | 499 |
| /en         |          96 |           100 |            100 | 100 |     2.8 |       26 | 0.018 | 547 |
