# NOTICE: data sources, third-party material, and terms

PharmDB's own source code is licensed under the [MIT License](LICENSE). **The MIT License covers only PharmDB's code.** It grants no rights in the FDA data, in FDA's text, or in the third-party material described below, each of which comes with its own terms. This notice records where that material comes from, the terms that apply as far as they could be established, and the questions that remain open.

This notice is informational and is not legal advice.

## 1. FDA Orange Book data

| Item | Source | Where it appears |
| --- | --- | --- |
| Product, patent, and exclusivity records | *Orange Book Data Files* (ZIP of `products.txt`, `patent.txt`, `exclusivity.txt`), U.S. Food and Drug Administration: <https://www.fda.gov/drugs/drug-approvals-and-databases/orange-book-data-files> | `public/data/orangebook.json`, every page of the site |
| Patent use code definitions | FDA, *Patent Use Codes and Definitions*: <https://www.accessdata.fda.gov/scripts/cder/ob/results_patent.cfm> | `public/data/codes.json`, application pages |
| Exclusivity code definitions | FDA, *Exclusivity Codes and Definitions*: <https://www.accessdata.fda.gov/scripts/cder/ob/results_exclusivity.cfm> | `public/data/codes.json`, application pages |
| Therapeutic equivalence code descriptions and terminology | FDA, *Orange Book Preface*: <https://www.fda.gov/drugs/development-approval-process-drugs/orange-book-preface> | `src/lib/reference.ts`, application and methodology pages |

**Attribution.** Source: U.S. Food and Drug Administration, *Approved Drug Products with Therapeutic Equivalence Evaluations* (the Orange Book). The FDA file name, its SHA-256 checksum, FDA's `Last-Modified` date, and the date PharmDB retrieved it are recorded in `public/data/meta.json` and shown on the site's Methodology page.

**Applicable terms.** FDA's *Website Policies* page (<https://www.fda.gov/about-fda/about-website/website-policies>, "Content current as of 01/19/2024", read on 2026-12-06) states:

> Unless otherwise noted, the contents of the FDA website (www.fda.gov) — both text and graphics — are not copyrighted. They are in the public domain and may be republished, reprinted and otherwise used freely by anyone without the need to obtain permission from FDA. Credit to the U.S. Food and Drug Administration as the source is appreciated but not required.

The same page says FDA prefers links to copies, and recommends that a copy "lists the date that the material was copied and provides a link back to its source on the FDA website". PharmDB does this: every page links to FDA's sources, and the Methodology page shows the retrieval dates.

**No endorsement.** PharmDB is an independent project. It is not affiliated with, reviewed by, or endorsed by FDA or the U.S. government.

## 2. Redistribution review of the code definitions

This review was carried out on 2026-12-06 from FDA's own publications. It is not a legal opinion, and the questions below are **not definitively resolved**.

**What was found**

- **Same text on `www.fda.gov`.** FDA's *Orange Book Annual Edition* (46th edition, 2026, <https://www.fda.gov/media/71474/download>) prints the patent use code and exclusivity code definitions in its "Patent and Exclusivity Terms" addendum. Of the 2,865 patent use code definitions PharmDB publishes, 2,595 appear in that edition; the other 270 are codes FDA created after January 2026. FDA's monthly *Cumulative Supplement* (<https://www.fda.gov/media/72973/download>) refers readers to the `accessdata.fda.gov` lists as "the current complete list" of these terms.
- **`accessdata.fda.gov` is an FDA host.** Its code-list pages link to the same FDA *Website Policies* page quoted above. No copyright notice was found on those pages, in the Annual Edition, or in the Cumulative Supplement.
- **Patent use code text comes from drug sponsors.** The Annual Edition says patent information "as provided by the NDA holder on Form FDA 3542, will be published in the Orange Book" (21 CFR 314.53). The descriptions are short statements of approved uses that sponsors must supply so that FDA can publish them.

**Assessment and decision.** FDA publishes these definitions on `www.fda.gov` as part of the Orange Book, and FDA's stated policy places that content in the public domain unless otherwise noted. That supports redistribution with attribution. The remaining question is narrow. FDA's policy cannot waive rights that a sponsor might hold in text it wrote, and no FDA statement specifically about copyright in use code text was found. Because the descriptions are short, factual, and supplied for mandatory publication, this residual risk is judged to be **low but not zero**. PharmDB therefore keeps the definitions verbatim and unmodified, credits FDA as the source, links to FDA's official lists, and shows "Definition not published" whenever FDA publishes no definition.

**Conservative alternative, not adopted.** If this is ever judged insufficient, PharmDB can show only the factual codes (for example `U-3193`) and link each one to FDA's official list. That would mean dropping `patentUseCodes` from `public/data/codes.json`, removing the code-list download from the pipeline, and adding a validation check so that automated updates cannot bring the text back. Exclusivity code definitions could be kept: they describe exclusivities that FDA itself determines, although who drafted each description was not established.

**Other points**

1. **Trade names and company names** in the data may be trademarks of their owners. They appear only to identify products as FDA lists them; no affiliation or endorsement is implied.
2. **Outside the United States**, the public-domain status described above is a U.S. rule. The status of the material in other countries was not reviewed.

## 3. Limitations of the data

- PharmDB shows FDA's files as published, with only format normalization (trimmed surrounding spaces, ISO dates, Yes/No flags as booleans, "dosage form; route" split in two). It does not correct FDA's data. An independent verifier (`scripts/verify_dataset.py`) checks that every published record equals an FDA record; it cannot detect errors in FDA's own data.
- The data is only as current as the FDA file it was built from. FDA's searchable Orange Book can contain changes made after the data file was published. Whether the file was FDA's latest release was checked only at the time shown in the verification report.
- Patent and exclusivity expiration dates are dates FDA lists. **They are not predictions of when a generic or other competing product can or will be marketed**, which depends on litigation, patent term changes, delisting, settlements, forfeiture, and other factors not in the Orange Book.
- The Orange Book covers drugs approved under section 505 of the FD&C Act. It does not list biological products licensed under the Public Health Service Act (those are in FDA's *Purple Book*).
- PharmDB is a research tool. It is not medical, legal, or regulatory advice.

## 4. Third-party software and assets in the website build

| Component | License | How it is used |
| --- | --- | --- |
| React, React DOM, scheduler | MIT | Bundled in the site's JavaScript |
| React Router, cookie-es, @remix-run/route-pattern | MIT | Bundled in the site's JavaScript |
| Inter typeface, via `@fontsource-variable/inter` | SIL Open Font License 1.1 (Copyright 2016 The Inter Project Authors) | Font files (`.woff2`) served unmodified with the site |

The minified bundle does not keep license comments, so every build writes `THIRD-PARTY-NOTICES.txt` (generated by `scripts/third-party-notices.ts`) next to `index.html`, with the full license text of each package above. The build fails if the bundle contains code from a package that the notice does not cover.

Development tools (Vite, TypeScript, ESLint, Tailwind CSS, Vitest, Playwright, axe-core, and their dependencies) are used to build and test the site but are not distributed in it. Their licenses (MIT, ISC, Apache-2.0, BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, MPL-2.0 for axe-core and lightningcss, and CC-BY-4.0 for the caniuse-lite data) apply to anyone installing them from npm.

**Icons.** The PharmDB logo, the menu icon, and the favicon are original inline SVG drawings made for this project and are covered by the MIT License. The site links to GitHub with a plain text link; no GitHub logo is used.

**Screenshots** in `docs/screenshots/` are captures of PharmDB itself showing FDA data.
