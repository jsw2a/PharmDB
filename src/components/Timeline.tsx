import { useState, type ReactNode } from 'react';
import { formatDate, fractionalYear } from '../lib/format.ts';
import type { TimelineKind } from '../lib/timeline.ts';
import { KIND_LABELS } from '../lib/timeline.ts';
import { Legend, SERIES, useWidth } from './charts.tsx';

export const KIND_COLORS: Record<TimelineKind, string> = {
  patent: SERIES[1],
  ped: SERIES[2],
  exclusivity: SERIES[3],
};

export interface TimelineMark {
  kind: TimelineKind;
  date: string;
  /** Short accessible description, e.g. "Patent 7625884 expires Aug 24, 2026". */
  description: string;
}

export interface TimelineRow {
  key: string;
  label: string;
  sublabel?: string;
  marks: TimelineMark[];
  /** Extra detail shown in the hover/focus tooltip. */
  detail?: ReactNode;
}

interface Props {
  rows: TimelineRow[];
  today: string;
  domain: [number, number];
  /** Accessible summary for the whole chart. */
  label: string;
  labelWidth?: number;
}

const ROW_H = 30;

/**
 * Expiration timeline. Each row shows its listings' expiration dates as dots;
 * for unexpired listings a bar runs from today to the latest expiration in the
 * row. Expired listings are drawn as hollow gray rings to the left of "Today".
 */
export function Timeline({ rows, today, domain, label, labelWidth = 128 }: Props) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const narrow = width > 0 && width < 520;
  const lw = narrow ? Math.min(labelWidth, 96) : labelWidth;
  const margin = { top: 24, right: 16, bottom: 26, left: lw };
  const innerW = Math.max(0, width - margin.left - margin.right);
  const height = margin.top + rows.length * ROW_H + margin.bottom;
  const [y0, y1] = domain;
  const x = (iso: string) => ((Math.min(Math.max(fractionalYear(iso), y0), y1) - y0) / (y1 - y0)) * innerW;
  const todayX = x(today);
  const span = y1 - y0;
  // Keep at least ~44px between year labels so they never collide on narrow screens.
  const step = [1, 2, 5, 10, 20].find((s) => (innerW / span) * s >= 44) ?? 20;
  const years: number[] = [];
  for (let yr = Math.ceil(y0 / step) * step; yr <= y1; yr += step) years.push(yr);

  const kinds = [...new Set(rows.flatMap((r) => r.marks.map((m) => m.kind)))];
  const activeRow = active !== null ? rows[active] : null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Legend
          items={[
            ...(['patent', 'ped', 'exclusivity'] as TimelineKind[])
              .filter((k) => kinds.includes(k))
              .map((k) => ({ label: KIND_LABELS[k], color: KIND_COLORS[k] })),
            { label: 'Expired', color: '#94a3b8', shape: 'ring' as const },
          ]}
        />
      </div>
      <div ref={ref} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg width={width} height={height} role="group" aria-label={label}>
            {/* Year grid */}
            <g transform={`translate(${margin.left},0)`}>
              {years.map((yr) => {
                const gx = ((yr - y0) / (y1 - y0)) * innerW;
                return (
                  <g key={yr}>
                    <line x1={gx} x2={gx} y1={margin.top - 6} y2={height - margin.bottom} stroke="#eef2f6" />
                    <text x={gx} y={height - 8} textAnchor="middle" className="tabular fill-slate-500 text-[11px]">
                      {yr}
                    </text>
                  </g>
                );
              })}
              {(
                <g>
                  <line x1={todayX} x2={todayX} y1={margin.top - 6} y2={height - margin.bottom} stroke="#0d1b33" strokeWidth={1} />
                  <rect x={todayX - 20} y={2} width={40} height={14} rx={3} fill="#0d1b33" />
                  <text x={todayX} y={12.5} textAnchor="middle" className="fill-white text-[10px] font-semibold">
                    Today
                  </text>
                </g>
              )}
            </g>
            {rows.map((row, i) => {
              const cy = margin.top + i * ROW_H + ROW_H / 2;
              const future = row.marks.filter((m) => m.date >= today);
              const latest = future.reduce<string | null>((m, k) => (!m || k.date > m ? k.date : m), null);
              const singleKind = new Set(future.map((m) => m.kind)).size === 1 ? future[0].kind : null;
              const rowDescription = `${row.label}${row.sublabel ? ` (${row.sublabel})` : ''}: ${row.marks
                .map((m) => m.description)
                .join('; ')}`;
              return (
                <g
                  key={row.key}
                  tabIndex={0}
                  role="img"
                  aria-label={rowDescription}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  className="outline-none focus-visible:[&>rect:first-child]:fill-teal-50"
                >
                  <rect x={0} y={cy - ROW_H / 2} width={width} height={ROW_H} fill={active === i ? '#f1f5f9' : 'transparent'} />
                  <text x={8} y={cy} dy="0.32em" className="tabular fill-slate-800 text-[12px] font-medium">
                    {row.label.length > (narrow ? 11 : 16) ? `${row.label.slice(0, narrow ? 10 : 15)}…` : row.label}
                  </text>
                  <g transform={`translate(${margin.left},0)`}>
                    {latest && (
                      <rect
                        x={todayX}
                        y={cy - 4}
                        width={Math.max(0, x(latest) - todayX)}
                        height={8}
                        rx={4}
                        fill={singleKind ? KIND_COLORS[singleKind] : SERIES[1]}
                        opacity={singleKind ? 0.9 : 0.25}
                      />
                    )}
                    {row.marks.map((m, j) => {
                      const expired = m.date < today;
                      return expired ? (
                        <circle key={j} cx={x(m.date)} cy={cy} r={4} fill="#fff" stroke="#94a3b8" strokeWidth={2} />
                      ) : (
                        <circle key={j} cx={x(m.date)} cy={cy} r={5} fill={KIND_COLORS[m.kind]} stroke="#fff" strokeWidth={2} />
                      );
                    })}
                  </g>
                </g>
              );
            })}
          </svg>
        )}
        {activeRow && active !== null && (
          <div
            className="pointer-events-none absolute right-2 z-10 max-w-xs rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md"
            style={{ top: Math.min(margin.top + (active + 1) * ROW_H, Math.max(0, height - 40)) }}
          >
            <p className="font-semibold text-navy-900">
              {activeRow.label}
              {activeRow.sublabel && <span className="font-normal text-slate-500"> · {activeRow.sublabel}</span>}
            </p>
            <ul className="mt-1 space-y-0.5 text-slate-700">
              {activeRow.marks.slice(0, 8).map((m, j) => (
                <li key={j} className="tabular flex items-center gap-1.5">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={m.date < today ? { border: '2px solid #94a3b8' } : { background: KIND_COLORS[m.kind] }}
                    aria-hidden="true"
                  />
                  {m.description}
                </li>
              ))}
              {activeRow.marks.length > 8 && <li className="text-slate-500">+{activeRow.marks.length - 8} more</li>}
            </ul>
            {activeRow.detail && <div className="mt-1 text-slate-600">{activeRow.detail}</div>}
          </div>
        )}
      </div>
      <p className="mt-2 text-xs text-slate-500">
        Dots mark listed expiration dates ({formatDate(today)} shown as Today). Bars show time remaining from today. The
        Orange Book does not publish patent issue dates or exclusivity start dates, so earlier history is not drawn.
      </p>
    </div>
  );
}
