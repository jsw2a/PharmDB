import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { Timeline, type TimelineRow } from '../components/Timeline.tsx';
import {
  CompareToggle,
  Container,
  ExternalLink,
  NotFound,
  PatentDisclaimer,
  StatusBadge,
  Tag,
  TypeBadge,
  WithData,
} from '../components/ui.tsx';
import { applicationLabel, formatDate, titleCase } from '../lib/format.ts';
import type { Application, Db } from '../lib/model.ts';
import { googlePatentsUrl } from '../lib/patents.ts';
import { describeTeCode, FDA_LINKS } from '../lib/reference.ts';
import { buildTimeline, groupPatentListings, timelineDomain, type TimelineItem } from '../lib/timeline.ts';

export function ApplicationPage() {
  const { id = '' } = useParams();
  return (
    <WithData>
      {(db, today) => {
        const app = db.byId.get(id.toUpperCase());
        return app ? <ApplicationView app={app} db={db} today={today} /> : <NotFound />;
      }}
    </WithData>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="card p-4">
      <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-1 text-sm text-navy-900">{children}</dd>
    </div>
  );
}

function Section({ id, title, description, children }: { id: string; title: string; description?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="mt-10">
      <h2 id={`${id}-title`} className="text-xl font-semibold text-navy-900">
        {title}
      </h2>
      {description && <p className="mt-1 max-w-3xl text-sm text-slate-600">{description}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** "Yes" when a patent flag applies to every product in the row, otherwise names the products it applies to. */
function flagCell(flagged: string[], all: string[]) {
  if (flagged.length === 0) return '';
  if (flagged.length === all.length) return 'Yes';
  return (
    <>
      Yes <span className="tabular block text-xs text-slate-500">(product {flagged.join(', ')})</span>
    </>
  );
}

const expiredClass = (date: string, today: string) => (date < today ? 'text-slate-500' : 'font-medium text-navy-900');

function itemToRow(item: TimelineItem, db: Db): TimelineRow {
  const what = item.kind === 'exclusivity' ? `Exclusivity ${item.label}` : item.kind === 'ped' ? `Pediatric exclusivity on patent ${item.label.replace('*PED', '')}` : `Patent ${item.label}`;
  const flags = [item.drugSubstance && 'Drug substance', item.drugProduct && 'Drug product', ...item.useCodes].filter(Boolean).join(', ');
  return {
    key: item.id,
    label: item.label,
    sublabel: item.kind === 'exclusivity' ? db.codes.exclusivityCodes[item.label]?.slice(0, 60) : flags || undefined,
    marks: [{ kind: item.kind, date: item.expireDate, description: `${what} expires ${formatDate(item.expireDate)}` }],
    detail: `Products ${item.productNos.join(', ')}`,
  };
}

function ApplicationView({ app, db, today }: { app: Application; db: Db; today: string }) {
  const label = applicationLabel(app.applType, app.applNo);
  const items = useMemo(() => buildTimeline(app), [app]);
  const [showExpired, setShowExpired] = useState(true);

  useEffect(() => {
    document.title = `${app.tradeNames[0]} (${label}) — PharmDB`;
    return () => {
      document.title = 'PharmDB — Pharmaceutical intelligence, simplified';
    };
  }, [app, label]);

  const visibleItems = showExpired ? items : items.filter((i) => i.expireDate >= today);
  const patents = useMemo(() => groupPatentListings(app), [app]);
  const exclusivities = useMemo(() => {
    // FDA's exclusivity.txt occasionally lists an identical row twice; show each fact once.
    const unique = new Map(app.exclusivities.map((e) => [`${e.code}|${e.productNo}|${e.expireDate}`, e]));
    return [...unique.values()].sort(
      (a, b) => a.expireDate.localeCompare(b.expireDate) || a.code.localeCompare(b.code) || a.productNo.localeCompare(b.productNo),
    );
  }, [app]);

  // Other applications with the same active ingredient(s), dosage form and route.
  const related = useMemo(() => {
    const keys = new Set(app.products.map((p) => `${p.ingredient}|${p.dosageForm}|${p.route}`));
    return db.applications.filter(
      (o) => o.id !== app.id && o.products.some((p) => keys.has(`${p.ingredient}|${p.dosageForm}|${p.route}`)),
    );
  }, [app, db]);

  // Other applications listing any of the same patents.
  const sharedPatents = useMemo(() => {
    const out = new Map<string, { other: Application; patents: string[] }>();
    for (const no of app.patentNumbers) {
      for (const other of db.byPatent.get(no) ?? []) {
        if (other.id === app.id) continue;
        const entry = out.get(other.id) ?? { other, patents: [] };
        entry.patents.push(no);
        out.set(other.id, entry);
      }
    }
    return [...out.values()].sort((a, b) => b.patents.length - a.patents.length);
  }, [app, db]);

  const domain = timelineDomain(visibleItems, today);
  const unexpiredPatents = new Set(app.patents.filter((p) => p.expireDate >= today && !p.patentNo.endsWith('*PED')).map((p) => p.patentNo)).size;

  return (
    <>
      <div className="border-b border-slate-200 bg-navy-50/60">
        <Container className="py-8">
          <nav aria-label="Breadcrumb" className="text-sm text-slate-500">
            <Link to="/search" className="hover:text-teal-700 hover:underline">
              Search
            </Link>{' '}
            / <span className="text-slate-700">{label}</span>
          </nav>
          <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <TypeBadge applType={app.applType} />
                <span className="tabular text-sm font-medium text-slate-600">{label}</span>
                {app.statuses.map((s) => (
                  <StatusBadge key={s} status={s} />
                ))}
                {app.rld && <Tag tone="teal" title="Reference Listed Drug">RLD</Tag>}
                {app.rs && <Tag tone="teal" title="Reference Standard">RS</Tag>}
              </div>
              <h1 className="mt-2 text-3xl font-semibold tracking-tight text-navy-900">{app.tradeNames.join(', ')}</h1>
              <p className="mt-1 text-lg text-slate-700">{app.ingredients.join(' / ')}</p>
              <p className="mt-1 text-sm text-slate-600">{app.applicantFullName}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <CompareToggle id={app.id} />
              <ExternalLink href={FDA_LINKS.productPage(app.applType, app.applNo)} className="btn btn-secondary">
                View on FDA Orange Book
              </ExternalLink>
            </div>
          </div>
        </Container>
      </div>

      <Container className="py-8">
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Fact label="First approval">
            {app.firstApproval ? formatDate(app.firstApproval) : app.hasPre1982 ? 'Prior to Jan 1, 1982' : '—'}
            {app.firstApproval && app.hasPre1982 && <span className="block text-xs text-slate-500">Some products approved before 1982</span>}
          </Fact>
          <Fact label="Dosage form / route">
            {app.dosageForms.map(titleCase).join('; ')}
            <span className="block text-xs text-slate-500">{app.routes.map(titleCase).join('; ')}</span>
          </Fact>
          <Fact label="Listed patents">
            {app.patentNumbers.length === 0 ? 'None listed' : `${app.patentNumbers.length} (${unexpiredPatents} unexpired)`}
            {app.latestPatentExpiry && <span className="block text-xs text-slate-500">Latest expires {formatDate(app.latestPatentExpiry)}</span>}
          </Fact>
          <Fact label="Exclusivities">
            {app.exclusivities.length === 0 && !app.patents.some((p) => p.patentNo.endsWith('*PED')) ? 'None listed' : `${new Set(app.exclusivities.map((e) => e.code)).size} codes`}
            {app.latestExclusivityExpiry && (
              <span className="block text-xs text-slate-500">Latest ends {formatDate(app.latestExclusivityExpiry)} (incl. pediatric)</span>
            )}
          </Fact>
        </dl>

        <Section id="products" title="Products" description="Each strength is a separate product within the application.">
          <div className="card overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scrolls horizontally">
            <table className="table-base">
              <thead>
                <tr>
                  <th scope="col">No.</th>
                  <th scope="col">Trade name</th>
                  <th scope="col">Strength</th>
                  <th scope="col">Dosage form; route</th>
                  <th scope="col">TE code</th>
                  <th scope="col">Approved</th>
                  <th scope="col">RLD</th>
                  <th scope="col">RS</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {app.products.map((p) => (
                  <tr key={p.productNo}>
                    <td className="tabular">{p.productNo}</td>
                    <td className="font-medium">{p.tradeName}</td>
                    <td>{p.strength}</td>
                    <td>
                      {titleCase(p.dosageForm)}; {titleCase(p.route)}
                    </td>
                    <td>
                      {p.teCode ? (
                        <abbr title={describeTeCode(p.teCode)} className="cursor-help no-underline">
                          <Tag tone={p.teCode.startsWith('A') ? 'teal' : 'amber'}>{p.teCode}</Tag>
                        </abbr>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="tabular whitespace-nowrap">{p.approvalDate ? formatDate(p.approvalDate) : 'Prior to Jan 1, 1982'}</td>
                    <td>{p.rld ? 'Yes' : 'No'}</td>
                    <td>{p.rs ? 'Yes' : 'No'}</td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {app.teCodes.length > 0 && (
            <ul className="mt-3 space-y-1 text-xs text-slate-600">
              {[...new Set(app.teCodes.flatMap((c) => c.split(',')))].map((c) => (
                <li key={c}>{describeTeCode(c)}</li>
              ))}
            </ul>
          )}
        </Section>

        {items.length > 0 && (
          <Section
            id="timeline"
            title="Patent and exclusivity timeline"
            description="Listed expiration dates for this application’s patents, pediatric exclusivity, and regulatory exclusivities."
          >
            <div className="card p-5">
              <div className="mb-3 flex justify-end">
                <label className="flex items-center gap-2 text-sm text-slate-700">
                  <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={showExpired} onChange={(e) => setShowExpired(e.target.checked)} />
                  Show expired listings
                </label>
              </div>
              {visibleItems.length > 0 ? (
                <Timeline rows={visibleItems.map((i) => itemToRow(i, db))} today={today} domain={domain} label={`Timeline of listed patent and exclusivity expirations for ${app.tradeNames[0]}`} />
              ) : (
                <p className="text-sm text-slate-600">All listed patents and exclusivities for this application have expired.</p>
              )}
            </div>
            <div className="mt-4">
              <PatentDisclaimer />
            </div>
          </Section>
        )}

        <Section
          id="patents"
          title="Listed patents"
          description={
            <>
              Patents submitted by the NDA holder and listed by FDA. FDA lists patent information as submitted and does not
              review whether patents are valid or claim the approved product.{' '}
              <ExternalLink href={FDA_LINKS.patentUseCodes}>FDA patent use code list</ExternalLink>
            </>
          }
        >
          {patents.length === 0 ? (
            <p className="card p-4 text-sm text-slate-600">
              No patents are listed for this application.
              {app.applType === 'A' && ' Patents are listed only for NDAs; ANDA holders do not list patents.'}
            </p>
          ) : (
            <div className="card overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scrolls horizontally">
              <table className="table-base">
                <caption className="sr-only">Listed patents, one row per patent number and expiration date</caption>
                <thead>
                  <tr>
                    <th scope="col">Patent</th>
                    <th scope="col">Expires</th>
                    <th scope="col">Products</th>
                    <th scope="col">Drug substance</th>
                    <th scope="col">Drug product</th>
                    <th scope="col">Use codes</th>
                    <th scope="col">Delist requested</th>
                    <th scope="col">Submitted</th>
                  </tr>
                </thead>
                <tbody>
                  {patents.map((p) => (
                    <tr key={`${p.patentNo}-${p.expireDate}`}>
                      <td className="tabular whitespace-nowrap">
                        <ExternalLink href={googlePatentsUrl(p.patentNo)}>{p.patentNo}</ExternalLink>
                        {p.patentNo.endsWith('*PED') && <span className="block text-xs text-slate-500">Pediatric exclusivity</span>}
                      </td>
                      <td className={`tabular whitespace-nowrap ${expiredClass(p.expireDate, today)}`}>
                        {formatDate(p.expireDate)}
                        {p.expireDate < today && <span className="block text-xs font-normal">Expired</span>}
                      </td>
                      <td className="tabular text-xs">{p.productNos.join(', ')}</td>
                      <td>{flagCell(p.flagProductNos.drugSubstance, p.productNos)}</td>
                      <td>{flagCell(p.flagProductNos.drugProduct, p.productNos)}</td>
                      <td className="min-w-[16rem]">
                        {p.useCodes.length === 0 ? (
                          ''
                        ) : (
                          <ul className="space-y-1.5">
                            {p.useCodes.map((u) => (
                              <li key={u.code}>
                                <span className="tabular font-medium">{u.code}</span>
                                {u.productNos.length < p.productNos.length && (
                                  <span className="tabular text-xs text-slate-500"> (product {u.productNos.join(', ')})</span>
                                )}
                                <span className="block text-xs text-slate-600">{db.codes.patentUseCodes[u.code] ?? 'Definition not published'}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td>{flagCell(p.flagProductNos.delistRequested, p.productNos)}</td>
                      <td className="tabular whitespace-nowrap text-xs">{formatDate(p.submissionDate, '')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section
          id="exclusivity"
          title="Regulatory exclusivities"
          description={
            <>
              Exclusivity granted by FDA, with official code definitions.{' '}
              <ExternalLink href={FDA_LINKS.exclusivityCodes}>FDA exclusivity code list</ExternalLink>
            </>
          }
        >
          {exclusivities.length === 0 ? (
            <p className="card p-4 text-sm text-slate-600">No regulatory exclusivities are listed for this application.</p>
          ) : (
            <div className="card overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scrolls horizontally">
              <table className="table-base">
                <thead>
                  <tr>
                    <th scope="col">Code</th>
                    <th scope="col">Definition</th>
                    <th scope="col">Product</th>
                    <th scope="col">Expires</th>
                  </tr>
                </thead>
                <tbody>
                  {exclusivities.map((e, i) => (
                    <tr key={`${e.code}-${e.productNo}-${i}`}>
                      <td className="tabular font-medium whitespace-nowrap">{e.code}</td>
                      <td className="text-xs text-slate-700">{db.codes.exclusivityCodes[e.code] ?? 'Definition not published'}</td>
                      <td className="tabular">{e.productNo}</td>
                      <td className={`tabular whitespace-nowrap ${expiredClass(e.expireDate, today)}`}>
                        {formatDate(e.expireDate)}
                        {e.expireDate < today && <span className="block text-xs font-normal">Expired</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        {sharedPatents.length > 0 && (
          <Section id="shared" title="Other applications listing the same patents">
            <ul className="grid gap-2 sm:grid-cols-2">
              {sharedPatents.slice(0, 20).map(({ other, patents: nos }) => (
                <li key={other.id} className="card p-3 text-sm">
                  <Link to={`/application/${other.id}`} className="font-semibold text-navy-900 hover:text-teal-700 hover:underline">
                    {other.tradeNames.join(', ')}
                  </Link>{' '}
                  <span className="text-slate-500">({applicationLabel(other.applType, other.applNo)})</span>
                  <p className="mt-1 text-xs text-slate-600">
                    {nos.length} shared: <span className="tabular">{nos.slice(0, 6).join(', ')}{nos.length > 6 ? '…' : ''}</span>
                  </p>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section
          id="related"
          title="Same active ingredient, dosage form, and route"
          description="Other listed applications with a product matching this application’s ingredient, dosage form, and route. A matching listing does not by itself mean FDA rates the products therapeutically equivalent; see each product’s TE code."
        >
          {related.length === 0 ? (
            <p className="card p-4 text-sm text-slate-600">No other applications match.</p>
          ) : (
            <RelatedTable related={related} />
          )}
        </Section>

        <p className="mt-10 text-xs text-slate-500">
          Source: FDA Orange Book data files ({db.meta.source.fileName ?? 'current release'}). Verify against the{' '}
          <ExternalLink href={FDA_LINKS.patentPage(app.applType, app.applNo, app.products[0].productNo)}>FDA patent and exclusivity page</ExternalLink>{' '}
          before relying on this information.
        </p>
      </Container>
    </>
  );
}

function RelatedTable({ related }: { related: Application[] }) {
  const [limit, setLimit] = useState(15);
  const sorted = useMemo(
    () =>
      [...related].sort(
        (a, b) =>
          (a.applType === b.applType ? 0 : a.applType === 'N' ? -1 : 1) ||
          Number(a.statuses.every((s) => s === 'DISCN')) - Number(b.statuses.every((s) => s === 'DISCN')) ||
          a.applicantFullName.localeCompare(b.applicantFullName),
      ),
    [related],
  );
  return (
    <div className="card overflow-x-auto" tabIndex={0} role="region" aria-label="Table, scrolls horizontally">
      <table className="table-base">
        <caption className="sr-only">{related.length} related applications</caption>
        <thead>
          <tr>
            <th scope="col">Application</th>
            <th scope="col">Trade name</th>
            <th scope="col">Applicant</th>
            <th scope="col">TE codes</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {sorted.slice(0, limit).map((o) => (
            <tr key={o.id}>
              <td className="whitespace-nowrap">
                <Link to={`/application/${o.id}`} className="link tabular">
                  {applicationLabel(o.applType, o.applNo)}
                </Link>
              </td>
              <td>{o.tradeNames.join(', ')}</td>
              <td className="text-xs">{titleCase(o.applicantFullName)}</td>
              <td className="text-xs">{o.teCodes.join(', ') || '—'}</td>
              <td>
                <div className="flex flex-wrap gap-1">
                  {o.statuses.map((s) => (
                    <StatusBadge key={s} status={s} />
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {related.length > limit && (
        <div className="border-t border-slate-100 p-3 text-center">
          <button type="button" className="text-sm font-medium text-teal-700 hover:underline" onClick={() => setLimit((l) => l + 50)}>
            Show more ({related.length - limit} remaining)
          </button>
        </div>
      )}
    </div>
  );
}
