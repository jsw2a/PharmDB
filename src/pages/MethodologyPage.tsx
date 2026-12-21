import { Link } from 'react-router';
import { DataIntegrity } from '../components/DataIntegrity.tsx';
import { Container, ExternalLink, PageHeader } from '../components/ui.tsx';
import { useData } from '../context/DataContext.tsx';
import { formatDate, formatNumber, formatTimestamp } from '../lib/format.ts';
import { FDA_LINKS, GLOSSARY, REPO_URL, TE_CODE_DESCRIPTIONS } from '../lib/reference.ts';

const TOC = [
  ['about', 'About PharmDB'],
  ['sources', 'Data sources'],
  ['dataset', 'Current dataset'],
  ['integrity', 'Data integrity'],
  ['pipeline', 'Processing and validation'],
  ['updates', 'Automated updates'],
  ['model', 'How records relate'],
  ['interpreting', 'Interpreting patents and exclusivities'],
  ['search', 'How search works'],
  ['analytics', 'Analytics definitions'],
  ['glossary', 'Glossary'],
  ['limitations', 'Limitations'],
  ['development', 'How PharmDB was built'],
];

export function MethodologyPage() {
  const { state } = useData();
  const meta = state.meta;
  return (
    <>
      <PageHeader title="Methodology and data sources" description="Where PharmDB’s data comes from, how it is processed, and how to interpret it." />
      <Container className="py-10">
        <div className="grid gap-10 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <nav aria-label="On this page" className="hidden lg:block">
            <ul className="sticky top-24 space-y-1.5 text-sm">
              {TOC.map(([id, label]) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    onClick={(e) => {
                      // HashRouter owns the URL hash, so scroll manually instead of navigating.
                      e.preventDefault();
                      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }}
                    className="text-slate-600 hover:text-teal-700"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <article className="prose-pharm max-w-3xl">
            <h2 id="about" className="mt-0! scroll-mt-24">About PharmDB</h2>
            <p>
              PharmDB is an independent, open-source research interface for the FDA publication{' '}
              <em>Approved Drug Products with Therapeutic Equivalence Evaluations</em>, commonly called the Orange Book. It
              is not affiliated with or endorsed by the U.S. Food and Drug Administration. Nothing on this site is legal,
              regulatory, medical, or investment advice. For authoritative information, use the{' '}
              <ExternalLink href={FDA_LINKS.orangeBookHome}>FDA Orange Book</ExternalLink> directly.
            </p>

            <h2 id="sources" className="scroll-mt-24">Data sources</h2>
            <p>PharmDB uses only official FDA publications. No third-party data is added and no values are estimated.</p>
            <ul>
              <li>
                <ExternalLink href={FDA_LINKS.dataFiles}>Orange Book Data Files</ExternalLink>: a ZIP archive containing{' '}
                <code>products.txt</code>, <code>patent.txt</code>, and <code>exclusivity.txt</code> (tilde-delimited ASCII). Field
                meanings follow FDA&rsquo;s data descriptions on that page.
              </li>
              <li>
                <ExternalLink href={FDA_LINKS.patentUseCodes}>List of Patent Use Codes and Definitions</ExternalLink> and{' '}
                <ExternalLink href={FDA_LINKS.exclusivityCodes}>List of Exclusivity Codes and Definitions</ExternalLink>: used
                for the code descriptions shown next to patents and exclusivities.
              </li>
              <li>
                <ExternalLink href={FDA_LINKS.preface}>Orange Book Preface</ExternalLink>: source of the therapeutic
                equivalence code descriptions and terminology.
              </li>
            </ul>
            <p>
              FDA states that the content of its website is in the public domain unless otherwise noted. Patent use code
              descriptions are written by drug sponsors and published by FDA. Sources, terms, and open questions are documented
              in the <ExternalLink href={`${REPO_URL}/blob/main/NOTICE.md`}>data notice</ExternalLink>.
            </p>

            <h2 id="dataset" className="scroll-mt-24">Current dataset</h2>
            {meta ? (
              <div className="card overflow-hidden">
                <table className="table-base">
                  <tbody>
                    {[
                      ['FDA file', meta.source.fileName ?? '—'],
                      ['Published by FDA (HTTP Last-Modified)', formatTimestamp(meta.source.lastModified)],
                      ['Downloaded by PharmDB', formatTimestamp(meta.source.retrievedAt)],
                      ['Last successful update (processed and validated)', formatTimestamp(meta.processedAt)],
                      ['Most recent product approval in the data', formatDate(meta.latestApprovalDate)],
                      ['Most recent patent submission in the data', formatDate(meta.latestPatentSubmissionDate)],
                      ['Code definitions retrieved', formatTimestamp(meta.codeDefinitions.retrievedAt)],
                      ['SHA-256 of FDA ZIP', meta.source.sha256],
                      ['Products / applications', `${formatNumber(meta.counts.products)} / ${formatNumber(meta.counts.applications)}`],
                      ['Patent rows / distinct patents', `${formatNumber(meta.counts.patentRows)} / ${formatNumber(meta.counts.distinctPatents)}`],
                      ['Exclusivity rows', formatNumber(meta.counts.exclusivityRows)],
                    ].map(([k, v]) => (
                      <tr key={k}>
                        <th scope="row" className="w-1/2 bg-white! text-left! text-xs! normal-case!">
                          {k}
                        </th>
                        <td className="tabular text-sm break-all">{v}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p>Loading dataset details…</p>
            )}

            <h2 id="integrity" className="scroll-mt-24">Data integrity</h2>
            <p>
              Before a dataset is published, an independent verifier re-reads FDA&rsquo;s original files and compares every
              product, patent, and exclusivity row with what PharmDB publishes. It is written in a different language
              (Python) and shares no code with PharmDB&rsquo;s data pipeline or website, so an error in one is not repeated in
              the other. It also recomputes every count, checks every code definition against FDA&rsquo;s published lists,
              and recomputes the figures on the Analytics page. The results below are the verifier&rsquo;s report for the
              current dataset.
            </p>
            <DataIntegrity meta={meta} />

            <h2 id="pipeline" className="scroll-mt-24">Processing and validation</h2>
            <ol>
              <li>Download the Orange Book ZIP from FDA and compute its SHA-256 checksum.</li>
              <li>
                Compare the checksum with the published dataset. Even if the ZIP is unchanged, check FDA&rsquo;s independently
                maintained code definitions for changes.
              </li>
              <li>
                Extract the three files and parse every row. The parser checks that each header matches FDA&rsquo;s documented
                columns exactly, that every row has the right number of fields, that application numbers are six digits and
                product numbers three digits, that dates are real calendar dates, that flags hold only documented values, and
                that patent numbers have a valid format.
              </li>
              <li>
                Validate the dataset as a whole: minimum row counts, unique application/product keys, every patent and
                exclusivity row matching a listed product, and no drop of more than 10% in any file compared with the
                previous release (a guard against truncated downloads).
              </li>
              <li>
                Download FDA&rsquo;s patent use code and exclusivity code lists. Fresh, complete lists replace previous
                definitions; if either list cannot be retrieved or appears incomplete, the previous definitions and their
                retrieval date are kept. If neither the ZIP nor the published definitions changed, nothing is republished.
              </li>
              <li>
                Write the output to a staging directory, read it back to confirm it decodes to the same counts, then swap it
                into place. If any step fails, the previously published dataset remains untouched.
              </li>
              <li>
                Run the independent verifier described under <em>Data integrity</em>, then the full test suite and a
                production build. Only if all of them pass is the new dataset published.
              </li>
            </ol>
            <p>
              The only transformations are: leading and trailing spaces removed from each field, dates converted to ISO
              format, Yes/No and Y/blank flags converted to true/false, and the combined &ldquo;dosage form; route&rdquo; column
              split in two. Text is otherwise exactly as FDA publishes it.
              The data is stored in a compact column-oriented JSON format and loaded once by your browser; searches run
              locally and are not sent anywhere.
            </p>

            <h2 id="updates" className="scroll-mt-24">Automated updates</h2>
            <p>
              A GitHub Actions workflow runs every Monday and can also be started manually. It runs the pipeline above. When
              FDA has published a new ZIP or changed a published code definition and the dataset passes validation and
              independent verification, the workflow commits the updated dataset to the repository and redeploys the site
              to GitHub Pages. A code-only update keeps the original ZIP provenance but records a new processing date.
              The verifier re-checks the published data against FDA&rsquo;s current file even when nothing changes.
              When nothing changed, or validation fails, nothing is committed and the live site keeps its current data;
              a failed run is visible in the repository&rsquo;s Actions tab. The
              &ldquo;Last successful update&rdquo; date shown on this site is when the current dataset was processed.
            </p>

            <h2 id="model" className="scroll-mt-24">How records relate</h2>
            <p>
              In the Orange Book, a <strong>product</strong> is identified by application type, application number, and product
              number (each strength is a separate product). Patent and exclusivity rows carry the same three fields, so each
              patent or exclusivity is linked to the specific products it was listed for. PharmDB groups products into{' '}
              <strong>applications</strong> (one NDA or ANDA) for search and display; the application page still shows which
              products each patent and exclusivity applies to. Patents are listed only for NDAs.
            </p>

            <h2 id="interpreting" className="scroll-mt-24">Interpreting patents and exclusivities</h2>
            <ul>
              <li>
                Patent information is submitted by the NDA holder. FDA&rsquo;s role in listing patents is ministerial: FDA does not
                review whether a listed patent is valid or actually claims the approved drug. In FDA&rsquo;s words, Orange Book
                users should not rely on an Orange Book patent listing to determine the range of patent claims that may be
                asserted.
              </li>
              <li>Patent expiration dates are as submitted, including applicable extensions (for example patent term extension).</li>
              <li>
                A patent number ending in <code>*PED</code> represents pediatric exclusivity attached to that patent; its date is
                the patent expiration plus the pediatric exclusivity period.
              </li>
              <li>
                Regulatory exclusivities are granted by FDA and are independent of patents. Exclusivity and patent protection can
                run at the same time.
              </li>
              <li>
                <strong>Neither date is a generic entry date.</strong> Generic or 505(b)(2) market entry can occur before a
                listed patent expires (for example after a successful paragraph IV challenge or a settlement) or long after (for
                example because of unlisted patents, litigation, 30-month stays, 180-day exclusivity held by another applicant,
                FDA review, or commercial decisions). PharmDB therefore labels these values &ldquo;latest listed date&rdquo; and
                never &ldquo;loss of exclusivity&rdquo;.
              </li>
              <li>
                The timeline shows listed expiration dates. The Orange Book does not include patent issue dates or exclusivity
                start dates, so bars represent only the time remaining from today.
              </li>
            </ul>

            <h2 id="search" className="scroll-mt-24">How search works</h2>
            <p>
              Search runs over applications. Text searches are case- and punctuation-insensitive and match the beginning of
              words, so <code>hydrocodone bit</code> finds &ldquo;HYDROCODONE BITARTRATE&rdquo;. Application numbers can be written
              as <code>021366</code>, <code>21366</code>, <code>N021366</code>, or <code>NDA 021366</code>. Patent numbers accept
              forms such as <code>7,625,884</code>, <code>US 7625884 B2</code>, and <code>RE44733</code>. In &ldquo;All fields&rdquo;
              mode, exact application and patent matches rank first, then drug-name, ingredient, and applicant matches;
              among equal matches NDAs are listed before ANDAs and marketed products before discontinued ones.
            </p>

            <h2 id="analytics" className="scroll-mt-24">Analytics definitions</h2>
            <ul>
              <li>
                <strong>Applications by year of first listed approval</strong> uses the earliest approval date among each
                application&rsquo;s products. Applications with products approved before 1982 (which FDA does not date) are
                excluded. Only applications currently in the Orange Book are counted.
              </li>
              <li>
                <strong>Listed patents by year of expiration</strong> counts each distinct patent number once, at the latest
                expiration listed for it, excluding <code>*PED</code> rows.
              </li>
              <li>
                <strong>Unexpired exclusivities</strong> are counted once per application and code, grouped by base code.
              </li>
              <li>&ldquo;Unexpired&rdquo; compares the listed date with today&rsquo;s date in your browser (UTC).</li>
            </ul>

            <h2 id="glossary" className="scroll-mt-24">Glossary</h2>
            <dl className="space-y-4">
              {GLOSSARY.map((g) => (
                <div key={g.term}>
                  <dt className="font-semibold text-navy-900">{g.term}</dt>
                  <dd className="leading-7 text-slate-700">{g.definition}</dd>
                </div>
              ))}
            </dl>
            <h3>Therapeutic equivalence codes</h3>
            <p>
              From the <ExternalLink href={FDA_LINKS.preface}>Orange Book Preface</ExternalLink>. Codes beginning with A are
              considered therapeutically equivalent to other pharmaceutically equivalent products; codes beginning with B are
              not, at this time.
            </p>
            <div className="card overflow-hidden">
              <table className="table-base">
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Description</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(TE_CODE_DESCRIPTIONS).map(([code, text]) => (
                    <tr key={code}>
                      <td className="font-medium">{code}</td>
                      <td>{text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <h2 id="limitations" className="scroll-mt-24">Limitations</h2>
            <ul>
              <li>
                PharmDB checks FDA weekly and republishes when the data file or published code definitions change, so it
                can lag the FDA Orange Book search website.
              </li>
              <li>
                Biological products licensed under the Public Health Service Act are not in the Orange Book; see FDA&rsquo;s
                Purple Book for those.
              </li>
              <li>
                Products withdrawn for safety or effectiveness reasons are removed from the Orange Book, so historical counts
                based on the current file are incomplete.
              </li>
              <li>Applicant names are shown as FDA lists them; corporate parents and acquisitions are not reconciled.</li>
              <li>Some patent use codes and exclusivity codes may lack a published definition; PharmDB says so where that happens.</li>
            </ul>

            <h2 id="development" className="scroll-mt-24">How PharmDB was built</h2>
            <p>
              PharmDB was developed with substantial assistance from an AI coding agent (Claude Code), directed and reviewed by
              the project owner. The architecture decisions, problems encountered, and how they were resolved are documented in
              the repository&rsquo;s <code>DEVELOPMENT.md</code>. The full source code, data pipeline, and tests are{' '}
              <ExternalLink href={REPO_URL}>available on GitHub</ExternalLink>. Corrections are welcome through GitHub issues.
            </p>
            <p>
              <Link to="/search" className="link">
                Start searching the Orange Book →
              </Link>
            </p>
          </article>
        </div>
      </Container>
    </>
  );
}
