# PharmDB data and release audit

| | |
| --- | --- |
| Audit date | 2026-12-06 |
| Audited version | The rebuilt site as first completed, before the fixes in section 5. Its development history is kept in a private repository and is not part of this one. |
| Remediation | The fixes in section 5 and the publication changes in section 11. All of them are included in this repository's initial commit. |
| Auditor | An AI coding agent (Claude Code), working in a cloud sandbox at the repository owner's direction. It worked separately from the session that built the site, but it is not a human reviewer or a third party. |

Classifications: **PASS** (checked and correct), **FAIL** (checked and wrong), **PARTIALLY VERIFIED** (some evidence, gaps stated), **NOT VERIFIED** (not checked or not checkable here). "Local" means run in the audit sandbox; "GitHub Actions" means an actual workflow run on GitHub.

## Summary

The published dataset matches FDA's Orange Book file **exactly**: every one of the 48,990 product, 22,599 patent, and 2,462 exclusivity rows was reconciled one-for-one by a new verifier that shares no code with the pipeline. All figures the previous session reported are correct, and no newer FDA file exists as of the audit date.

The audit found and fixed **four substantive accuracy defects** in how data was displayed or derived (truncated patent use code definitions for 5 applications, overstated patent flags for 19 patent listings including Ozempic and Mounjaro, duplicated exclusivity rows, and a cache-versioning bug), plus pipeline hardening issues. It added the independent verifier as a permanent gate in CI, deployment, and the weekly update.

**Release readiness:** the application and data are ready. Publication was prepared as a new repository containing only reviewed files (section 8). The first real GitHub Pages deploy and data-update runs had not happened when this was written, so they are NOT VERIFIED.

## 1. Official FDA sources and checksums

| Source | URL | Retrieved (UTC) |
| --- | --- | --- |
| Orange Book Data Files page | https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files | 2026-12-06 15:13 |
| Data ZIP (linked from that page) | https://www.fda.gov/media/76860/download?attachment | 2026-12-06 15:13, again 15:18 and 15:22 |
| Patent use codes | https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm | 2026-12-06 |
| Exclusivity codes | https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm | 2026-12-06 |
| Orange Book Preface (TE codes) | https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface | 2026-12-06 |

| File | Bytes | SHA-256 |
| --- | --- | --- |
| `EOBZIP_2026_10.zip` (`Content-Disposition`), `Last-Modified: Fri, 13 Nov 2026 16:03:15 GMT` | 1,104,034 | `d4dbc9d85df4fbd78c5e448f130a55b05054f529d2054a46df10735437792241` |
| `products.txt` | 7,532,408 | `02274827ecc0e63ae63cc0cfec9e755bcd947c144b2b7b4e66fe585db139cfa0` |
| `patent.txt` | 1,250,294 | `ae5e64d61b4ae1ea9ea1c3a86e4ec49141bba81b1f9e3078f763a46b9c8e0352` |
| `exclusivity.txt` | 79,161 | `d55f21a5dd081058761a0ed95e11ca935760240b4b58ad6a13ebc024c7566d23` |

**Newer data: none available (PASS).** On 2026-12-06 FDA's download link and landing-page link both serve `EOBZIP_2026_10.zip` with the checksum above, identical to the published dataset. "Published November 13, 2026" is FDA's HTTP `Last-Modified` header, which is how the site labels it; FDA states no other publication date for the file.

## 2. Verification of the previously reported figures

Counted independently from FDA's raw files (header excluded; the last line of each file has no trailing newline):

| Figure | Reported | Independent count | Result |
| --- | --- | --- | --- |
| Dataset | `EOBZIP_2026_10.zip` | same file, same SHA-256 | PASS |
| Products | 48,990 | 48,990 | PASS |
| Applications | 27,493 | 27,493 (5,551 NDA, 21,942 ANDA) | PASS |
| Patent rows | 22,599 | 22,599 | PASS |
| Distinct patents (`*PED` suffix folded) | 6,582 | 6,582 | PASS |
| Exclusivity rows | 2,462 | 2,462 | PASS |
| Distinct ingredients, latest approval, latest patent submission | 2,764; 2026-11-10; 2026-11-12 | same | PASS |

## 3. Dataset reconciliation

Method: `scripts/verify_dataset.py`, written for this audit in Python (standard library only). It shares no code with the TypeScript pipeline (`scripts/update-data.ts`, `src/data/*`) or the app (`src/lib/*`): it reads the FDA ZIP itself, decodes `public/data/orangebook.json` with its own decoder, parses FDA's code pages with Python's HTML parser, and compares records as multisets after applying only the documented transformations (trim surrounding spaces; FDA dates to ISO; "Approved Prior to Jan 1, 1982" to null; Yes/No and Y/blank to booleans; split "DF;Route"). Final run (local, 2026-12-06, against the downloaded ZIP and live FDA code pages): **20 PASS, 0 FAIL, 1 WARNING**.

| Check | Result | Detail |
| --- | --- | --- |
| Products: every published record equals an FDA record and vice versa | PASS | 48,990 / 48,990 matched; 0 missing; 0 not in FDA's file |
| Patent rows | PASS | 22,599 / 22,599 matched; 0 missing; 0 unexpected |
| Exclusivity rows | PASS | 2,462 / 2,462 matched; 0 missing; 0 unexpected |
| Duplicates | PASS (with FDA warning) | Product keys unique. FDA's own `exclusivity.txt` contains 74 exact duplicate rows (8 applications); they are carried through unchanged, which the multiset check proves |
| Application identifiers and product relationships | PASS | All `N`/`A` + 6-digit application + 3-digit product; every patent and exclusivity row links to a listed product; patents appear only on NDAs |
| Patent numbers and expiration dates | PASS | All well-formed (utility or `RE` reissue, optional `*PED`); every expiration date equals FDA's (part of the row match) |
| Pediatric exclusivity (`*PED`) | PASS | 2,343 rows; all sit on a patent listed for the same product, and all expire exactly six months after it |
| Delist flags, drug substance/product flags, use codes | PASS | Equal to FDA for every row (part of the row match) |
| Therapeutic equivalence codes | PASS | 21 distinct codes (bases AA, AB, AN, AO, AP, AT, BC, BD, BP, BS, BX), equal to FDA for every product; all 15 TE descriptions in `src/lib/reference.ts` appear verbatim in FDA's Preface |
| Patent use code definitions | **FAIL → fixed → PASS** | 7 of 2,865 definitions were truncated (see defect D1). After the fix all 2,865 are identical to FDA's list; none invented; none in use omitted; 0 used codes lack an FDA definition |
| Exclusivity code definitions | PASS | 497 published, all identical to FDA's list. The short group labels on the Analytics page are fair abbreviations of FDA's text; `RTO` was narrowed and is now "Rx-to-OTC switch or OTC use" |
| `meta.json` counts and dates | PASS | All 8 counts and both dates equal the independent recount |
| Leading/trailing spaces | Documented | 35 fields in 29 FDA product rows (e.g. Zohydro ER strength `10MG `) are trimmed; previously undocumented, now stated on the Methodology page |
| Field meanings in the glossary | PASS | Drug substance/product flags, delist flag, `*PED`, RLD/RS match FDA's field descriptions on the data files page |

Grouping: products are grouped into applications in the browser. Correct grouping was verified through the rendered pages in section 4 (every product row, patent row and exclusivity row of 31 applications appears under the right application) and the Analytics comparison below.

**Dashboard statistics (PASS).** The verifier independently recomputes every Analytics figure, and `e2e/data-accuracy.spec.ts` compares them with the tables and tiles rendered by the built site. Result as of 2026-12-06: exact match. Values: products 24,869 Rx / 791 OTC / 23,330 discontinued; 6,248 unexpired listed patents; 1,310 NDAs with an unexpired patent; 578 NDAs with unexpired exclusivity; approvals by year 1985–2026 (2026: 79 NDA, 598 ANDA, partial year); patent expirations by year 2026–2040 (2026: 46, 2027: 439, …); unexpired exclusivities led by ODE 305, NCE 170, I 84, PED 77; leading NDA holder Baxter Healthcare Corp (80), leading ANDA holder Aurobindo Pharma Ltd (450); leading route Oral (17,764 marketed products). The comparison runs in CI on every push.

## 4. Representative drug verification (actual website)

Method: `scripts/audit-representative-drugs.mjs` loads each application page of the production build (served at `/PharmDB/` like GitHub Pages) in Chromium and compares it with rows parsed directly from FDA's text files: heading (all trade names), every product row (trade name, strength, dosage form and route, TE code, approval date, RLD, RS, status), every patent row (number, expiration, product, use code, FDA's definition text, drug substance/product and delist flags per product), every distinct exclusivity row (code, FDA definition, product, expiration), and the presence of the "not generic entry dates" notice. It was also run against the build as first completed, to show it detects real errors.

Result: **39 / 39 PASS** on the corrected build (31 applications + 8 biologic searches); **8 FAIL** on the build as first completed, each explained by defects D1–D3.

| # | Application | Name on site | Why selected | FDA rows (products / patents / exclusivities) | Rows shown (products / patent groups / exclusivities) | As first completed | Now |
|---|---|---|---|---|---|---|---|
| 1 | N209637 | OZEMPIC | Ozempic: 52 delist-flagged patent rows | 7 / 92 / 4 | 7 / 22 / 4 | FAIL | PASS |
| 2 | N215256 | WEGOVY, WEGOVY HD, WEGOVY FLEXTOUCH | Wegovy injection | 12 / 115 / 14 | 12 / 11 / 14 | PASS | PASS |
| 3 | N218316 | WEGOVY | Wegovy (second NDA) | 4 / 34 / 8 | 4 / 9 / 8 | PASS | PASS |
| 4 | N215866 | MOUNJARO (AUTOINJECTOR), MOUNJARO, MOUNJARO KWIKPEN | Mounjaro | 24 / 480 / 42 | 24 / 8 / 42 | FAIL | PASS |
| 5 | N217806 | ZEPBOUND (AUTOINJECTOR), ZEPBOUND, ZEPBOUND KWIKPEN | Zepbound | 24 / 348 / 78 | 24 / 8 / 78 | PASS | PASS |
| 6 | N202155 | ELIQUIS | Eliquis | 3 / 25 / 6 | 3 / 4 / 6 | PASS | PASS |
| 7 | N021366 | CRESTOR | Crestor | 4 / 0 / 0 | 4 / 0 / 0 | PASS | PASS |
| 8 | N020702 | LIPITOR | Lipitor | 4 / 0 / 0 | 4 / 0 / 0 | PASS | PASS |
| 9 | N204629 | JARDIANCE | Jardiance | 2 / 64 / 5 | 2 / 27 / 5 | PASS | PASS |
| 10 | N206111 | SYNJARDY | Synjardy: use code U-3193 corrected in this audit | 4 / 120 / 8 | 4 / 25 / 8 | FAIL | PASS |
| 11 | N212614 | TRIJARDY XR | Trijardy XR: use code U-3192 corrected in this audit | 4 / 119 / 0 | 4 / 28 / 0 | FAIL | PASS |
| 12 | N214787 | VEKLURY | Veklury: COVID-19 use codes corrected; mixed Rx/discontinued | 2 / 71 / 12 | 2 / 32 / 12 | FAIL | PASS |
| 13 | N213051 | RYBELSUS, OZEMPIC | Rybelsus / oral semaglutide: product-specific drug-substance flags | 6 / 73 / 6 | 6 / 17 / 6 | FAIL | PASS |
| 14 | N022406 | XARELTO | Xarelto | 4 / 13 / 0 | 4 / 2 / 0 | PASS | PASS |
| 15 | N020866 | CYCLOSET | Cycloset: 120 patent use codes, the most of any application | 1 / 126 / 0 | 1 / 13 / 0 | PASS | PASS |
| 16 | N217660 | TRIKAFTA (COPACKAGED) | Trikafta (co-packaged) | 2 / 148 / 9 | 2 / 34 / 9 | PASS | PASS |
| 17 | N207921 | QVAR REDIHALER | Qvar Redihaler: delist flags | 2 / 32 / 0 | 2 / 17 / 0 | PASS | PASS |
| 18 | N201281 | JENTADUETO | Delist flag set for only some products | 3 / 54 / 6 | 3 / 18 / 6 | FAIL | PASS |
| 19 | N020610 | COLAZAL | Colazal: discontinued NDA with *PED rows | 1 / 4 / 0 | 1 / 4 / 0 | PASS | PASS |
| 20 | N202880 | ZOHYDRO ER | Zohydro ER: discontinued; FDA strengths carry trailing spaces | 6 / 96 / 0 | 6 / 16 / 0 | PASS | PASS |
| 21 | A209898 | APIXABAN | Generic apixaban ANDA (AB-rated) | 2 / 0 / 0 | 2 / 0 / 0 | PASS | PASS |
| 22 | A077575 | ATORVASTATIN CALCIUM | Generic atorvastatin ANDA (AB-rated) | 4 / 0 / 0 | 4 / 0 / 0 | PASS | PASS |
| 23 | A079167 | ROSUVASTATIN CALCIUM | Generic rosuvastatin ANDA (AB-rated) | 4 / 0 / 0 | 4 / 0 / 0 | PASS | PASS |
| 24 | A212330 | EMPAGLIFLOZIN | Generic empagliflozin ANDA | 2 / 0 / 0 | 2 / 0 / 0 | PASS | PASS |
| 25 | A076477 | ATORVASTATIN CALCIUM | Discontinued generic atorvastatin ANDA | 4 / 0 / 0 | 4 / 0 / 0 | PASS | PASS |
| 26 | A060002 | V-CILLIN | V-Cillin: approved prior to Jan 1, 1982 | 1 / 0 / 0 | 1 / 0 / 0 | PASS | PASS |
| 27 | N017031 | OPILL | Opill: over-the-counter NDA | 1 / 0 / 1 | 1 / 0 / 1 | PASS | PASS |
| 28 | A061904 | ERYTHROMYCIN ETHYLSUCCINATE | BX-rated product | 1 / 0 / 0 | 1 / 0 / 0 | PASS | PASS |
| 29 | N021196 | XYREM | Xyrem: orphan drug exclusivity | 1 / 14 / 2 | 1 / 13 / 2 | PASS | PASS |
| 30 | N204026 | POMALYST | Pomalyst: FDA lists identical exclusivity rows twice | 4 / 24 / 16 | 4 / 6 / 12 | FAIL | PASS |
| 31 | N022225 | BRIDION | Reissue patent RE44733 with *PED | 2 / 4 / 4 | 2 / 2 / 4 | PASS | PASS |
| 32 | Search "HUMIRA" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 33 | Search "KEYTRUDA" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 34 | Search "LANTUS" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 35 | Search "HUMALOG" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 36 | Search "TRULICITY" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 37 | Search "ENBREL" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 38 | Search "GENOTROPIN" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |
| 39 | Search "NOVOLOG" | — | biologic (BLA) - must not appear | not in FDA file | 0 results | PASS | PASS |

Notes: "patent groups" are the table rows (one per patent number and expiration date; FDA repeats a patent once per product and use code). Lantus, Humalog, Novolog (insulins) and Genotropin (somatropin) moved to biologics licensing in March 2020 and are correctly absent; no insulin, somatropin, adalimumab, pembrolizumab, dulaglutide, or etanercept ingredient appears in FDA's file or PharmDB. The site states that biologics are covered by FDA's Purple Book, not the Orange Book. **Biologics: PASS.**

**No implied generic entry dates: PASS.** Every page with patents or exclusivities shows the "Listed dates are not generic entry dates" notice; the wording "latest listed date" is used throughout; a search of the source for "generic launch", "loss of exclusivity", "patent cliff", and similar found only the disclaimer text that rules them out.

## 5. Defects discovered and corrected

| ID | Severity | Defect | Fix | Evidence |
| --- | --- | --- | --- | --- |
| D1 | High (wrong medical/regulatory text) | Patent use code definitions were truncated: FDA's HTML contains literal `<` and `>` (e.g. `(EGFR<60 ML/MIN/1.73 M2) BY … IF EGFR>=45`) and the pipeline's `<[^>]+>` "tag" regex deleted the text between them. 7 codes, 27 patent rows, 5 applications: Synjardy, Synjardy XR (U-3193), Trijardy XR (U-3192), Symtuza (U-2978), Veklury (U-3831/3832/3835/3836). Example shown on the site: "…RENAL IMPAIRMENT (EGFR=45 ML/MIN…" instead of FDA's full text. Also `&amp;` was decoded first, which would double-decode `&amp;lt;` | Only `<` followed by a letter starts a tag (the HTML rule); `&amp;` decoded last; `codes.json` regenerated by a real pipeline run (`orangebook.json` byte-identical) | Unit regression test with FDA's verbatim rows; verifier code check; e2e check on Trijardy XR |
| D2 | High (overstated patent facts) | Drug substance, drug product, and delist flags were OR-ed across products in the patent table, so a flag FDA set for some strengths was shown for all. 19 patent listings in FDA's data, including Ozempic (N209637), Mounjaro (N215866), Rybelsus/oral semaglutide (N213051), Jentadueto (N201281, delist) | Rows now show "Yes" only when the flag applies to every listed product, otherwise "Yes (product 004, 005, 006)" | Unit test; site audit; e2e regression; axe scan of the page |
| D3 | Medium (confusing duplicates) | FDA lists 74 exclusivity rows twice; application pages showed each twice (e.g. Pomalyst: 16 rows for 12 facts) | Display shows each (code, product, date) once; data unchanged and documented | Site audit; e2e regression |
| D4 | Medium (stale data risk) | Data files were cache-busted by the FDA ZIP checksum only, so reprocessing the same ZIP (as needed for D1) or refreshed code definitions could be served from browser cache | Versioned by `processedAt` | Code review |
| D5 | Medium (pipeline) | When FDA's code lists were fetched successfully, old definitions were still merged underneath, so corrected or withdrawn definitions (including D1's) could persist indefinitely | Fresh lists replace old ones; old ones are only a fallback when FDA is unreachable (and keep their old retrieval date) | Unit tests for both paths |
| D6 | Medium (security hardening) | The FDA `Content-Disposition` file name was used unsanitized in a file path (path traversal) and interpolated into a shell command in the workflow (script injection). Exploiting it would require FDA or a TLS man-in-the-middle to send a hostile header | File name must be a plain name; workflow passes it via an environment variable | Unit test |
| D7 | Low (least privilege) | `update-data.yml` granted `pages: write` and `id-token: write` to the job that runs third-party npm code and the pipeline; `deploy.yml` granted Pages permissions to its build job | Workflows default to `permissions: {}`; each job gets only what it needs | Parsed with PyYAML; CI run |
| D8 | Low (docs) | README told users to switch the repository to "Read and write" workflow permissions (unnecessary, broadens every workflow); the Methodology page said text is "exactly as FDA publishes it" without mentioning trimming; README called the site live before it was deployed; DEVELOPMENT.md said no workflow had run | Corrected | — |
| D9 | Low (detection gap) | The pipeline downloads a fixed FDA URL; if FDA posted a release under a new link, it would be reported as "unchanged" | The verifier's latest-release check (`--check-latest`, part of the update gate) finds the ZIP through FDA's landing page and fails the run before any commit if it differs | Local run |

## 6. Test and build results

All commands below were actually run. Local runs used a clean `npm ci` (Node 22.23.5, npm, Python 3) in the audit sandbox.

| Check | Where | Result |
| --- | --- | --- |
| `npm ci` (clean install) | Local and GitHub Actions | PASS |
| `npm run lint` | Local and GitHub Actions | PASS, no findings |
| `npm run typecheck` | Local and GitHub Actions | PASS |
| `npm test` (Vitest) | Local and GitHub Actions | PASS, 71/71 tests in 7 files (was 53; new: verifier mutation tests, pipeline failure modes, code-list fallback, file-name sanitizing, parser regression, partial flags, verification report) |
| Independent verifier, full reconciliation | Local | PASS, 20 checks passed, 1 warning (FDA's duplicate rows) |
| Independent verifier, offline consistency | Local and GitHub Actions | PASS, 12 passed, 2 not verified by design (no ZIP, codes skipped) |
| `npm audit` | Local; also in CI's `npm ci` | PASS, 0 vulnerabilities |
| `npm run build` (base `/PharmDB/`) | Local and GitHub Actions (e2e) | PASS; JS 367.5 kB (112.5 kB gzipped) |
| `npm run test:e2e` (Playwright, desktop Chrome and Pixel 7, axe WCAG 2.1 AA) | Local and GitHub Actions | PASS, 49 passed, 3 skipped by design (tests that run on one viewport only), 0 flaky |
| Accessibility (axe, serious/critical) | Same | PASS on 7 pages × 2 viewports, including the new Data integrity section and partial-flag cells |
| Visual check | Local screenshots | PASS: Data integrity and partial flags render correctly on desktop and phone; no console errors or warnings. README screenshots regenerated from the current build are byte-identical to the committed ones |
| GitHub CI on the remediation commit | GitHub Actions (private development repository) | PASS (all steps) |

GitHub Pages compatibility: the e2e suite runs against `vite preview` with base `/PharmDB/`, hash routes give working deep links, and data URLs use `import.meta.env.BASE_URL`. **PARTIALLY VERIFIED**: correct under the same base path locally; never deployed to GitHub Pages.

## 7. Automated update verification

| Requirement | Evidence | Result |
| --- | --- | --- |
| Detects new FDA datasets | SHA-256 of the downloaded ZIP vs `meta.json` (local real-download run: "identical… nothing to do", `changed=false`). New latest-release check via FDA's landing page (local run: same file) | PARTIALLY VERIFIED (no new FDA release occurred to observe) |
| Downloads, processes, validates | Local real run with `--force`: download, parse, validate, stage, read back, swap, `changed=true` | PASS (local) |
| Independently validates new data | Verifier gates the commit in `update-data.yml`; its report is committed and shown on the site; mutation tests prove it fails on 9 kinds of corruption | PASS (local); workflow step NOT VERIFIED on GitHub |
| Preserves the previous dataset on failure | Local run with FDA unreachable: 3 retries, exit 1, `public/data` byte-identical. Unit tests: validation failure, truncated ZIP, HTML error page instead of ZIP, missing file, changed column header; no staging/backup directories left behind | PASS (local) |
| Unchanged data | Local real run: no rewrite, step summary written, `changed=false` | PASS (local) |
| Outdated/unavailable code definitions | Unit tests: unreachable or incomplete FDA lists keep previous definitions (and retrieval date); fresh lists replace them. Verifier fails if published definitions differ from FDA's | PASS (local) |
| Rebuild and redeploy after success | `update-data.yml` calls `deploy.yml` with `ref: main` when `changed=true`; tests and build gate the commit | NOT VERIFIED (never run on GitHub) |
| Manual updates | `workflow_dispatch` with optional `force` | NOT VERIFIED on GitHub (configuration reviewed) |
| Minimum permissions | `{}` by default; update job `contents: write`; deploy jobs `pages: write` + `id-token: write`; CI `contents: read`. No repository setting change needed | PASS (review) |
| Action versions | `checkout@v7`, `setup-node@v7`, `upload-artifact@v7`, `configure-pages@v6`, `upload-pages-artifact@v5`, `deploy-pages@v5` all exist (tags checked); the first two ran successfully in CI | PASS |

Known behaviour to be aware of: if FDA changes a code definition without publishing a new data file, the weekly verification fails until someone runs the update manually with *force*. GitHub disables scheduled workflows in public repositories after 60 days without repository activity; FDA's monthly releases produce data commits, so this should not trigger, but check the Actions tab if updates stop.

## 8. Privacy and publication

The development repository's history was reviewed before publication. It contained personal contact details of the owner, links to private AI-assistant sessions, configuration and identifiers for a previous hosting setup, and about 69 MB of legacy data files from the previous version. No secrets (API keys, tokens, passwords, `.env` files) were found in the current files or the history.

Instead of rewriting that history, the public repository was created as **a new repository with a single initial commit** containing only files on a reviewed allowlist (`publication/allowlist.txt`). The development history, its pull request, and its workflow runs remain in a private repository and were not copied. Before the commit was pushed:

- the exact files to be published were scanned (`scripts/disclosure-scan.mjs`) for e-mail addresses other than GitHub no-reply addresses, private session links and identifiers, private branch and pull-request references, legacy hosting configuration, local file paths, credential-like strings, and a private list of personal terms kept outside the repository; the scan also covers PNG metadata, the built website, and the commit message;
- the commit's author and committer were set to the owner's GitHub no-reply address and checked on GitHub after the push.

## 9. Remaining limitations

- The deploy and data-update workflows, the GitHub Pages site, the scheduled trigger, the bot's push to `main`, and a GitHub-run verification report are **NOT VERIFIED**: they cannot run until Pages is enabled and the repository variables that switch them on are set (see `docs/data-pipeline.md`). Until then the Data integrity section truthfully says the report came from "a local run (not in GitHub Actions)".
- Verification proves PharmDB matches FDA's files; it cannot detect errors in FDA's own data, and FDA's searchable Orange Book can be more current than the monthly data file. The site can lag a new FDA file by up to a week.
- The patent timeline's short label ("Drug substance") summarizes a patent across products; the patent table below it is the precise, per-product view.
- Applicant names are not reconciled across corporate families; historical counts exclude products FDA removed from the Orange Book (both documented on the site).
- The whole dataset (~0.9 MB gzipped) loads before search works.
- `scripts/audit-representative-drugs.mjs` is an audit tool, not part of CI; the CI-level guarantees come from the verifier, its mutation tests, and `e2e/data-accuracy.spec.ts`.

## 10. Release readiness

| Area | Assessment |
| --- | --- |
| Pharmaceutical data accuracy | PASS: exact record-level reconciliation, verified definitions, 31 applications checked on the rendered site |
| Regulatory framing (no generic-entry implications) | PASS |
| Software quality, accessibility, tests | PASS (local and GitHub CI) |
| Automated updates | PARTIALLY VERIFIED: logic and failure handling tested locally; first GitHub runs pending (verified on GitHub on 2026-12-07, see section 13) |
| Privacy | PASS for the published files (section 8); development history kept private |
| Deployment | NOT VERIFIED (verified on 2026-12-07, see section 13) |

**Verdict:** the application and its data are ready for public release. The remaining steps are the owner's: make the repository public, enable GitHub Pages (Settings → Pages → Source: **GitHub Actions**), set the repository variables `PAGES_DEPLOY_ENABLED` and `DATA_UPDATES_ENABLED` to `true`, run **Deploy to GitHub Pages**, and run **Update FDA Orange Book data** manually with *force* ticked. Then confirm that `https://jsw2a.github.io/PharmDB/` loads, that a search and a deep-linked application page work, and that the Methodology page shows "Verified … in GitHub Actions run" with a link.

## 11. Publication changes after the audit

These changes prepare the repository for public release. They do not change how data is parsed, encoded, or displayed, so the data reconciliation and representative-drug checks above were not repeated. The verifier was re-run in full.

| Change | Why |
| --- | --- |
| `deploy.yml` and `update-data.yml` jobs run only when the repository variables `PAGES_DEPLOY_ENABLED` / `DATA_UPDATES_ENABLED` are `true` | A copy of the repository (including a private staging copy) can never publish a site or commit data by accident |
| Verifier `--check-latest`: records whether FDA's landing page links to the published file, and when; it is part of the update gate (before commit) and replaces the separate freshness step | Keeps "matches this FDA file" separate from "this was FDA's latest file at time T" |
| Code-definition check records when it ran; the Methodology page says "Not verified" if FDA's lists were unreachable | Never presents older definitions as currently verified |
| `LICENSE` copyright holder `jsw2a`; new `NOTICE.md` (FDA sources, stated terms, unresolved redistribution questions, limitations, third-party assets) | Separates the MIT-licensed code from data and third-party material |
| Build writes `THIRD-PARTY-NOTICES.txt` (license texts of bundled packages, including the Inter font's OFL); the build fails if a bundled package is not covered | The minified bundle drops license comments |
| Publication allowlist, export script, and disclosure scan (`publication/allowlist.txt`, `scripts/publication-export.mjs`, `scripts/disclosure-scan.mjs`) with unit tests | Only reviewed files are published, and they are scanned first (section 8) |
| `AUDIT.md`, `DEVELOPMENT.md`: private commit IDs, branch names, run IDs, and the history-cleanup analysis removed | They refer to the private development repository |
| `og:url` set to the final site address; `docs/social-preview.png` (a real 1280 × 640 capture of the home page) | Repository and link previews |

### Results on the exact files to be published

All of the following were run locally on a fresh export of the allowlisted files (not on the development checkout), after a clean `npm ci`:

| Check | Result |
| --- | --- |
| `npm ci` | PASS, 0 vulnerabilities |
| `npm run lint`, `npm run typecheck` | PASS |
| `npm test` | PASS, 82/82 tests in 8 files |
| `npm run test:e2e` (desktop and mobile, axe) | PASS, 49 passed, 3 skipped by design |
| `BASE_PATH=/PharmDB/ npm run build` | PASS; output: `index.html`, `favicon.svg`, `THIRD-PARTY-NOTICES.txt`, one JS and one CSS bundle, 7 Inter font files, 4 data files; no source maps |
| Verifier, full (`--zip` + `--check-latest` + code lists) | PASS, 21 passed, 1 warning (FDA's duplicate rows); FDA's landing page linked to the published file |
| Static-server simulation of GitHub Pages under `/PharmDB/` | PASS: deep links and refreshes (application, search, compare), analytics, methodology, timeline, not-found route; no HTTP errors, no requests outside `/PharmDB/`, no console errors |
| Disclosure scan of the files, PNG metadata, built site, and commit message | PASS, no findings (the only e-mail addresses in the built site are third-party authors' addresses inside license texts, which must be reproduced) |

Not verified until the repository is public and the variables are set: the GitHub Pages deployment, the scheduled and manual data-update runs on GitHub, and a verification report produced in GitHub Actions.

## 12. Final release review

A final review of privacy, security, licensing, and presentation, done before the repository was made public. Data processing and display logic did not change, so the data audit above was not repeated.

| Change | Why |
| --- | --- |
| Workflows check out code with `persist-credentials: false`; the data update passes its write token only to the commit step | Third-party npm code in the update job no longer has the write token on disk |
| GitHub logo in the header replaced by a plain text link; screenshots and social preview regenerated | Avoids relying on GitHub's logo terms |
| Wording on the site and in the docs no longer calls all Orange Book content a "U.S. government work"; `NOTICE.md` documents a redistribution review of the code definitions (section 2 there) | Patent use code text is written by drug sponsors; the review's conclusion is stated as a judgment, not a legal certainty |
| The home page and page metadata no longer say "updated automatically" | Automated updates have not yet run in production |
| README shortened to a project introduction; the detail moved to `docs/technical-overview.md` | Presentation |
| Disclosure scan: telephone-number pattern added; personal terms matched as whole words | Fewer false negatives and false positives |

Results (local, on the final files): lint and type-check pass; 83/83 unit tests; 49 browser tests passed and 3 skipped by design (desktop and mobile, axe WCAG 2.1 AA); `npm audit` 0 vulnerabilities; the README and technical-overview Mermaid diagrams render; all relative links in the documentation resolve. The disclosure scan of the files, every commit and its metadata, the built website, and the CI logs found no personal information. The only CI log matches were GitHub's own runner paths, its temporary-directory identifiers, and the staging repository's name.

## 13. Publication (2026-12-07)

The repository was made public and both gated workflows were switched on. Results on GitHub:

| Check | Result |
| --- | --- |
| *Deploy to GitHub Pages*, started manually | Build and deploy jobs passed. All 16 files served at `jsw2a.github.io/PharmDB/` are byte-identical to a local build of the same commit |
| Live site, signed-out visitor, desktop and phone (iPhone 13 emulation) | 17 of 17 checks passed: home and navigation, search and filters (including after reload), application deep links and reload, timeline with the patent disclaimer, compare, analytics, Methodology and Data integrity, license notices, not-found page. No failed requests, no console errors, no requests to other hosts |
| *Update FDA Orange Book data*, started manually with *force* | Every step passed: FDA download (`EOBZIP_2026_10.zip`, sha256 `d4dbc9d85df4…`), pipeline validation, independent verifier (PASS 20, WARNING 1, NOT VERIFIED 1; products, patent rows, and exclusivity rows reconciled one-for-one with 0 missing and 0 altered; patent use code and exclusivity definitions identical to FDA's live lists), unit tests, build, commit by `github-actions[bot]`, automatic redeploy |
| Live Methodology page after the update | Shows "Verified Dec 7, 2026 in GitHub Actions run" with a link to the run. The four published data files on the site are byte-identical to the committed ones |
| Weekly schedule | Workflow active, schedule Mondays 07:23 UTC. No scheduled run had taken place at the time of writing |

**Not verified on GitHub:** whether the published file is the one FDA's data files page links to now. From GitHub's servers that page answered "404 Not Found"; the ZIP download itself worked. The same check passed outside GitHub on the same day (FDA links `EOBZIP_2026_10.zip`, `Last-Modified` 13 Nov 2026, identical checksum). The site reports this check as not verified rather than passed.
