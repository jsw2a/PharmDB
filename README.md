# PharmDB

**Pharmaceutical intelligence, simplified.** A fast, verifiable research interface for the FDA Orange Book.

**Website:** https://jsw2a.github.io/PharmDB/

PharmDB makes FDA's *Approved Drug Products with Therapeutic Equivalence Evaluations* (the Orange Book) easy to search and explore. It covers every listed NDA and ANDA product, patent, and exclusivity. The site is static and runs entirely in the browser, with no server, account, or tracking. Every value it shows comes from FDA's official data files.

![PharmDB home page](docs/screenshots/home.png)

## Features

- **Search** about 27,500 applications by drug, ingredient, applicant, application number, or patent number, with filters for type, status, route, and dosage form.
- **Application pages** with products, therapeutic equivalence codes, listed patents, and exclusivities, plus FDA's official code definitions.
- **Expiration timelines** for patents, pediatric exclusivity, and regulatory exclusivities. These are listed dates, not predictions of generic entry.
- **Side-by-side comparison** of up to four applications.
- **Analytics dashboard** with a data table behind every chart.
- **Methodology page** showing the exact FDA file, its checksum, and the verification results behind the current data.

![Application page for Eliquis with its patent and exclusivity timeline](docs/screenshots/application.png)

## Verified against FDA's data

- **Independent verifier.** A separate Python implementation that shares no code with the data pipeline reconciled all 48,990 products, 22,599 patent rows, and 2,462 exclusivity rows one-for-one with FDA's October 2026 file. It found 0 missing or altered records.
- **Rendered-page audit.** 31 applications were checked against FDA's raw files on the rendered site. The audit found and fixed display defects, such as truncated use code definitions ([AUDIT.md](AUDIT.md)).
- **Weekly updates.** A GitHub Actions workflow checks FDA every Monday, verifies any new release before publishing it, and redeploys the site. If any check fails, the previous dataset is kept. Its first run on GitHub (started manually on December 7, 2026) downloaded FDA's file, passed every record-level check, committed the result, and redeployed the site.

## How it works

```mermaid
flowchart LR
  FDA["FDA Orange Book files"] --> PIPE["Pipeline: parse and validate"]
  PIPE --> VERIFY["Independent verifier"]
  VERIFY --> DATA["Committed JSON dataset"]
  DATA --> SITE["Static site on GitHub Pages"]
  SITE --> USER["Browser: search, timelines, analytics"]
```

**Stack:** React 19, TypeScript, Vite, Tailwind CSS, and hand-built SVG charts. The data pipeline is TypeScript on Node.js, and the verifier is Python (standard library only). Tests use Vitest and Playwright with axe accessibility checks (WCAG 2.1 AA), and GitHub Actions handles CI and deployment.

## Run locally

Requires Node.js 22 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173/PharmDB/. The committed dataset is used, so no download is needed.

## How it was built

PharmDB was built with an AI coding agent (Claude Code), directed and reviewed by the repository owner (jsw2a). The data audit was also AI-assisted; it is not a third-party certification. [DEVELOPMENT.md](DEVELOPMENT.md) and [AUDIT.md](AUDIT.md) record what was done and what remains unverified.

## Documentation

- [Technical overview](docs/technical-overview.md): architecture, features, commands, deployment
- [Data pipeline](docs/data-pipeline.md): sources, validation, verification, automation, failure handling
- [Audit](AUDIT.md) and [development history](DEVELOPMENT.md)
- [Data notice](NOTICE.md): FDA sources, terms, limitations, third-party licenses

## License

The code is under the [MIT License](LICENSE), copyright jsw2a. The FDA data and third-party material are not covered by that license; see [NOTICE.md](NOTICE.md).

PharmDB is not affiliated with or endorsed by FDA. It is not medical, legal, or investment advice.
