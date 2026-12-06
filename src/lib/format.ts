import type { ApplType, MarketStatus } from '../data/schema.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-08-24" -> "Aug 24, 2026" (FDA's own display style). Timezone-independent. */
export function formatDate(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return fallback;
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}, ${m[1]}`;
}

/** ISO timestamp -> "Dec 6, 2026" in UTC. */
export function formatTimestamp(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return fallback;
  return formatDate(d.toISOString().slice(0, 10));
}

export const formatNumber = (n: number) => n.toLocaleString('en-US');

export const applTypeLabel = (t: ApplType) => (t === 'N' ? 'NDA' : 'ANDA');

/** "N", "021366" -> "NDA 021366" */
export const applicationLabel = (t: ApplType, no: string) => `${applTypeLabel(t)} ${no}`;

export const STATUS_LABELS: Record<MarketStatus, string> = {
  RX: 'Prescription',
  OTC: 'Over-the-counter',
  DISCN: 'Discontinued',
};

/** Today's date as an ISO string (UTC), used for "expired / unexpired" comparisons. */
export function todayIso(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function yearOf(iso: string): number {
  return Number(iso.slice(0, 4));
}

/** Converts ISO date to fractional year for plotting (e.g. 2026-07-02 -> ~2026.5). */
export function fractionalYear(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  const start = Date.UTC(y, 0, 1);
  const end = Date.UTC(y + 1, 0, 1);
  return y + (Date.UTC(y, m - 1, d) - start) / (end - start);
}

/** Title-cases FDA's upper-case strings for display while keeping short tokens readable. */
export function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s(/-])([a-z])/g, (_, p: string, c: string) => p + c.toUpperCase());
}
