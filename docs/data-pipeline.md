# FDA Orange Book data pipeline

This document describes how PharmDB turns FDA's Orange Book files into the dataset served by the website, how updates are automated, and what happens when something goes wrong.

## Sources

| Source | URL | Used for |
| --- | --- | --- |
| Orange Book data files (ZIP) | https://www.fda.gov/media/76860/download (linked from the [Orange Book Data Files](https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files) page) | `products.txt`, `patent.txt`, `exclusivity.txt` |
| Patent use codes | https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm | Use-code definitions shown next to patents |
| Exclusivity codes | https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm | Exclusivity definitions |

The three text files are tilde (`~`) delimited ASCII. Their columns are documented on FDA's data files page and are mirrored exactly in `src/data/parse.ts` (`PRODUCTS_HEADER`, `PATENT_HEADER`, `EXCLUSIVITY_HEADER`).

## Running it

```bash
npm run data:update
```

| Option | Effect |
| --- | --- |
| *(none)* | Download from FDA; rebuild if the ZIP or published code definitions changed |
| `--force` | Rebuild even if the checksum is unchanged (e.g. after changing the parser or schema) |
| `--zip PATH` | Use a local copy of the FDA ZIP instead of downloading |
| `--skip-codes` | Do not download code definitions; reuse the ones in `public/data/codes.json` |

Inside a network that requires an HTTPS proxy, run Node with `NODE_USE_ENV_PROXY=1` so that its built-in `fetch` honours `HTTPS_PROXY`.

## Steps

The implementation is `scripts/update-data.ts`.

1. **Download.** Fetch the ZIP (three attempts with exponential backoff, 120-second timeout). The file name comes from FDA's `Content-Disposition` header (for example `EOBZIP_2026_10.zip`; anything that is not a plain file name is ignored) and the publication time from `Last-Modified`. A copy is kept in `data/raw/` (git-ignored) so the independent verifier can check the same file.
2. **Change detection.** Compute the SHA-256 of the ZIP. Checksums are used instead of dates because they are exact and do not depend on FDA's headers. Even when the ZIP and schema version are unchanged, continue to refresh the independently maintained code lists (unless `--skip-codes` was explicitly supplied).
3. **Extract and parse.** Unzip in memory ([fflate](https://github.com/101arrowz/fflate)) and parse each file. Parsing fails on:
   - a header that differs from FDA's documented columns;
   - a row with the wrong number of fields;
   - an application type other than `N`/`A`, an application number that is not six digits, or a product number that is not three digits;
   - a date that is not a real calendar date (`Feb 30` is rejected), except the documented `Approved Prior to Jan 1, 1982`;
   - RLD/RS values other than `Yes`/`No`, flags other than `Y`/blank, a marketing type other than `RX`/`OTC`/`DISCN`;
   - a patent number that is not a 5–8 digit utility number or `RE` reissue, optionally followed by `*PED`.
4. **Validate the whole dataset** (`src/data/validate.ts`):
   - at least 30,000 products, 10,000 patent rows, and 1,000 exclusivity rows;
   - no duplicate application/product keys, and every product has an ingredient and trade name;
   - every patent and exclusivity row joins to a listed product (up to 0.5% orphans are tolerated as warnings; more is an error);
   - no file shrinks by more than 10% compared with the previously published dataset.
5. **Code definitions.** Download both FDA code lists and parse their tables. Fresh lists *replace* the previous definitions, so a definition FDA corrected or withdrew is never kept. If either download fails or looks incomplete (fewer than 1,000 use codes or 20 exclusivity codes), the previous definitions are kept, `codeDefinitions.retrievedAt` keeps its old date, and a warning is logged. FDA's pages contain literal `<` and `>` in definitions (for example `EGFR<60 ML/MIN`); as in HTML, only `<` followed by a letter starts a tag. Only codes referenced by the data (plus base exclusivity codes such as `NCE`, `ODE`, `PED`) are published. If the ZIP is unchanged and these published definitions are unchanged (or could not be refreshed), exit with `changed=false` unless forced. A code-only change rebuilds and publishes the dataset with the same ZIP provenance and a new processing timestamp so the browser does not cache stale definitions.
6. **Encode and stage.** Write `orangebook.json`, `codes.json`, and `meta.json` to `public/data.staging/`. Rows are sorted deterministically so identical input produces identical output.
7. **Verify.** Read the staged files back, decode them, and confirm the counts match what was parsed.
8. **Swap.** Rename `public/data` to `public/data.previous`, rename staging to `public/data`, then delete the backup. If the second rename fails, the backup is restored.

## Output files

| File | Contents |
| --- | --- |
| `meta.json` | Source URL, FDA file name, `Last-Modified`, SHA-256, download time, processing time, row counts, latest approval and patent submission dates |
| `orangebook.json` | Products, patents, and exclusivities in a column-oriented, dictionary-encoded format (`src/data/encode.ts`). About 4 MB raw, 0.8 MB gzipped |
| `codes.json` | Patent use code and exclusivity code definitions referenced by the data |
| `verification.json` | Report of the independent verifier for this dataset (shown on the Methodology page under "Data integrity") |

Transformations are limited to: leading/trailing spaces trimmed from every field (FDA's `products.txt` has a few, e.g. strength `10MG `); dates → ISO `YYYY-MM-DD`; `Yes`/`No` and `Y`/blank → booleans; `DF;Route` split into dosage form and route. All text is otherwise exactly as FDA publishes it. FDA's files contain a few exact duplicate rows (74 exclusivity rows in `EOBZIP_2026_10.zip`); they are kept in the data, and application pages show each fact once.

## Independent verification

`scripts/verify_dataset.py` is a second, independent implementation used as a quality gate. It is written in Python (standard library only) and shares no code with the TypeScript pipeline or the app. It:

- reads the FDA ZIP itself and decodes `public/data/orangebook.json` with its own decoder;
- reconciles every product, patent, and exclusivity row with FDA's rows as multisets, after applying only the documented transformations, reporting any missing, unexpected (fabricated), or altered record;
- checks the ZIP's SHA-256 and size against `meta.json`, recomputes every count in `meta.json`, and checks identifiers, referential integrity, and `*PED` rows;
- parses FDA's code-list pages with Python's HTML parser and checks that every published definition is identical to FDA's, that none is invented, and that none in use is omitted;
- recomputes every Analytics-page figure (`--stats-json`); `e2e/data-accuracy.spec.ts` compares these with what the built site shows;
- with `--check-latest`, finds the ZIP that FDA's landing page links to and records whether it is the published file, with the time of the check.

Two questions are kept apart. *Does the published data equal a particular FDA file?* is answered by the reconciliation, and stays true for that file. *Is that file FDA's latest release?* is answered only at the moment of the `--check-latest` check and can become false when FDA publishes a new file; the report and the Methodology page show it as "checked at <time>", not as a permanent fact. Likewise, code definitions are reported as verified only when FDA's code-list pages were actually fetched and compared in that run; if they could not be reached, the check is recorded as NOT VERIFIED, never as a pass.

```bash
python3 -I scripts/verify_dataset.py --zip data/raw/EOBZIP_2026_10.zip --check-latest --report public/data/verification.json
python3 -I scripts/verify_dataset.py --download          # find the ZIP via FDA's landing page
python3 -I scripts/verify_dataset.py --codes skip        # offline consistency checks only
```

Exit status 0 means every check passed, 1 means at least one failed, 2 means the FDA source could not be read. `tests/unit/verifier.test.ts` proves it fails on deliberately corrupted data. After a local `npm run data:update`, run it with `--report public/data/verification.json`; `npm test` checks that the committed report belongs to the committed dataset.

## Automation (GitHub Actions)

`.github/workflows/update-data.yml`

- **Triggers:** every Monday at 07:23 UTC, and manually via *Run workflow* (with an optional *force* checkbox).
- **Job `update`** (permission: `contents: write` only): checks out `main`, runs the pipeline, then runs the independent verifier against the downloaded file, also when nothing changed, so the live data is re-audited weekly. Only if the pipeline reports `changed=true` does it run the full unit test suite (which includes `tests/unit/published-data.test.ts`, re-validating the new files and the verification report) and a production build. If all pass, it commits `public/data` as `github-actions[bot]` and pushes to `main`. The verifier's `--check-latest` check fails the run before any commit if FDA's landing page links to a different file than the one downloaded (for example, if FDA moved the download link). The verification report is uploaded as a run artifact.
- **Job `deploy`** (permissions: `contents: read`, `pages: write`, `id-token: write`): calls `.github/workflows/deploy.yml` to rebuild and publish GitHub Pages. (Pushes made with the workflow token do not trigger other workflows, so the deploy is called explicitly.)

All workflows default to no permissions and grant each job only what it needs. Because `update-data.yml` declares `contents: write` itself, the repository-wide *Workflow permissions* setting can stay at the default *Read repository contents*. A branch-protection rule on `main` that blocks direct pushes would block the bot's commit.

### Failure behaviour

| Failure | Result |
| --- | --- |
| FDA unreachable / download error | Job fails; nothing committed; site unchanged |
| Malformed or truncated files | Parser or validation error; nothing committed; site unchanged |
| Code-definition pages unreachable | Pipeline warning; previous definitions kept (with their original retrieval date); the verifier records the definitions check as NOT VERIFIED and the Methodology page says so; data update proceeds |
| Independent verification fails | Job fails before commit; site unchanged; report uploaded as an artifact |
| FDA code definition changed without a new data file | Pipeline refreshes definitions and triggers the normal independent verification, tests, build and deployment |
| FDA's landing page links to a different file | Verification fails before commit; site unchanged; check the download URL in `scripts/update-data.ts` |
| FDA's landing page unreachable (but the file downloaded) | Latest-release check recorded as NOT VERIFIED; update proceeds |
| FDA changes the file format (columns, encoding, date format) | Strict parsers reject the file; nothing committed; update the parsers, the verifier, and fixtures together, then run with *force* |
| Tests or build fail with new data | Job fails before commit; site unchanged |
| Deploy fails after commit | New data is in the repository; re-run *Deploy to GitHub Pages* |

GitHub notifies the repository owner by email when a scheduled workflow fails. The website's "Last successful update" date is `processedAt` from `meta.json`, so a stale date is also a visible signal.

### Turning automation on and off

Both automated workflows are switched off by default with repository variables, so a copy of the repository (for example a private staging copy) can never publish a site or commit data by accident. With a variable unset, a triggered run starts but its jobs are skipped.

| Variable (Settings → Secrets and variables → Actions → Variables) | Controls |
| --- | --- |
| `PAGES_DEPLOY_ENABLED` = `true` | `deploy.yml` builds and publishes GitHub Pages (push to `main`, manual run, or after a data update) |
| `DATA_UPDATES_ENABLED` = `true` | `update-data.yml` downloads, verifies, and commits new FDA data (weekly and manual runs) |

`ci.yml` (lint, typecheck, unit tests, verifier, build, browser tests) always runs and never publishes anything. To pause automation, delete the variable or set it to anything other than `true`.

GitHub automatically disables scheduled workflows in a public repository after 60 days without repository activity (see GitHub's documentation on disabling and enabling workflows). The bot's data commits count as activity, but if FDA publishes nothing new for 60 days the schedule can still be disabled. To check, open **Actions → Update FDA Orange Book data**: a disabled workflow shows a banner with an **Enable workflow** button. The website's "Last successful update" date is the visible signal that updates have stopped.

### Manual update

1. Open **Actions → Update FDA Orange Book data → Run workflow**.
2. Tick *force* only if you need to rebuild an unchanged file (for example after a parser change).

Or locally: `npm run data:update`, then `python3 -I scripts/verify_dataset.py --zip data/raw/<file>.zip --report public/data/verification.json`, review the diff of `public/data/meta.json`, run `npm test`, and commit.
