# CLAUDE.md — guidance for coding agents

PharmDB is a static React + TypeScript site (Vite) that serves FDA Orange Book data from committed JSON files. It is deployed to GitHub Pages at `/PharmDB/`. There is no backend.

## Commands

```bash
npm install                 # Node 22+
npm run dev                 # http://localhost:5173/PharmDB/
npm run lint                # ESLint (flat config, typescript-eslint, react-hooks)
npm run typecheck           # tsc -b (app + node configs)
npm test                    # Vitest: tests/unit/**
npm run test:e2e            # Playwright (builds, serves on :4173, desktop + mobile, axe a11y)
npm run build               # tsc -b && vite build -> dist/
npm run data:update         # FDA pipeline -> public/data (add -- --force / --zip FILE / --skip-codes)
npm run screenshots         # README images; needs `npx vite preview --port 4173` running
python3 -I scripts/verify_dataset.py --zip data/raw/<file>.zip --report public/data/verification.json
                            # independent verifier (run after data:update; npm test checks the report matches)
```

Run `npm run lint && npm run typecheck && npm test` before committing; run `npm run test:e2e` after UI changes. In a sandbox with an HTTPS proxy, prefix network scripts with `NODE_USE_ENV_PROXY=1`.

## Layout

- `src/data/` — shared by the pipeline and the app. `schema.ts` (types; bump `SCHEMA_VERSION` when the encoded format changes), `parse.ts` (strict FDA parsers), `encode.ts` (dictionary/columnar JSON), `validate.ts` (dataset checks and counts).
- `src/lib/` — pure domain logic: `model.ts` (groups products into applications, indexes patents), `search.ts` (matching, filters, ranking, sorting), `analytics.ts`, `timeline.ts`, `patents.ts`, `format.ts`, `reference.ts` (TE code text from the Orange Book Preface, glossary, FDA URLs).
- `src/context/` — `DataContext` (loads `meta.json`, then `orangebook.json` + `codes.json` versioned by checksum) and `CompareContext` (localStorage, max 4).
- `src/pages/` — Home, Search, Application, Compare, Analytics, Methodology. Routes are hash-based (`HashRouter`) so deep links work on GitHub Pages.
- `src/components/` — `Layout`, `ui.tsx` (badges, notices, `WithData` loading gate), `charts.tsx` (SVG column chart, bar list, tables), `Timeline.tsx`, `SearchBox.tsx`.
- `scripts/update-data.ts` — pipeline; see `docs/data-pipeline.md`. `docs/technical-overview.md` holds the detail behind the short README; keep the README brief.
- `scripts/verify_dataset.py` — independent verifier (Python stdlib). Must never import or mirror pipeline code; it is the second implementation that catches pipeline bugs. Tested by `tests/unit/verifier.test.ts` and `e2e/data-accuracy.spec.ts`.
- `scripts/third-party-notices.ts` — Vite plugin that writes `dist/THIRD-PARTY-NOTICES.txt` (license texts of bundled runtime packages; the build fails if a bundled package is not covered).
- `scripts/disclosure-scan.mjs`, `scripts/publication-export.mjs`, `publication/allowlist.txt` — publication safeguards: only allowlisted files are published, and they are scanned for personal or private information first. Never put personal details in the repository; the scan's personal terms live in an untracked file.
- `scripts/audit-representative-drugs.mjs` — audit helper: compares rendered application pages with raw FDA files (not run in CI).
- `public/data/` — published dataset (committed, updated by the bot). Do not hand-edit.
- `tests/fixtures/` — real FDA rows (Colazal, Crestor, Eliquis, an ANDA, a pre-1982 OTC) used by unit tests.

## Rules for this project

- Licensing: code is MIT (copyright jsw2a); FDA data and third-party material are not, see `NOTICE.md`. Keep `NOTICE.md` current when adding a data source or a runtime dependency.
- **Never fabricate data or definitions.** Every value shown comes from FDA files. Code definitions come from FDA's published lists (`codes.json`); if one is missing, show "Definition not published". The previous version of this repo contained invented patent-use-code meanings; do not reintroduce hard-coded code tables.
- **Never imply that a patent or exclusivity expiration is a generic entry date.** Use "latest listed date" / "listed expiration", keep the `PatentDisclaimer` near timelines, and avoid "loss of exclusivity", "generic launch", or similar predictions.
- Keep the pipeline fail-safe: any error must exit before `public/data` is replaced. Add new checks to `validate.ts` with a unit test.
- FDA's code-list HTML contains literal `<`/`>` inside definitions; never strip "tags" with a naive `<[^>]+>` regex.
- When grouping FDA rows for display, never OR a per-product flag across products without saying which products it applies to.
- Search runs entirely client-side over ~27,500 applications; keep `search()` linear and allocation-light. Add ranking changes with tests in `tests/unit/search.test.ts`.
- Dates are ISO strings compared lexically; "today" is UTC (`todayIso()`). Don't use `new Date(iso)` for display (timezone drift); use `formatDate`.
- Accessibility is tested with axe (WCAG 2.1 AA). Use `text-slate-500` or darker for text on white, give horizontally scrolling tables `tabIndex={0}` + `role="region"`, and keep charts paired with a data table.
- Chart colors: series-1 `#1f5fa6` (blue), series-2 `#0f9488` (teal), series-3 `#e0802c` (orange), validated for color-vision deficiency. Orange is below 3:1 contrast, so always pair it with labels or a table. Expired items use gray rings.
- Visual identity: navy (`navy-*` theme tokens in `src/index.css`), teal accents, white surfaces, Inter. No decorative animation.
- Dependencies: TypeScript is pinned to 6.x because typescript-eslint does not yet support TS 7. `@playwright/test` is pinned to the version of the preinstalled Chromium in the development sandbox; CI installs its own browser.

## Data model quick reference

- Product key: `applType + applNo + productNo` (e.g. `N` `021366` `005`). Application id in URLs: `N021366`.
- Patent rows repeat per product and per use code. `*PED` suffix = pediatric exclusivity attached to a patent; treated as exclusivity in `latestExclusivityExpiry` and excluded from patent counts.
- `approvalDate: null` means FDA lists "Approved Prior to Jan 1, 1982".
- Patents are listed only for NDAs.

## Deployment

- Both publishing workflows are off unless repository variables are `true`: `PAGES_DEPLOY_ENABLED` (deploy) and `DATA_UPDATES_ENABLED` (data update). Keep these gates.
- `deploy.yml`: on push to `main`, manual, or called by `update-data.yml`; builds with `BASE_PATH=/<repo-name>/` and deploys via GitHub Pages Actions.
- `update-data.yml`: weekly Monday 07:23 UTC + manual; commits `public/data` and calls deploy only when data changed and tests/build passed.
- `ci.yml`: lint, typecheck, unit, build, e2e on pushes and PRs.
