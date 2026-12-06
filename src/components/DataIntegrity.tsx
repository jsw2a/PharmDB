/**
 * "Data integrity" section of the Methodology page. Everything shown comes from
 * public/data/verification.json, written by the independent verifier
 * (scripts/verify_dataset.py) when the dataset was published, and from meta.json.
 */
import { useEffect, useState } from 'react';
import type { DatasetMeta } from '../data/schema.ts';
import { formatNumber, formatTimestamp } from '../lib/format.ts';
import { ExternalLink } from './ui.tsx';

interface Reconciled {
  fda: number;
  published: number;
  matched: number;
  missing: number;
  unexpected: number;
}
interface CodeCheck {
  published: number;
  fdaList: number;
  differing: number;
  notOnFdaList: number;
  omitted: number;
  usedWithoutFdaDefinition: number;
}
export interface VerificationReport {
  verifiedAt: string;
  ranIn: { kind: 'github-actions' | 'local'; url: string | null };
  result: 'PASS' | 'FAIL';
  summary: Record<'PASS' | 'FAIL' | 'WARNING' | 'NOT VERIFIED', number>;
  datasetProcessedAt: string;
  source?: { fileName: string | null; sha256: string; matchesPublished: boolean };
  /** Whether FDA's landing page linked to the published file at checkedAt (null: could not be checked). */
  latestRelease?: { checkedAt: string; fileName: string | null; matchesPublished: boolean | null };
  /** Present when the verifier tried to fetch FDA's code lists; verified is false if they were unavailable. */
  codeDefinitionsCheck?: { checkedAt: string; verified: boolean };
  reconciliation?: Record<string, Reconciled>;
  codeDefinitions?: Record<string, CodeCheck>;
  pediatric?: { pedRows: number; withoutBasePatent: number; notBasePlusSixMonths: number };
  fdaDuplicateRows?: { patents: number; exclusivities: number };
  whitespaceTrimmed?: { products: number; patents: number; exclusivities: number };
  checks: { check: string; status: string; detail: string }[];
}

const RECONCILED_LABELS: Record<string, string> = {
  products: 'Products',
  'patent rows': 'Patent rows',
  'exclusivity rows': 'Exclusivity rows',
};

function useVerification(meta: DatasetMeta | null) {
  const [state, setState] = useState<{ report: VerificationReport | null; error: boolean }>({ report: null, error: false });
  useEffect(() => {
    if (!meta) return;
    let cancelled = false;
    fetch(`${import.meta.env.BASE_URL}data/verification.json?v=${encodeURIComponent(meta.processedAt)}`)
      .then((r) => (r.ok ? (r.json() as Promise<VerificationReport>) : Promise.reject(new Error(String(r.status)))))
      .then((report) => !cancelled && setState({ report, error: false }))
      .catch(() => !cancelled && setState({ report: null, error: true }));
    return () => {
      cancelled = true;
    };
  }, [meta]);
  return state;
}

export function DataIntegrity({ meta }: { meta: DatasetMeta | null }) {
  const { report, error } = useVerification(meta);
  if (!meta) return <p>Loading verification results…</p>;
  if (error) return <p>No verification report is published for this dataset.</p>;
  if (!report) return <p>Loading verification results…</p>;

  // A report only describes this dataset if it was produced for the same processing run.
  const current = report.datasetProcessedAt === meta.processedAt && report.source?.sha256 === meta.source.sha256;
  const where =
    report.ranIn.kind === 'github-actions' ? (
      report.ranIn.url ? <ExternalLink href={report.ranIn.url}>GitHub Actions run</ExternalLink> : 'GitHub Actions'
    ) : (
      'a local run (not in GitHub Actions)'
    );
  const rows: [string, React.ReactNode][] = [
    [
      'Result',
      <>
        <strong className={report.result === 'PASS' ? 'text-teal-800' : 'text-red-700'}>{report.result}</strong>:{' '}
        {report.summary.PASS} checks passed, {report.summary.FAIL} failed, {report.summary.WARNING}{' '}
        {report.summary.WARNING === 1 ? 'warning' : 'warnings'}
        {report.summary['NOT VERIFIED'] ? `, ${report.summary['NOT VERIFIED']} not verified` : ''}
      </>,
    ],
    [
      'Verified',
      <>
        {formatTimestamp(report.verifiedAt)} in {where}
      </>,
    ],
    [
      'Verified against',
      report.source
        ? `FDA file ${report.source.fileName ?? '(name not recorded)'}; its SHA-256 checksum matches the published dataset`
        : 'Not verified against an FDA file',
    ],
    [
      'Latest-release check',
      !report.latestRelease
        ? 'Not checked in this report'
        : report.latestRelease.matchesPublished === null
          ? `Not verified: FDA's data files page could not be reached on ${formatTimestamp(report.latestRelease.checkedAt)}`
          : report.latestRelease.matchesPublished
            ? `On ${formatTimestamp(report.latestRelease.checkedAt)}, FDA's data files page linked to this same file. FDA may have published a newer file since.`
            : `On ${formatTimestamp(report.latestRelease.checkedAt)}, FDA's data files page linked to a different file (${report.latestRelease.fileName ?? 'name not given'})`,
    ],
    ...Object.entries(report.reconciliation ?? {}).map(([key, r]): [string, React.ReactNode] => [
      `${RECONCILED_LABELS[key] ?? key} reconciled with FDA`,
      `${formatNumber(r.matched)} of ${formatNumber(r.fda)} FDA rows matched exactly; ${formatNumber(r.missing)} missing; ${formatNumber(r.unexpected)} not in FDA's file`,
    ]),
  ];
  if (report.pediatric) {
    rows.push([
      'Pediatric exclusivity (*PED) rows',
      `${formatNumber(report.pediatric.pedRows)} rows; ${report.pediatric.withoutBasePatent} without the underlying patent listed for the same product; ${report.pediatric.notBasePlusSixMonths} not exactly six months after it`,
    ]);
  }
  if (!report.codeDefinitions) {
    rows.push([
      'Code definitions',
      report.codeDefinitionsCheck
        ? `Not verified: FDA's code lists could not be reached on ${formatTimestamp(report.codeDefinitionsCheck.checkedAt)}`
        : 'Not verified in this report',
    ]);
  }
  for (const [label, c] of Object.entries(report.codeDefinitions ?? {})) {
    rows.push([
      `${label[0].toUpperCase()}${label.slice(1)} definitions`,
      `${report.codeDefinitionsCheck ? `Compared with FDA's list on ${formatTimestamp(report.codeDefinitionsCheck.checkedAt)}: ` : ''}${formatNumber(c.published)} shown; ${c.differing} differ from FDA's list, ${c.notOnFdaList} not on it, ${c.omitted} omitted; ${c.usedWithoutFdaDefinition} used in the data without an FDA definition`,
    ]);
  }

  return (
    <>
      {!current && (
        <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          The published verification report was produced for a different processing run than the current dataset, so it
          does not describe the data shown on this site.
        </p>
      )}
      <div className="card overflow-hidden">
        <table className="table-base">
          <caption className="sr-only">Independent verification of the current dataset</caption>
          <tbody>
            {rows.map(([k, v]) => (
              <tr key={k}>
                <th scope="row" className="w-1/3 bg-white! text-left! text-xs! normal-case!">
                  {k}
                </th>
                <td className="text-sm">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-teal-700 hover:underline">Show all {report.checks.length} checks</summary>
        <ul className="mt-2">
          {report.checks.map((c) => (
            <li key={c.check}>
              <strong>{c.status}</strong> — {c.check}
              {c.detail && <span className="block text-xs text-slate-600">{c.detail}</span>}
            </li>
          ))}
        </ul>
      </details>
      <h3>Known limitations of the data</h3>
      <ul>
        <li>
          Verification proves that PharmDB matches FDA&rsquo;s files exactly. It cannot detect errors in FDA&rsquo;s own data,
          and FDA&rsquo;s searchable Orange Book may include changes made after the data file was published.
        </li>
        {report.fdaDuplicateRows && report.fdaDuplicateRows.exclusivities + report.fdaDuplicateRows.patents > 0 && (
          <li>
            FDA&rsquo;s files repeat some rows exactly ({report.fdaDuplicateRows.exclusivities} exclusivity rows,{' '}
            {report.fdaDuplicateRows.patents} patent rows). The repeats are kept in the dataset, and application pages show
            each fact once.
          </li>
        )}
        {report.whitespaceTrimmed && (
          <li>
            Leading and trailing spaces are removed from fields ({report.whitespaceTrimmed.products} product fields in this
            file, for example strengths such as &ldquo;10MG &rdquo;).
          </li>
        )}
        <li>
          Code definitions are as of {formatTimestamp(meta.codeDefinitions.retrievedAt)}. If FDA&rsquo;s code lists cannot be
          reached during an update, the previous definitions are kept and this date does not change.
        </li>
      </ul>
    </>
  );
}
