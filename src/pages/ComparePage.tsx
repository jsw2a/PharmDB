import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Timeline, type TimelineRow } from '../components/Timeline.tsx';
import { Container, PageHeader, PatentDisclaimer, StatusBadge, TypeBadge, WithData } from '../components/ui.tsx';
import { MAX_COMPARE, useCompare } from '../context/CompareContext.tsx';
import { applicationLabel, formatDate, titleCase } from '../lib/format.ts';
import type { Application, Db } from '../lib/model.ts';
import { search } from '../lib/search.ts';
import { buildTimeline, timelineDomain } from '../lib/timeline.ts';

export function ComparePage() {
  return (
    <>
      <PageHeader
        title="Compare applications"
        description={`Place up to ${MAX_COMPARE} NDA or ANDA applications side by side. Add them here or with the Compare button on search results and application pages.`}
      />
      <WithData>{(db, today) => <CompareView db={db} today={today} />}</WithData>
    </>
  );
}

function CompareView({ db, today }: { db: Db; today: string }) {
  const { ids, remove, toggle, clear, replace, isFull } = useCompare();
  const [sp, setSp] = useSearchParams();

  // A shared link (#/compare?ids=N021366,N022271) replaces the current selection once.
  useEffect(() => {
    const fromUrl = sp.get('ids');
    if (fromUrl) {
      replace(fromUrl.split(',').map((s) => s.trim().toUpperCase()).filter((s) => db.byId.has(s)));
      setSp(new URLSearchParams(), { replace: true });
    }
  }, [sp, setSp, replace, db]);

  const apps = ids.map((id) => db.byId.get(id)).filter((a): a is Application => !!a);
  const shareUrl = `${window.location.origin}${window.location.pathname}#/compare?ids=${apps.map((a) => a.id).join(',')}`;
  const [copied, setCopied] = useState(false);

  return (
    <Container className="py-8">
      {!isFull && <AddApplication db={db} exclude={ids} onAdd={toggle} />}
      {apps.length === 0 ? (
        <div className="card mt-6 p-8 text-center">
          <h2 className="text-lg font-semibold text-navy-900">Nothing selected yet</h2>
          <p className="mt-2 text-sm text-slate-600">
            Search for a drug above, or use <strong>Compare</strong> on the{' '}
            <Link to="/search" className="link">
              search results
            </Link>
            .
          </p>
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-slate-600">
              Comparing <strong className="text-navy-900">{apps.length}</strong> of {MAX_COMPARE} applications
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-secondary py-1.5"
                onClick={() => {
                  navigator.clipboard?.writeText(shareUrl).then(() => setCopied(true), () => setCopied(false));
                  setTimeout(() => setCopied(false), 2500);
                }}
              >
                {copied ? 'Link copied' : 'Copy share link'}
              </button>
              <button type="button" className="btn btn-secondary py-1.5" onClick={clear}>
                Clear all
              </button>
            </div>
          </div>
          <ComparisonTable apps={apps} today={today} onRemove={remove} />
          <CompareTimeline apps={apps} today={today} />
        </>
      )}
    </Container>
  );
}

function AddApplication({ db, exclude, onAdd }: { db: Db; exclude: string[]; onAdd: (id: string) => void }) {
  const [q, setQ] = useState('');
  const id = useId();
  const results = useMemo(() => {
    if (q.trim().length < 2) return [];
    return search(db, { query: q, field: 'all', filters: {}, sort: 'relevance', dir: 'desc', today: '' })
      .filter((h) => !exclude.includes(h.app.id))
      .slice(0, 8);
  }, [db, q, exclude]);

  return (
    <div className="card p-4">
      <label htmlFor={id} className="label">
        Add an application
      </label>
      <input
        id={id}
        type="search"
        className="input"
        placeholder="Drug name, ingredient, applicant, application or patent number"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        autoComplete="off"
      />
      {results.length > 0 && (
        <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200" aria-label="Matching applications">
          {results.map(({ app }) => (
            <li key={app.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <div className="min-w-0 text-sm">
                <span className="font-medium text-navy-900">{app.tradeNames.join(', ')}</span>{' '}
                <span className="text-slate-500">
                  · {applicationLabel(app.applType, app.applNo)} · {titleCase(app.applicantFullName)}
                </span>
                <div className="truncate text-xs text-slate-500">
                  {app.ingredients.join(' / ')} — {app.dosageForms.map(titleCase).join('; ')}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-secondary shrink-0 px-3 py-1 text-xs"
                onClick={() => {
                  onAdd(app.id);
                  setQ('');
                }}
              >
                Add<span className="sr-only"> {app.tradeNames[0]} {app.applNo}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.trim().length >= 2 && results.length === 0 && <p className="mt-2 text-sm text-slate-500">No matching applications.</p>}
    </div>
  );
}

function ComparisonTable({ apps, today, onRemove }: { apps: Application[]; today: string; onRemove: (id: string) => void }) {
  // Patents and ingredients shared by more than one application in the comparison.
  const patentCounts = new Map<string, number>();
  for (const a of apps) for (const p of a.patentNumbers) patentCounts.set(p, (patentCounts.get(p) ?? 0) + 1);
  const ingredientWords = (a: Application) => new Set(a.ingredients.flatMap((i) => i.split(/;\s*/)));
  const ingCounts = new Map<string, number>();
  for (const a of apps) for (const i of ingredientWords(a)) ingCounts.set(i, (ingCounts.get(i) ?? 0) + 1);

  const date = (d: string | null) =>
    d ? <span className={d < today ? 'text-slate-500' : 'font-medium'}>{formatDate(d)}{d < today ? ' (expired)' : ''}</span> : <span className="text-slate-500">None listed</span>;

  const rows: { label: string; render: (a: Application) => ReactNode }[] = [
    { label: 'Applicant', render: (a) => a.applicantFullName },
    {
      label: 'Active ingredient',
      render: (a) => (
        <ul>
          {[...ingredientWords(a)].map((i) => (
            <li key={i}>
              {i}
              {(ingCounts.get(i) ?? 0) > 1 && <span className="ml-1 rounded bg-teal-50 px-1 text-xs text-teal-800">shared</span>}
            </li>
          ))}
        </ul>
      ),
    },
    { label: 'Dosage form', render: (a) => a.dosageForms.map(titleCase).join('; ') },
    { label: 'Route', render: (a) => a.routes.map(titleCase).join(', ') },
    { label: 'Strengths', render: (a) => <span className="text-xs">{a.strengths.join('; ')}</span> },
    { label: 'First approval', render: (a) => (a.firstApproval ? formatDate(a.firstApproval) : a.hasPre1982 ? 'Prior to Jan 1, 1982' : '—') },
    {
      label: 'Status',
      render: (a) => (
        <div className="flex flex-wrap gap-1">
          {a.statuses.map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
        </div>
      ),
    },
    { label: 'Reference Listed Drug', render: (a) => (a.rld ? 'Yes' : 'No') },
    { label: 'TE codes', render: (a) => a.teCodes.join(', ') || '—' },
    {
      label: 'Listed patents',
      render: (a) => {
        const unexpired = new Set(a.patents.filter((p) => p.expireDate >= today && !p.patentNo.endsWith('*PED')).map((p) => p.patentNo)).size;
        const shared = a.patentNumbers.filter((p) => (patentCounts.get(p) ?? 0) > 1);
        if (a.patentNumbers.length === 0) return <span className="text-slate-500">None listed</span>;
        return (
          <>
            {a.patentNumbers.length} total, {unexpired} unexpired
            {shared.length > 0 && (
              <span className="mt-1 block text-xs text-teal-800">
                Shared with another selection: <span className="tabular">{shared.join(', ')}</span>
              </span>
            )}
          </>
        );
      },
    },
    { label: 'Latest patent expiry', render: (a) => date(a.latestPatentExpiry) },
    { label: 'Exclusivity codes', render: (a) => [...new Set(a.exclusivities.map((e) => e.code))].join(', ') || '—' },
    { label: 'Latest exclusivity (incl. pediatric)', render: (a) => date(a.latestExclusivityExpiry) },
  ];

  return (
    <div className="card mt-4 overflow-x-auto" tabIndex={0} role="region" aria-label="Comparison table, scrolls horizontally">
      <table className="table-base min-w-[40rem]">
        <caption className="sr-only">Side-by-side comparison of selected applications</caption>
        <thead>
          <tr>
            <th scope="col" className="w-44">
              <span className="sr-only">Attribute</span>
            </th>
            {apps.map((a) => (
              <th key={a.id} scope="col" className="normal-case">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <Link to={`/application/${a.id}`} className="text-sm font-semibold tracking-normal text-navy-900 hover:text-teal-700 hover:underline">
                      {a.tradeNames.join(', ')}
                    </Link>
                    <div className="mt-1 flex items-center gap-1.5 font-normal tracking-normal">
                      <TypeBadge applType={a.applType} />
                      <span className="tabular text-xs text-slate-500">{a.applNo}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemove(a.id)}
                    className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-700"
                    aria-label={`Remove ${a.tradeNames[0]} ${a.applNo} from comparison`}
                  >
                    <svg viewBox="0 0 16 16" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                      <path d="M4 4l8 8M12 4l-8 8" />
                    </svg>
                  </button>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="bg-white text-left normal-case tracking-normal">
                {r.label}
              </th>
              {apps.map((a) => (
                <td key={a.id} className="text-sm">
                  {r.render(a)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CompareTimeline({ apps, today }: { apps: Application[]; today: string }) {
  const rows: TimelineRow[] = apps.map((a) => {
    const items = buildTimeline(a);
    return {
      key: a.id,
      label: a.tradeNames[0],
      sublabel: applicationLabel(a.applType, a.applNo),
      marks: items.map((i) => ({
        kind: i.kind,
        date: i.expireDate,
        description: `${i.kind === 'exclusivity' ? 'Exclusivity' : 'Patent'} ${i.label} expires ${formatDate(i.expireDate)}`,
      })),
    };
  });
  const allMarks = rows.flatMap((r) => r.marks.map((m) => ({ expireDate: m.date })));
  if (allMarks.length === 0) return null;
  return (
    <section className="mt-8" aria-labelledby="compare-timeline-title">
      <h2 id="compare-timeline-title" className="text-xl font-semibold text-navy-900">
        Listed expirations
      </h2>
      <div className="card mt-4 p-5">
        <Timeline rows={rows} today={today} domain={timelineDomain(allMarks, today)} label="Listed patent and exclusivity expirations for compared applications" labelWidth={150} />
      </div>
      <div className="mt-4">
        <PatentDisclaimer />
      </div>
    </section>
  );
}
