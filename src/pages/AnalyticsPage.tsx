import { useMemo } from 'react';
import { Link } from 'react-router';
import { BarList, ChartCard, ColumnChart, DataTable, Legend, SERIES } from '../components/charts.tsx';
import { Container, PageHeader, StatTile, WithData } from '../components/ui.tsx';
import {
  activeExclusivityByType,
  approvalsByYear,
  marketedProductsByRoute,
  patentExpiriesByYear,
  productsByStatus,
  protectionSummary,
  topApplicants,
} from '../lib/analytics.ts';
import { formatDate, formatNumber, titleCase } from '../lib/format.ts';
import type { Db } from '../lib/model.ts';
import { EXCLUSIVITY_GROUP_LABELS } from '../lib/reference.ts';

export function AnalyticsPage() {
  return (
    <>
      <PageHeader
        title="Analytics"
        description="Figures computed in your browser from the complete current Orange Book dataset. Date-based figures use today’s date."
      />
      <WithData>{(db, today) => <Dashboard db={db} today={today} />}</WithData>
    </>
  );
}

function Dashboard({ db, today }: { db: Db; today: string }) {
  const data = useMemo(
    () => ({
      approvals: approvalsByYear(db),
      expiries: patentExpiriesByYear(db, today, 15),
      exclusivity: activeExclusivityByType(db, today),
      ndaHolders: topApplicants(db, 'N', 10),
      andaHolders: topApplicants(db, 'A', 10),
      status: productsByStatus(db),
      routes: marketedProductsByRoute(db, 10),
      protection: protectionSummary(db, today),
    }),
    [db, today],
  );
  const c = db.meta.counts;
  const lastApprovalYear = data.approvals.at(-1)?.year;
  const partialYear = db.meta.latestApprovalDate?.slice(0, 4);

  return (
    <Container className="py-8">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Listed products" value={formatNumber(c.products)} note={`${formatNumber(data.status.RX)} Rx · ${formatNumber(data.status.OTC)} OTC · ${formatNumber(data.status.DISCN)} discontinued`} />
        <StatTile label="Applications" value={formatNumber(c.applications)} note={`${formatNumber(c.ndaApplications)} NDA · ${formatNumber(c.andaApplications)} ANDA`} />
        <StatTile label="Unexpired listed patents" value={formatNumber(data.protection.unexpiredPatents)} note={`of ${formatNumber(c.distinctPatents)} distinct patents listed`} />
        <StatTile label="NDAs with unexpired exclusivity" value={formatNumber(data.protection.ndaWithUnexpiredExclusivity)} note={`${formatNumber(data.protection.ndaWithUnexpiredPatent)} NDAs have an unexpired patent`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <ChartCard
          title="Applications by year of first listed approval"
          subtitle={
            <>
              Counts only applications still listed in the current Orange Book, so earlier years are undercounted and this is
              not a history of all FDA approvals.{lastApprovalYear && partialYear === String(lastApprovalYear) && ` ${lastApprovalYear} is a partial year (data through ${formatDate(db.meta.latestApprovalDate)}).`}
            </>
          }
          legend={<Legend items={[{ label: 'NDA', color: SERIES[1], shape: 'square' }, { label: 'ANDA', color: SERIES[2], shape: 'square' }]} />}
          table={<DataTable head={['Year', 'NDA', 'ANDA']} rows={data.approvals.map((r) => [String(r.year), r.nda, r.anda])} />}
        >
          <ColumnChart
            data={data.approvals.map((r) => ({ label: String(r.year), values: [r.nda, r.anda] }))}
            colors={[SERIES[1], SERIES[2]]}
            seriesNames={['NDA', 'ANDA']}
            labelEvery={5}
          />
        </ChartCard>

        <ChartCard
          title="Listed patents by year of expiration"
          subtitle="Distinct unexpired patents, grouped by the latest expiration date listed for each (excluding pediatric *PED extensions). Expiration does not mean a generic will launch that year."
          table={<DataTable head={['Year', 'Patents']} rows={data.expiries.map((r) => [String(r.year), r.count])} />}
        >
          <ColumnChart
            data={data.expiries.map((r) => ({ label: String(r.year), values: [r.count] }))}
            colors={[SERIES[1]]}
            seriesNames={['Patents expiring']}
            labelEvery={2}
          />
        </ChartCard>

        <ChartCard
          title="Unexpired exclusivities by type"
          subtitle="Counted once per application and exclusivity code. Codes are grouped by base type (for example ODE-412 counts as ODE)."
          table={
            <DataTable
              head={['Code', 'Type', 'Applications']}
              rows={data.exclusivity.map((r) => [r.code, EXCLUSIVITY_GROUP_LABELS[r.code] ?? db.codes.exclusivityCodes[r.code] ?? '', r.count])}
            />
          }
        >
          <BarList
            valueLabel="application-codes"
            color={SERIES[2]}
            data={data.exclusivity.slice(0, 10).map((r) => ({
              key: r.code,
              label: (
                <>
                  <span className="tabular font-medium text-navy-900">{r.code}</span>{' '}
                  <span className="text-slate-600">{EXCLUSIVITY_GROUP_LABELS[r.code] ?? ''}</span>
                </>
              ),
              title: db.codes.exclusivityCodes[r.code],
              value: r.count,
            }))}
          />
        </ChartCard>

        <ChartCard
          title="Marketed products by route"
          subtitle="Prescription and over-the-counter products (each strength counted separately); discontinued products excluded."
          table={<DataTable head={['Route', 'Products']} rows={data.routes.map((r) => [titleCase(r.name), r.count])} />}
        >
          <BarList valueLabel="products" data={data.routes.map((r) => ({ key: r.name, label: titleCase(r.name), value: r.count }))} />
        </ChartCard>

        <ChartCard
          title="Leading NDA holders"
          subtitle="Applicants with the most NDAs that have at least one marketed (Rx or OTC) product."
          table={<DataTable head={['Applicant', 'NDAs']} rows={data.ndaHolders.map((r) => [r.name, r.count])} />}
        >
          <BarList
            valueLabel="NDAs"
            data={data.ndaHolders.map((r) => ({
              key: r.name,
              label: (
                <Link to={`/search?field=applicant&type=N&q=${encodeURIComponent(r.name)}`} className="hover:text-teal-700 hover:underline">
                  {titleCase(r.name)}
                </Link>
              ),
              title: r.name,
              value: r.count,
            }))}
          />
        </ChartCard>

        <ChartCard
          title="Leading ANDA holders"
          subtitle="Applicants with the most ANDAs that have at least one marketed (Rx or OTC) product."
          table={<DataTable head={['Applicant', 'ANDAs']} rows={data.andaHolders.map((r) => [r.name, r.count])} />}
        >
          <BarList
            valueLabel="ANDAs"
            color={SERIES[2]}
            data={data.andaHolders.map((r) => ({
              key: r.name,
              label: (
                <Link to={`/search?field=applicant&type=A&q=${encodeURIComponent(r.name)}`} className="hover:text-teal-700 hover:underline">
                  {titleCase(r.name)}
                </Link>
              ),
              title: r.name,
              value: r.count,
            }))}
          />
        </ChartCard>
      </div>
    </Container>
  );
}
