import { useMemo, useState, type ReactNode } from 'react';
import { Link, parsePath, useNavigate, useSearchParams } from 'react-router';
import { SearchBox } from '../components/SearchBox.tsx';
import { CompareToggle, Container, StatusBadge, TypeBadge, WithData } from '../components/ui.tsx';
import type { ApplType, MarketStatus } from '../data/schema.ts';
import { formatDate, formatNumber, STATUS_LABELS, titleCase } from '../lib/format.ts';
import { latestListedDate, type Db } from '../lib/model.ts';
import { search, SEARCH_FIELDS, type Filters, type SearchField, type SearchHit, type SortDir, type SortKey } from '../lib/search.ts';

const PAGE_SIZE = 25;

const SORTS: { value: SortKey; label: string; defaultDir: SortDir }[] = [
  { value: 'relevance', label: 'Relevance', defaultDir: 'desc' },
  { value: 'name', label: 'Drug name', defaultDir: 'asc' },
  { value: 'ingredient', label: 'Active ingredient', defaultDir: 'asc' },
  { value: 'applicant', label: 'Applicant', defaultDir: 'asc' },
  { value: 'approval', label: 'Approval date', defaultDir: 'desc' },
  { value: 'patents', label: 'Number of patents', defaultDir: 'desc' },
  { value: 'latest', label: 'Latest listed expiry', defaultDir: 'desc' },
];

function readParams(sp: URLSearchParams) {
  const field = (SEARCH_FIELDS.some((f) => f.value === sp.get('field')) ? sp.get('field') : 'all') as SearchField;
  const type = sp.get('type');
  const status = sp.get('status');
  const filters: Filters = {
    applType: type === 'N' || type === 'A' ? (type as ApplType) : undefined,
    status: status === 'RX' || status === 'OTC' || status === 'DISCN' ? (status as MarketStatus) : undefined,
    route: sp.get('route') || undefined,
    dosageForm: sp.get('form') || undefined,
    rld: sp.get('rld') === '1' || undefined,
    unexpiredPatent: sp.get('patent') === '1' || undefined,
    unexpiredExclusivity: sp.get('excl') === '1' || undefined,
  };
  const sortParam = sp.get('sort');
  const sortDef = SORTS.find((s) => s.value === sortParam) ?? SORTS[0];
  const dir: SortDir = sp.get('dir') === 'asc' || sp.get('dir') === 'desc' ? (sp.get('dir') as SortDir) : sortDef.defaultDir;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  return { q: sp.get('q') ?? '', field, filters, sort: sortDef.value, dir, page };
}

export function SearchPage() {
  return <WithData>{(db, today) => <SearchView db={db} today={today} />}</WithData>;
}

function SearchView({ db, today }: { db: Db; today: string }) {
  const [sp, setSp] = useSearchParams();
  const navigate = useNavigate();
  const p = readParams(sp);
  const [showFilters, setShowFilters] = useState(false);

  const paramKey = sp.toString();
  const hits = useMemo(() => {
    const q = readParams(new URLSearchParams(paramKey));
    return search(db, { query: q.q, field: q.field, filters: q.filters, sort: q.sort, dir: q.dir, today });
  }, [db, today, paramKey]);

  const update = (changes: Record<string, string | null>, resetPage = true) => {
    // HashRouter writes history synchronously but may defer rendering the new
    // search params. Merge into the actual URL so a second filter change cannot
    // discard the first while that render is pending (or after Back/Forward).
    const next = new URLSearchParams(parsePath(window.location.hash.slice(1)).search);
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete('page');
    setSp(next);
  };

  const pages = Math.max(1, Math.ceil(hits.length / PAGE_SIZE));
  const page = Math.min(p.page, pages);
  const shown = hits.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const activeFilterCount = Object.values(p.filters).filter(Boolean).length;

  const setSort = (key: SortKey) => {
    const def = SORTS.find((s) => s.value === key)!;
    const dir = p.sort === key ? (p.dir === 'asc' ? 'desc' : 'asc') : def.defaultDir;
    update({ sort: key === 'relevance' ? null : key, dir: dir === def.defaultDir ? null : dir });
  };

  return (
    <>
      <div className="border-b border-slate-200 bg-navy-50/60">
        <Container className="py-6">
          <h1 className="sr-only">Search the Orange Book</h1>
          <SearchBox
            key={`${p.q}|${p.field}`}
            initialQuery={p.q}
            initialField={p.field}
            onSubmit={(q, field) => update({ q: q || null, field: field === 'all' ? null : field })}
          />
        </Container>
      </div>
      <Container className="py-6">
        <div className="grid gap-6 lg:grid-cols-[16rem_minmax(0,1fr)]">
          <aside aria-label="Filters">
            <div className="card">
              <button
                type="button"
                className="flex w-full items-center justify-between px-4 py-3 text-sm font-semibold text-navy-900 lg:pointer-events-none"
                aria-expanded={showFilters}
                aria-controls="filter-panel"
                onClick={() => setShowFilters((v) => !v)}
              >
                <span>
                  Filters
                  {activeFilterCount > 0 && <span className="ml-1.5 rounded-full bg-teal-600 px-1.5 text-xs text-white">{activeFilterCount}</span>}
                </span>
                <span className={`text-slate-500 lg:hidden ${showFilters ? 'rotate-180' : ''}`} aria-hidden="true">
                  ▾
                </span>
              </button>
              <div id="filter-panel" className={`${showFilters ? 'block' : 'hidden'} lg:block`}>
                <FilterPanel db={db} filters={p.filters} update={update} />
              </div>
            </div>
          </aside>
          <section aria-label="Search results" className="min-w-0">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-slate-600" aria-live="polite">
                <strong className="text-navy-900">{formatNumber(hits.length)}</strong>{' '}
                {hits.length === 1 ? 'application' : 'applications'}
                {p.q && (
                  <>
                    {' '}
                    matching <strong className="text-navy-900">&ldquo;{p.q}&rdquo;</strong>
                    {p.field !== 'all' && <> in {SEARCH_FIELDS.find((f) => f.value === p.field)?.label.toLowerCase()}</>}
                  </>
                )}
              </p>
              <div className="flex items-center gap-2">
                <label htmlFor="sort" className="text-sm text-slate-600">
                  Sort by
                </label>
                <select
                  id="sort"
                  value={p.sort}
                  onChange={(e) => update({ sort: e.target.value === 'relevance' ? null : e.target.value, dir: null })}
                  className="input w-auto py-1.5"
                >
                  {SORTS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-secondary px-2.5 py-1.5"
                  onClick={() => update({ dir: p.dir === 'asc' ? 'desc' : 'asc' })}
                  aria-label={`Sort direction: ${p.dir === 'asc' ? 'ascending' : 'descending'}. Click to reverse.`}
                >
                  {p.dir === 'asc' ? '↑' : '↓'}
                </button>
              </div>
            </div>

            {hits.length === 0 ? (
              <EmptyState query={p.q} hasFilters={activeFilterCount > 0} onClear={() => navigate('/search')} />
            ) : (
              <>
                <ResultsTable hits={shown} today={today} sort={p.sort} dir={p.dir} onSort={setSort} />
                <ResultsCards hits={shown} today={today} />
                {pages > 1 && <Pagination page={page} pages={pages} onPage={(n) => update({ page: n === 1 ? null : String(n) }, false)} />}
              </>
            )}
          </section>
        </div>
      </Container>
    </>
  );
}

function FilterPanel({ db, filters, update }: { db: Db; filters: Filters; update: (c: Record<string, string | null>) => void }) {
  const select = (id: string, label: string, value: string | undefined, options: { value: string; label: string }[], param: string) => (
    <div>
      <label htmlFor={id} className="label">
        {label}
      </label>
      <select id={id} className="input" value={value ?? ''} onChange={(e) => update({ [param]: e.target.value || null })}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
  const check = (id: string, label: string, checked: boolean | undefined, param: string, hint?: string) => (
    <label htmlFor={id} className="flex items-start gap-2 text-sm text-slate-700">
      <input
        id={id}
        type="checkbox"
        className="mt-0.5 h-4 w-4 rounded border-slate-300 accent-teal-700"
        checked={!!checked}
        onChange={(e) => update({ [param]: e.target.checked ? '1' : null })}
      />
      <span>
        {label}
        {hint && <span className="block text-xs text-slate-500">{hint}</span>}
      </span>
    </label>
  );
  return (
    <div className="space-y-4 border-t border-slate-100 px-4 py-4">
      {select('f-type', 'Application type', filters.applType, [
        { value: 'N', label: 'NDA (innovator)' },
        { value: 'A', label: 'ANDA (generic)' },
      ], 'type')}
      {select(
        'f-status',
        'Marketing status',
        filters.status,
        (Object.keys(STATUS_LABELS) as MarketStatus[]).map((s) => ({ value: s, label: STATUS_LABELS[s] })),
        'status',
      )}
      {select('f-route', 'Route', filters.route, db.routes.map((r) => ({ value: r, label: titleCase(r) })), 'route')}
      {select('f-form', 'Dosage form', filters.dosageForm, db.dosageForms.map((r) => ({ value: r, label: titleCase(r) })), 'form')}
      <fieldset className="space-y-3">
        <legend className="label">Listings</legend>
        {check('f-rld', 'Reference Listed Drug', filters.rld, 'rld')}
        {check('f-patent', 'Has an unexpired listed patent', filters.unexpiredPatent, 'patent')}
        {check('f-excl', 'Has unexpired exclusivity', filters.unexpiredExclusivity, 'excl', 'Includes pediatric exclusivity')}
      </fieldset>
      <button
        type="button"
        className="text-sm font-medium text-teal-700 hover:underline"
        onClick={() => update({ type: null, status: null, route: null, form: null, rld: null, patent: null, excl: null })}
      >
        Clear filters
      </button>
    </div>
  );
}

function SortHeader({
  label,
  sortKey,
  sort,
  dir,
  onSort,
  className = '',
}: {
  label: string;
  sortKey: SortKey;
  sort: SortKey;
  dir: SortDir;
  onSort: (k: SortKey) => void;
  className?: string;
}) {
  const active = sort === sortKey;
  return (
    <th scope="col" aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={className}>
      <button type="button" onClick={() => onSort(sortKey)} className="inline-flex items-center gap-1 uppercase hover:text-navy-900">
        {label}
        <span aria-hidden="true" className={active ? 'text-teal-700' : 'text-slate-300'}>
          {active ? (dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

function protectionCell(date: string | null, today: string): ReactNode {
  if (!date) return <span className="text-slate-500">None listed</span>;
  const expired = date < today;
  return <span className={expired ? 'text-slate-500' : 'font-medium text-navy-900'}>{formatDate(date)}{expired && ' (expired)'}</span>;
}

function ResultsTable(props: { hits: SearchHit[]; today: string; sort: SortKey; dir: SortDir; onSort: (k: SortKey) => void }) {
  const { hits, today } = props;
  const sh = { sort: props.sort, dir: props.dir, onSort: props.onSort };
  return (
    <div className="card hidden overflow-x-auto md:block" tabIndex={0} role="region" aria-label="Results table, scrolls horizontally">
      <table className="table-base">
        <caption className="sr-only">Search results. Column headers with buttons can be used to sort.</caption>
        <thead>
          <tr>
            <SortHeader label="Drug" sortKey="name" {...sh} />
            <SortHeader label="Applicant" sortKey="applicant" {...sh} />
            <th scope="col">Form / route</th>
            <SortHeader label="Approved" sortKey="approval" {...sh} />
            <SortHeader label="Patents" sortKey="patents" {...sh} className="text-right" />
            <SortHeader label="Latest listed date" sortKey="latest" {...sh} />
            <th scope="col">
              <span className="sr-only">Compare</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {hits.map(({ app, matchedOn }) => (
            <tr key={app.id} className="hover:bg-slate-50/70">
              <td className="max-w-xs">
                <Link to={`/application/${app.id}`} className="font-semibold text-navy-900 hover:text-teal-700 hover:underline">
                  {app.tradeNames.join(', ')}
                </Link>
                {app.ingredients.join(' / ') !== app.tradeNames.join(', ') && <div className="mt-0.5 text-xs text-slate-600">{app.ingredients.join(' / ')}</div>}
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <TypeBadge applType={app.applType} />
                  <span className="tabular text-xs text-slate-500">{app.applNo}</span>
                  {app.statuses.map((s) => (
                    <StatusBadge key={s} status={s} />
                  ))}
                  {app.rld && <span className="text-xs font-medium text-teal-700" title="Reference Listed Drug">RLD</span>}
                </div>
                {matchedOn && <div className="mt-1 text-xs text-teal-700">Matched: {matchedOn}</div>}
              </td>
              <td className="text-xs text-slate-700">{titleCase(app.applicantFullName)}</td>
              <td className="text-xs text-slate-700">
                {app.dosageForms.map(titleCase).join('; ')}
                <div className="text-slate-500">{app.routes.map(titleCase).join('; ')}</div>
              </td>
              <td className="tabular text-xs whitespace-nowrap text-slate-700">
                {app.firstApproval ? formatDate(app.firstApproval) : app.hasPre1982 ? 'Before 1982' : '—'}
              </td>
              <td className="tabular text-right text-xs">{app.patentNumbers.length || <span className="text-slate-500">0</span>}</td>
              <td className="tabular text-xs whitespace-nowrap">{protectionCell(latestListedDate(app), today)}</td>
              <td>
                <CompareToggle id={app.id} compact />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ResultsCards({ hits, today }: { hits: SearchHit[]; today: string }) {
  return (
    <ul className="space-y-3 md:hidden">
      {hits.map(({ app, matchedOn }) => (
        <li key={app.id} className="card p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <Link to={`/application/${app.id}`} className="font-semibold text-navy-900 hover:underline">
                {app.tradeNames.join(', ')}
              </Link>
              {app.ingredients.join(' / ') !== app.tradeNames.join(', ') && <p className="text-sm text-slate-600">{app.ingredients.join(' / ')}</p>}
            </div>
            <CompareToggle id={app.id} compact />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <TypeBadge applType={app.applType} />
            <span className="tabular text-xs text-slate-500">{app.applNo}</span>
            {app.statuses.map((s) => (
              <StatusBadge key={s} status={s} />
            ))}
          </div>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <div>
              <dt className="text-slate-500">Applicant</dt>
              <dd className="text-slate-800">{titleCase(app.applicantFullName)}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Form / route</dt>
              <dd className="text-slate-800">
                {app.dosageForms.map(titleCase).join('; ')}; {app.routes.map(titleCase).join('; ')}
              </dd>
            </div>
            <div>
              <dt className="text-slate-500">Patents</dt>
              <dd className="tabular text-slate-800">{app.patentNumbers.length}</dd>
            </div>
            <div>
              <dt className="text-slate-500">Latest listed date</dt>
              <dd className="tabular">{protectionCell(latestListedDate(app), today)}</dd>
            </div>
          </dl>
          {matchedOn && <p className="mt-2 text-xs text-teal-700">Matched: {matchedOn}</p>}
        </li>
      ))}
    </ul>
  );
}

function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  const nums = new Set([1, pages, page - 1, page, page + 1].filter((n) => n >= 1 && n <= pages));
  const list = [...nums].sort((a, b) => a - b);
  return (
    <nav aria-label="Pagination" className="mt-6 flex flex-wrap items-center justify-center gap-1">
      <button type="button" className="btn btn-secondary px-3 py-1.5" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      {list.map((n, i) => (
        <span key={n} className="flex items-center gap-1">
          {i > 0 && n - list[i - 1] > 1 && <span className="px-1 text-slate-500">…</span>}
          <button
            type="button"
            onClick={() => onPage(n)}
            aria-current={n === page ? 'page' : undefined}
            className={`tabular min-w-9 rounded-lg px-2 py-1.5 text-sm font-medium ${
              n === page ? 'bg-navy-800 text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {n}
          </button>
        </span>
      ))}
      <button type="button" className="btn btn-secondary px-3 py-1.5" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </nav>
  );
}

function EmptyState({ query, hasFilters, onClear }: { query: string; hasFilters: boolean; onClear: () => void }) {
  return (
    <div className="card p-8 text-center">
      <h2 className="text-lg font-semibold text-navy-900">No applications found</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-slate-600">
        {query ? <>Nothing in the current Orange Book matches &ldquo;{query}&rdquo;</> : 'Nothing matches'}
        {hasFilters ? ' with the selected filters.' : '.'} Check the spelling, try the active ingredient instead of the
        brand name, or search all fields.
      </p>
      <button type="button" className="btn btn-secondary mt-4" onClick={onClear}>
        Start a new search
      </button>
    </div>
  );
}
