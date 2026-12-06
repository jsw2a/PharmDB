import { Link, useNavigate } from 'react-router';
import { SearchBox } from '../components/SearchBox.tsx';
import { Container, ExternalLink } from '../components/ui.tsx';
import { useData } from '../context/DataContext.tsx';
import { formatDate, formatNumber, formatTimestamp } from '../lib/format.ts';
import { FDA_LINKS } from '../lib/reference.ts';
import type { SearchField } from '../lib/search.ts';

const EXAMPLES: { label: string; q: string; field: SearchField }[] = [
  { label: 'Semaglutide', q: 'semaglutide', field: 'ingredient' },
  { label: 'Eliquis', q: 'Eliquis', field: 'drug' },
  { label: 'NDA 021366', q: 'NDA 021366', field: 'application' },
  { label: 'Patent 9,326,945', q: '9,326,945', field: 'patent' },
  { label: 'Pfizer', q: 'Pfizer', field: 'applicant' },
];

const FEATURES = [
  {
    title: 'Search every listed product',
    text: 'Find NDA and ANDA products by drug name, active ingredient, applicant, application number, or patent number, then filter by status, route, and dosage form.',
    to: '/search',
    cta: 'Start searching',
  },
  {
    title: 'Patents and exclusivities in context',
    text: 'Each application shows its listed patents with substance, product, and use-code flags, FDA exclusivities with official code definitions, and an expiration timeline.',
    to: '/application/N202155',
    cta: 'See an example',
  },
  {
    title: 'Compare side by side',
    text: 'Put up to four applications next to each other to compare formulations, approval history, shared patents, and listed protection dates.',
    to: '/compare',
    cta: 'Open compare',
  },
  {
    title: 'Analytics from the full dataset',
    text: 'Approval trends, upcoming patent expirations, active exclusivity types, and leading applicants, computed directly from the current Orange Book files.',
    to: '/analytics',
    cta: 'View analytics',
  },
];

export function HomePage() {
  const navigate = useNavigate();
  const { state } = useData();
  const meta = state.meta;
  const go = (q: string, field: SearchField) => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (field !== 'all') params.set('field', field);
    navigate(`/search${params.size ? `?${params}` : ''}`);
  };

  return (
    <>
      <section className="relative overflow-hidden bg-navy-900">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          aria-hidden="true"
          style={{
            backgroundImage: 'linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />
        <Container className="relative py-16 sm:py-24">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold tracking-wide text-teal-300 uppercase">FDA Orange Book research platform</p>
            <h1 className="mt-3 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
              Pharmaceutical intelligence, simplified.
            </h1>
            <p className="mt-5 text-lg leading-8 text-navy-100">
              Search approved drug products, listed patents, and regulatory exclusivities from FDA&rsquo;s{' '}
              <em>Approved Drug Products with Therapeutic Equivalence Evaluations</em>, refreshed automatically from the
              official data files.
            </p>
          </div>
          <div className="mt-8 max-w-4xl">
            <SearchBox size="large" onSubmit={go} />
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-navy-200">Try:</span>
              {EXAMPLES.map((e) => (
                <button
                  key={e.label}
                  type="button"
                  onClick={() => go(e.q, e.field)}
                  className="rounded-full border border-white/20 px-3 py-1 text-white hover:border-teal-300 hover:bg-white/5"
                >
                  {e.label}
                </button>
              ))}
            </div>
          </div>
        </Container>
      </section>

      <section aria-label="Dataset summary" className="border-b border-slate-200 bg-white">
        <Container className="grid grid-cols-2 gap-px py-6 md:grid-cols-5">
          {[
            ['Products', meta?.counts.products],
            ['Applications', meta?.counts.applications],
            ['Active ingredients', meta?.counts.ingredients],
            ['Distinct listed patents', meta?.counts.distinctPatents],
            ['Exclusivity listings', meta?.counts.exclusivityRows],
          ].map(([label, value]) => (
            <div key={label as string} className="px-2 py-2">
              <p className="text-2xl font-semibold tracking-tight text-navy-900">
                {typeof value === 'number' ? formatNumber(value) : '—'}
              </p>
              <p className="text-sm text-slate-600">{label}</p>
            </div>
          ))}
        </Container>
      </section>

      <Container className="py-12">
        <div className="grid gap-5 md:grid-cols-2">
          {FEATURES.map((f) => (
            <div key={f.title} className="card flex flex-col p-6">
              <h2 className="text-lg font-semibold text-navy-900">{f.title}</h2>
              <p className="mt-2 flex-1 leading-7 text-slate-600">{f.text}</p>
              <Link to={f.to} className="link mt-4 self-start">
                {f.cta} →
              </Link>
            </div>
          ))}
        </div>

        <div className="mt-10 grid gap-5 lg:grid-cols-3">
          <div className="card p-6 lg:col-span-2">
            <h2 className="text-lg font-semibold text-navy-900">Where the data comes from</h2>
            <p className="mt-2 leading-7 text-slate-600">
              PharmDB uses only the official{' '}
              <ExternalLink href={FDA_LINKS.dataFiles}>Orange Book data files</ExternalLink> published by the U.S. Food
              and Drug Administration: <code className="text-sm">products.txt</code>,{' '}
              <code className="text-sm">patent.txt</code>, and <code className="text-sm">exclusivity.txt</code>. Patent
              use code and exclusivity code definitions come from FDA&rsquo;s published code lists. A scheduled GitHub
              Actions workflow checks FDA weekly, validates any new release, and republishes this site.
            </p>
            <Link to="/methodology" className="link mt-4 inline-block">
              Read the methodology →
            </Link>
          </div>
          <div className="card bg-navy-50/50 p-6">
            <h2 className="text-sm font-semibold tracking-wide text-slate-600 uppercase">Current dataset</h2>
            {meta ? (
              <dl className="mt-3 space-y-3 text-sm">
                <div>
                  <dt className="text-slate-500">FDA file</dt>
                  <dd className="font-medium text-navy-900">{meta.source.fileName ?? 'Orange Book ZIP'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Published by FDA</dt>
                  <dd className="font-medium text-navy-900">{formatTimestamp(meta.source.lastModified)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Last successful update</dt>
                  <dd className="font-medium text-navy-900">{formatTimestamp(meta.processedAt)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Most recent approval in data</dt>
                  <dd className="font-medium text-navy-900">{formatDate(meta.latestApprovalDate)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-3 text-sm text-slate-500">Loading…</p>
            )}
          </div>
        </div>
      </Container>
    </>
  );
}
