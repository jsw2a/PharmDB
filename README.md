# PharmDB

Search, compare and analyze FDA Orange Book drug products, patents and exclusivities.

**Live site:** [jsw2a.github.io/PharmDB](https://jsw2a.github.io/PharmDB/) (27,493 applications; checked weekly for new FDA releases)

![PharmDB home page](docs/screenshots/home.png)

## The problem

The FDA Orange Book lists approved drugs, their therapeutic equivalence ratings, and the patents and exclusivities that protect them. FDA publishes it as three linked text files plus separate code-definition lists, so the full picture for one drug means joining files and looking up codes. PharmDB joins them into one searchable site that runs entirely in the browser, with no server, account or tracking. Every value comes from FDA's files.

## Features

- **Search** by drug, ingredient, applicant, application or patent number, filtered by type, status, route and dosage form
- **Application pages** with every product, equivalence code, patent and exclusivity, and FDA's definition of each code
- **Expiration timelines** showing listed dates, never predicted generic entry dates
- **Side-by-side comparison** of up to four applications, shareable by link
- **Analytics dashboard** with a data table behind every chart
- **Methodology page** showing the FDA file, its checksum and the latest verification results
- Responsive and keyboard-accessible (WCAG 2.1 AA, tested on desktop and phone)

## Verified results

- **Every record matches FDA.** A separately written Python verifier reconciles all 48,990 products, 22,599 patent rows and 2,462 exclusivity rows with FDA's file (0 missing, 0 altered) and confirms every code definition matches FDA's lists.
- **Invented definitions removed.** The previous version hard-coded its own code meanings, some wrong: it showed use code U-1 as "treatment of cancer"; FDA defines it as "prevention of pregnancy". Definitions now come only from FDA.
- **Display errors fixed.** An audit of 31 applications on the rendered site found definitions cut short at a `<` sign (such as "eGFR<60"), and patent flags that apply to some strengths shown for all of them (19 listings). Both are fixed and covered by tests.
- **Fail-safe weekly updates.** GitHub Actions downloads FDA's file, then validates, verifies, tests, builds, commits and redeploys. If any check fails, nothing is published. The first run passed every step on December 7, 2026.

Details: [Audit](AUDIT.md) · [Data pipeline](docs/data-pipeline.md)

## How it works

| | |
| --- | --- |
| **Data pipeline** | TypeScript on Node.js: strict parsing and validation into a committed JSON dataset |
| **Verifier** | Python standard library: an independent second implementation |
| **Web app** | React 19, TypeScript, Vite, Tailwind CSS and hand-built SVG charts; search runs in the browser |
| **Testing** | 83 Vitest unit tests; Playwright browser tests with axe accessibility checks |
| **Hosting** | GitHub Pages via GitHub Actions |

```mermaid
flowchart LR
  FDA["FDA Orange Book files"] --> PIPE["Pipeline: parse and validate"]
  PIPE --> VERIFY["Independent verifier"]
  VERIFY --> DATA["Committed JSON dataset"]
  DATA --> SITE["Static site on GitHub Pages"]
```

## Screenshots

| Patent and exclusivity timeline | Comparing applications | Phone |
| --- | --- | --- |
| ![Patent and exclusivity timeline for Eliquis, with the note that listed dates are not generic entry dates](docs/screenshots/timeline.png) | ![Eliquis, Ozempic and Crestor compared side by side](docs/screenshots/compare.png) | ![Eliquis application page on a phone](docs/screenshots/mobile-application.png) |

## How this was built

PharmDB was built through human-directed, AI-assisted development.

- **Project owner (jsw2a):** defined the project and wrote the brief for the rebuild, required independent verification against FDA's own files, directed the data audit, set the privacy and licensing standards, and approved the release.
- **AI assistance:** Anthropic's Claude Code wrote the code, ran the audits and tests, and drafted the documentation, under that direction and review.

The audit was AI-assisted, not a third-party certification. See [Development history](DEVELOPMENT.md).

## Run locally

Requires Node.js 22 or later.

```bash
npm install
npm run dev
```

Then open http://localhost:5173/PharmDB/. The committed dataset is used; no download is needed.

## Documentation

- [Technical overview](docs/technical-overview.md): architecture, commands, testing, deployment
- [Data pipeline](docs/data-pipeline.md): sources, validation, automation, failure handling
- [Audit](AUDIT.md) and [development history](DEVELOPMENT.md)
- [Data notice](NOTICE.md): FDA sources, terms, third-party licenses

## Limitations

- The data is as current as FDA's latest data file; FDA's online Orange Book can include later changes.
- Listed patent and exclusivity dates do not predict when a generic will reach the market.
- Biological products are not in the Orange Book (see FDA's *Purple Book*).
- GitHub's servers could not reach FDA's data files page, so the "is this FDA's latest file?" check shows as not verified there. The file itself is verified every week.
- PharmDB checks that it matches FDA's data; it cannot detect errors in FDA's data.

## Disclaimer and license

PharmDB is independent, not affiliated with or endorsed by FDA, and not medical, legal or investment advice. The code is under the [MIT License](LICENSE), copyright jsw2a. FDA data and third-party material are not covered by that license; see [NOTICE.md](NOTICE.md).
