# PharmDB

**Pharmaceutical intelligence, simplified.**

PharmDB is a free, open-source research interface for the FDA Orange Book (*Approved Drug Products with Therapeutic Equivalence Evaluations*). It lets you search every listed NDA and ANDA product, see each application's listed patents and regulatory exclusivities on an expiration timeline, compare applications side by side, and explore the dataset through an analytics dashboard. The data is refreshed from FDA's official files by a weekly GitHub Actions pipeline.

**Live site:** https://jsw2a.github.io/PharmDB/ (once GitHub Pages is enabled; see [Deploying](#deploying-to-github-pages))

> PharmDB is an independent project. It is not affiliated with or endorsed by the U.S. Food and Drug Administration, and it is not legal, regulatory, medical, or investment advice. Listed patent and exclusivity dates do **not** predict when generic products will reach the market.

![PharmDB home page](docs/screenshots/home.png)

## Features

- **Search** by drug name, active ingredient, applicant, application number (`021366`, `NDA 21366`, `N021366`), or patent number (`9,326,945`, `US 9326945 B2`, `RE44733`). Results are grouped by application, sortable, paginated, and shareable by URL.
- **Filters** for application type (NDA/ANDA), marketing status (Rx, OTC, discontinued), route, dosage form, Reference Listed Drug, unexpired patents, and unexpired exclusivity.
- **Application pages** with every product (strength), TE codes with FDA Preface definitions, listed patents (drug substance/product flags, use codes with FDA's official definitions, delist requests, submission dates), regulatory exclusivities with official code definitions, other applications listing the same patents, and same-ingredient/form/route listings.
- **Interactive timeline** of patent, pediatric (`*PED`) and regulatory exclusivity expirations, with keyboard and hover details.
- **Side-by-side comparison** of up to four applications, highlighting shared ingredients and shared patents, with a combined timeline and shareable links.
- **Analytics dashboard** computed from the full dataset: applications by approval year, upcoming patent expirations, unexpired exclusivities by type, leading NDA/ANDA holders, and marketed products by route. Every chart has a data-table view.
- **Methodology page** documenting sources, processing, validation, terminology, and limitations, plus the exact FDA file, checksum, update dates, and independent verification results behind the current data.

| Application detail | Patent and exclusivity timeline |
| --- | --- |
| ![Application page for Eliquis](docs/screenshots/application.png) | ![Expiration timeline](docs/screenshots/timeline.png) |

| Compare | Analytics |
| --- | --- |
| ![Compare page](docs/screenshots/compare.png) | ![Analytics dashboard](docs/screenshots/analytics.png) |

<p align="center"><img src="docs/screenshots/mobile-application.png" alt="Mobile application page" width="300"></p>

Screenshots are generated from the running app with `npm run screenshots` and use the real Orange Book data (file `EOBZIP_2026_10.zip`).

## Architecture

PharmDB is a static single-page application. There is no server or database: a build-time pipeline turns FDA's files into compact JSON that the browser downloads once (about 0.9 MB gzipped) and searches locally.

```mermaid
flowchart LR
  subgraph FDA["FDA (official sources)"]
    ZIP["Orange Book data files ZIP<br/>products.txt · patent.txt · exclusivity.txt"]
    CODES["Patent use code &amp;<br/>exclusivity code lists"]
  end

  subgraph GHA["GitHub Actions (weekly + manual)"]
    FETCH["Download &amp; SHA-256<br/>change detection"]
    PARSE["Parse &amp; validate<br/>(schema, keys, joins, size guard)"]
    STAGE["Encode → staging dir<br/>→ verify → atomic swap"]
    VERIFY["Independent verifier (Python)<br/>record-by-record reconciliation"]
    TEST["Tests + build"]
    COMMIT["Commit public/data"]
  end

  subgraph REPO["Repository"]
    DATA["public/data/<br/>meta.json · orangebook.json · codes.json"]
    APP["React + TypeScript app (Vite)"]
  end

  PAGES["GitHub Pages<br/>jsw2a.github.io/PharmDB"]
  BROWSER["Browser: in-memory search,<br/>timelines, analytics"]

  ZIP --> FETCH --> PARSE --> STAGE --> VERIFY --> TEST --> COMMIT --> DATA
  ZIP --> VERIFY
  CODES --> STAGE
  DATA --> PAGES
  APP --> PAGES
  PAGES --> BROWSER
```

| Path | Purpose |
| --- | --- |
| `src/data/` | Shared data layer: types (`schema.ts`), FDA file parsers (`parse.ts`), columnar encoding (`encode.ts`), validation (`validate.ts`). Used by both the pipeline and the app. |
| `src/lib/` | Domain logic: application model, search and ranking, analytics, timelines, formatting, Orange Book reference text. Pure functions, unit-tested. |
| `src/pages/`, `src/components/` | React UI (React Router hash routes, Tailwind CSS, hand-built SVG charts). |
| `scripts/update-data.ts` | The data pipeline (see [docs/data-pipeline.md](docs/data-pipeline.md)). |
| `scripts/verify_dataset.py` | Independent verifier: a separate Python implementation that reconciles the published data with FDA's files. |
| `public/data/` | The published dataset, committed to the repository so every release is auditable and the last good version is always available. |
| `tests/unit/`, `e2e/` | Vitest unit/data tests and Playwright end-to-end + accessibility tests. |
| `.github/workflows/` | CI, GitHub Pages deployment, and the weekly data update. |

**Why GitHub Pages?** The Orange Book is small enough (about 49,000 products) to ship to the browser, so a static site gives free hosting, no servers to secure, and instant search. Hash-based routes (`#/application/N202155`) keep deep links working on Pages, which has no server-side rewrites.

## Automated FDA data updates

`.github/workflows/update-data.yml` runs every Monday (and on demand from the Actions tab, with an optional *force* rebuild):

1. Download the Orange Book ZIP from FDA and compute its SHA-256.
2. If the checksum matches `public/data/meta.json`, stop: there is nothing new.
3. Otherwise parse and validate the three files (exact headers, field counts, ID formats, real dates, documented flag values, unique product keys, every patent/exclusivity joined to a product, minimum row counts, and no more than a 10% drop versus the previous release).
4. Refresh FDA's patent use code and exclusivity code definitions (keeping the previous ones if that fails).
5. Write to a staging directory, read it back to verify, then swap it into `public/data`.
6. Run the **independent verifier** (`scripts/verify_dataset.py`), which shares no code with the pipeline: it reconciles every published record with FDA's file and every code definition with FDA's lists. This also runs weekly when nothing changed.
7. Run the test suite and a production build against the new data.
8. Commit the dataset (with the verification report) and redeploy GitHub Pages.

If any step fails the job stops before committing, so the live site keeps serving the previous working dataset; the failed run is visible (and, for scheduled runs, emailed by GitHub) in the Actions tab. The site shows the FDA file name, FDA's publication date, the last successful update, and the most recent approval in the data. Full details: [docs/data-pipeline.md](docs/data-pipeline.md).

## Running locally

Requirements: Node.js 22 or newer.

```bash
npm install
```

```bash
npm run dev
```

Open the URL Vite prints (http://localhost:5173/PharmDB/). The committed dataset in `public/data` is used, so no download is needed.

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-check and build the static site into `dist/` |
| `npm run preview` | Serve the production build at http://localhost:4173/PharmDB/ |
| `npm test` | Unit, pipeline, and published-data tests (Vitest) |
| `npm run test:e2e` | Build, serve, and run Playwright end-to-end and accessibility tests (desktop and mobile) |
| `npm run lint` / `npm run typecheck` | ESLint / TypeScript |
| `npm run data:update` | Check FDA and rebuild `public/data` if a new file is available (`-- --force` to rebuild anyway, `-- --zip FILE` to use a local ZIP) |
| `python3 -I scripts/verify_dataset.py --zip FILE --report public/data/verification.json` | Independently verify the dataset against an FDA ZIP (Python 3.10+, no packages needed) |
| `npm run screenshots` | Regenerate the README screenshots (needs `npm run preview` running) |

The first time you run end-to-end tests locally, install the browser with `npx playwright install chromium`.

## Deploying to GitHub Pages

Deployment and the weekly data update are **off by default**, so a fork or copy of this repository never publishes anything by accident. To turn them on:

1. In the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. (On GitHub Free, Pages requires a public repository.)
2. Open **Settings → Secrets and variables → Actions → Variables** and add the repository variables `PAGES_DEPLOY_ENABLED` = `true` (publishing) and, if you want weekly FDA updates, `DATA_UPDATES_ENABLED` = `true`.
3. Run the **Deploy to GitHub Pages** workflow (or push to `main`). The site is published at `https://<user>.github.io/<repository>/`.
4. No change to **Settings → Actions → General → Workflow permissions** is needed: each workflow declares the minimum permissions it uses (the data update asks for `contents: write` itself). If you add branch protection to `main`, it must allow the GitHub Actions bot to push data commits.

To serve from a custom domain or the root path, build with `BASE_PATH=/ npm run build`.

## Data sources and attribution

- [FDA Orange Book Data Files](https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files)
- [FDA List of Patent Use Codes and Definitions](https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm)
- [FDA List of Exclusivity Codes and Definitions](https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm)
- [Orange Book Preface](https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface) (therapeutic equivalence code descriptions and terminology)

Orange Book content is published by the U.S. Food and Drug Administration and is a work of the U.S. government. PharmDB does not add, estimate, or alter values beyond format normalization (trimming surrounding spaces, ISO dates, boolean flags, splitting "dosage form; route").

## How this project was built

PharmDB was rebuilt with substantial help from an AI coding agent (Claude Code), directed and reviewed by the repository owner. [DEVELOPMENT.md](DEVELOPMENT.md) records the audit of the previous version, the architecture decisions, the problems found along the way, and how they were resolved. [AUDIT.md](AUDIT.md) records a follow-up audit of the rebuilt site (data reconciliation, representative drug checks, defects found and fixed, test results, and release readiness). The audit was also carried out with an AI coding agent at the owner's direction; it is not a third-party certification. [CLAUDE.md](CLAUDE.md) contains guidance for future coding agents working on this repository.

## License

- **Code:** PharmDB's source code is released under the [MIT License](LICENSE), copyright jsw2a.
- **Data:** the Orange Book data, code definitions, and terminology come from FDA and are **not** covered by the MIT License. [NOTICE.md](NOTICE.md) documents their sources, attribution, FDA's stated terms, the redistribution questions that remain open, and the data's limitations.
- **Third-party software and fonts:** the website build includes React, React Router, and the Inter typeface (SIL Open Font License 1.1). Each build writes their license texts to `THIRD-PARTY-NOTICES.txt`; see [NOTICE.md](NOTICE.md).
