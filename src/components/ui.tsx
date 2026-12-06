import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { MarketStatus } from '../data/schema.ts';
import { useData } from '../context/DataContext.tsx';
import { useCompare } from '../context/CompareContext.tsx';
import { STATUS_LABELS } from '../lib/format.ts';
import type { Db } from '../lib/model.ts';

export function PageHeader({ title, description, children }: { title: string; description?: ReactNode; children?: ReactNode }) {
  return (
    <div className="border-b border-slate-200 bg-navy-50/60">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <h1 className="text-2xl font-semibold tracking-tight text-navy-900 sm:text-3xl">{title}</h1>
        {description && <p className="mt-2 max-w-3xl text-slate-600">{description}</p>}
        {children}
      </div>
    </div>
  );
}

export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`mx-auto max-w-7xl px-4 sm:px-6 ${className}`}>{children}</div>;
}

const STATUS_STYLES: Record<MarketStatus, string> = {
  RX: 'bg-navy-100 text-navy-800',
  OTC: 'bg-teal-50 text-teal-800',
  DISCN: 'bg-slate-100 text-slate-600',
};

export function StatusBadge({ status }: { status: MarketStatus }) {
  return (
    <span className={`inline-flex rounded px-1.5 py-0.5 text-xs font-medium ${STATUS_STYLES[status]}`}>
      {STATUS_LABELS[status]}
    </span>
  );
}

export function TypeBadge({ applType }: { applType: 'N' | 'A' }) {
  return (
    <span
      className={`inline-flex rounded px-1.5 py-0.5 text-xs font-semibold ${
        applType === 'N' ? 'bg-navy-800 text-white' : 'border border-navy-300 text-navy-700'
      }`}
      title={applType === 'N' ? 'New Drug Application (innovator, incl. 505(b)(2))' : 'Abbreviated New Drug Application (generic)'}
    >
      {applType === 'N' ? 'NDA' : 'ANDA'}
    </span>
  );
}

export function Tag({ children, tone = 'slate', title }: { children: ReactNode; tone?: 'slate' | 'teal' | 'amber'; title?: string }) {
  const tones = {
    slate: 'bg-slate-100 text-slate-700',
    teal: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200',
    amber: 'bg-amber-50 text-amber-900 ring-1 ring-amber-200',
  };
  return (
    <span className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ${tones[tone]}`} title={title}>
      {children}
    </span>
  );
}

export function ExternalLink({ href, children, className = 'link' }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
      <svg viewBox="0 0 12 12" className="ml-0.5 inline h-3 w-3 align-baseline" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
        <path d="M4.5 2.5h-2v7h7v-2M7 2.5h2.5V5M9.5 2.5 5.5 6.5" />
      </svg>
    </a>
  );
}

export function Notice({ children, tone = 'info', title }: { children: ReactNode; tone?: 'info' | 'caution'; title?: string }) {
  const styles = tone === 'caution' ? 'border-amber-300 bg-amber-50 text-amber-950' : 'border-navy-200 bg-navy-50 text-navy-900';
  return (
    <div className={`rounded-lg border px-4 py-3 text-sm leading-6 ${styles}`} role="note">
      {title && <p className="font-semibold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function PatentDisclaimer() {
  return (
    <Notice tone="caution" title="Listed dates are not generic entry dates">
      Orange Book patent and exclusivity dates show what the application holder listed and what FDA granted. Actual
      generic or follow-on market entry depends on many other factors, including patent litigation and settlements,
      invalidity or non-infringement findings, 30-month stays, 180-day generic exclusivity, unlisted patents, FDA review,
      manufacturing, and commercial decisions.
    </Notice>
  );
}

export function Spinner({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-3 text-slate-600" role="status">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-slate-300 border-t-teal-600" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

/** Renders children only once the dataset is ready; otherwise a loading or error state. */
export function WithData({ children }: { children: (db: Db, today: string) => ReactNode }) {
  const { state, today, retry } = useData();
  if (state.status === 'ready') return <>{children(state.db, today)}</>;
  if (state.status === 'error') {
    return (
      <Container className="py-16">
        <div className="card mx-auto max-w-xl p-6" role="alert">
          <h2 className="text-lg font-semibold text-navy-900">The dataset could not be loaded</h2>
          <p className="mt-2 text-sm text-slate-600">{state.error}</p>
          <button type="button" className="btn btn-primary mt-4" onClick={retry}>
            Try again
          </button>
        </div>
      </Container>
    );
  }
  return (
    <Container className="py-16">
      <div className="flex justify-center">
        <Spinner label="Loading Orange Book dataset…" />
      </div>
    </Container>
  );
}

export function CompareToggle({ id, compact = false }: { id: string; compact?: boolean }) {
  const { has, toggle, isFull } = useCompare();
  const selected = has(id);
  const disabled = !selected && isFull;
  return (
    <button
      type="button"
      onClick={() => toggle(id)}
      disabled={disabled}
      aria-pressed={selected}
      title={disabled ? 'You can compare up to 4 applications' : undefined}
      className={`inline-flex items-center gap-1.5 rounded-md border text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
        compact ? 'px-2 py-1' : 'px-3 py-1.5'
      } ${selected ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}
    >
      <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2">
        {selected ? <path d="M3 8.5 6.5 12 13 4.5" /> : <path d="M8 3v10M3 8h10" />}
      </svg>
      {selected ? 'Comparing' : 'Compare'}
    </button>
  );
}

export function StatTile({ label, value, note }: { label: string; value: string; note?: ReactNode }) {
  return (
    <div className="card p-4">
      <p className="text-sm text-slate-600">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight text-navy-900">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </div>
  );
}

export function NotFound() {
  return (
    <Container className="py-20 text-center">
      <h1 className="text-2xl font-semibold text-navy-900">Page not found</h1>
      <p className="mt-2 text-slate-600">The page you were looking for does not exist.</p>
      <Link to="/" className="btn btn-primary mt-6">
        Go to the home page
      </Link>
    </Container>
  );
}
