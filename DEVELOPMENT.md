# Development notes

This file records how the current version of PharmDB was built: what was found in the previous version, the decisions made, the problems encountered, and how they were resolved. The rebuild was carried out by an AI coding agent (Claude Code) working autonomously from a written brief by the repository owner, in a single session in December 2026. Everything below describes what actually happened; test results are the ones observed in that session.

## Starting point: audit of the previous version

The repository held one commit: a Next.js 15 app with API routes reading a SQLite database through `better-sqlite3`, plus a half-configured Cloudflare Workers deployment.

| Finding | Impact |
| --- | --- |
| API routes + `better-sqlite3` (a native Node module), with a Cloudflare D1 binding configured but never used by the code | Could not run on GitHub Pages or Cloudflare Workers as written; only `next dev` on a machine with the database file |
| `next.config.ts` set `typescript.ignoreBuildErrors` and `eslint.ignoreDuringBuilds` | Build errors were suppressed rather than fixed |
| `src/lib/referenceData.ts` contained invented definitions — e.g. patent use code `U-1` as "treatment of cancer" (FDA: *prevention of pregnancy*), exclusivity code `I` as "New Chemical Entity" (FDA: *new indication*; NCE is `NCE`) | Users would have been shown false regulatory information |
| Unauthenticated `POST /api/load-data?dataDir=…` that rebuilt the database from any server path | Security issue: anyone could trigger a rebuild of the database from an arbitrary server path |
| 35 MB SQLite file and 26 MB of derived JSON committed alongside the raw FDA files | Repository bloat; data of unknown vintage with no provenance |
| ~48 unused shadcn/ui components and ~40 dependencies (several unused), `caniuse-lite` pinned to a 2021 version | Maintenance burden |
| `alert()` for errors, verbose `console.log`, no tests, no CI | Poor reliability signals |
| A personal contact e-mail address in the page footer | Privacy (see "Repository review" below) |

Kept from the old version: the feature ideas (search, filters, patent timeline, comparison, statistics), the TE code descriptions (verified against the Orange Book Preface), and the project name.

## Architecture decisions

1. **Static site on GitHub Pages instead of a server.** The Orange Book is ~49,000 products, ~22,600 patent rows and ~2,500 exclusivity rows. Encoded compactly this is ~4 MB of JSON (~0.8 MB gzipped), small enough to load once and search in the browser. This removes the server, database, and their security surface, and hosting is free.
2. **Vite + React 19 + TypeScript + Tailwind CSS v4, React Router (hash routes).** Hash routes avoid the GitHub Pages 404 problem for deep links without the `404.html` redirect workaround.
3. **One shared data layer (`src/data/`) for the pipeline and the app.** The same parser, encoder and validator types are used at build time and in tests, so the browser never sees data that the pipeline did not validate.
4. **Dictionary-encoded columnar JSON** (`encode.ts`) rather than SQLite/WASM or an array of objects: simple, lossless (round-trip tested), and roughly a third the size of the naive format.
5. **Commit the processed dataset to the repository.** This makes every data release auditable in git history and guarantees the last good dataset is always available for rebuilds; raw downloads are not committed.
6. **Group products into applications** for search results and detail pages, while keeping product-level detail (which product each patent, use code and exclusivity applies to).
7. **Official code definitions are downloaded, not typed in.** The pipeline fetches FDA's patent use code and exclusivity code lists and publishes only the codes the data uses.
8. **Hand-built SVG charts** instead of a charting library: five chart types were needed, and building them kept the bundle at ~110 KB gzipped JS while allowing exact control over accessibility (data tables for every chart, keyboard-focusable timeline rows). The chart palette was checked with a color-vision-deficiency validator.
9. **Honest timelines.** The Orange Book has expiration dates but no patent issue dates or exclusivity start dates, so the timeline draws expirations and time remaining from today, and says so. Dates are labelled "latest listed date", never "loss of exclusivity", and a disclaimer explains why they are not generic entry dates.

## Problems encountered and how they were resolved

1. **FDA blocked by the sandbox network.** The first download attempt was refused by the development environment's proxy. A dedicated environment allowing `www.fda.gov` and `www.accessdata.fda.gov` was created (with the owner's approval prompt) so that real data could be used instead of the stale committed copy.
2. **Node's `fetch` ignores `HTTPS_PROXY`.** Resolved for local runs with `NODE_USE_ENV_PROXY=1` (documented); GitHub Actions needs no proxy.
3. **FDA's code-list pages returned 404 to the pipeline but 200 to curl.** Diagnosed by comparing requests: FDA redirects to a 404 when the User-Agent contains a URL. The User-Agent was changed to a plain identifier and the reason recorded in a code comment. The pipeline's fallback (keep previous definitions) had already prevented this from breaking the run.
4. **Tooling newer than expected.** npm offered TypeScript 7, React Router 8, Vite 8, ESLint 10. typescript-eslint supports TypeScript < 6.1, so TypeScript was pinned to 6.0; React Router 8's declarative API was checked before use.
5. **Search ranking bug found by looking at screenshots.** Searching "rosuvastatin" put the brand product (Crestor) on page 2, behind ~30 generics whose trade name is literally "ROSUVASTATIN CALCIUM", because ingredient matches were weighted 0.95. Drug-name and ingredient matches are now weighted equally and ties go to NDAs, then Reference Listed Drugs, then marketed products. Regression tests were added.
6. **Unreadable patent table.** Eliquis showed one patent 16 times (once per product × use code). Rows are now grouped by patent and expiration date, and each use code lists the products it applies to, so no information is lost.
7. **Timeline year labels collided on phones.** Tick spacing now adapts to the pixel width, and the "Today" marker no longer overlaps the axis.
8. **Accessibility failures found by automated axe checks:** low-contrast gray text (`slate-400`) and horizontally scrolling tables that keyboard users could not focus. Fixed by darkening text and making scroll regions focusable, labelled regions.
9. **Lint errors from React's newer hook rules** (setting state in effects): the search box now resets via a `key` derived from the URL, and the mobile menu closes on link click instead of in an effect.
10. **Two of my own test expectations were wrong**, not the code: the test fixture only contains some of Eliquis's use-code rows, and rosuvastatin legitimately has three NDAs (Crestor plus combination/505(b)(2) products). The tests were corrected to match the real data.

## Verification performed

All of the following were run in the development session against the real October 2026 Orange Book file (`EOBZIP_2026_10.zip`, published by FDA Nov 13, 2026):

- `npm ci`, `npm run lint`, `npm run typecheck`: clean; `npm audit`: 0 vulnerabilities.
- `npm test`: 53 tests passed (parsers, encoding round-trip, validation rules, pipeline failure/no-change behaviour, search/filters/sorting, analytics, timelines, and checks on the committed dataset).
- `npm run test:e2e`: 42 passed, 2 skipped by design (one desktop-only, one mobile-only test), on desktop Chrome and Pixel 7 emulation — covering every search type, filters, sorting, application pages, compare and share links, analytics, methodology, 404s, the mobile menu, no horizontal overflow on phones, and axe WCAG 2.1 AA checks with no serious or critical violations on all six pages.
- The pipeline was run against FDA three times: a first run (code lists 404, fallback worked), a forced run after the User-Agent fix (all 2,865 referenced use codes and all exclusivity codes defined), and a normal run that correctly detected "no change".
- Pages were screenshotted at desktop and phone sizes and reviewed; no console errors or warnings were logged.

The CI workflow has since run on GitHub, in the private repository where the rebuild was developed, and passed. The deploy and data-update workflows **have not yet run on GitHub**: they are switched off until GitHub Pages is enabled (see `docs/data-pipeline.md`). See `AUDIT.md` for the audit that followed.

## Repository review before public release

- No API keys, tokens, passwords or `.env` files were found in the working tree or in the development history.
- Files from the previous version (including ~60 MB of data files) were removed from the tree. The development history that still contained them, along with personal details in commit metadata and the previous footer, was kept in a private repository; this public repository was started from a single new commit of reviewed files instead (see `AUDIT.md`, section "Privacy and publication").

## Known limitations and possible next steps

- Weekly checks mean the site can lag FDA's own Orange Book search by up to a week after FDA publishes a new file.
- The whole dataset (~0.9 MB gzipped) loads before search works; on slow connections the first visit takes a few seconds. Splitting a lightweight search index from detail data would help if the dataset grows.
- Applicant names are not reconciled across corporate families.
- No Purple Book (biologics) data.
