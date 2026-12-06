import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { formatNumber } from '../lib/format.ts';

/** Measures an element's width so SVG charts render at true pixel size (crisp text on mobile). */
export function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const ro = new ResizeObserver((entries) => setWidth(Math.floor(entries[0].contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

export const SERIES = {
  1: 'var(--color-series-1)',
  2: 'var(--color-series-2)',
  3: 'var(--color-series-3)',
  muted: 'var(--color-series-muted)',
} as const;

export function Legend({ items }: { items: { label: string; color: string; shape?: 'square' | 'dot' | 'ring' }[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-2.5 ${i.shape === 'square' ? 'rounded-sm' : 'rounded-full'}`}
            style={i.shape === 'ring' ? { border: `2px solid ${i.color}` } : { background: i.color }}
          />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

export function ChartCard({
  title,
  subtitle,
  legend,
  children,
  table,
}: {
  title: string;
  subtitle?: ReactNode;
  legend?: ReactNode;
  children: ReactNode;
  table?: ReactNode;
}) {
  return (
    <section className="card p-5" aria-label={title}>
      <h2 className="text-base font-semibold text-navy-900">{title}</h2>
      {subtitle && <p className="mt-1 text-sm text-slate-600">{subtitle}</p>}
      {legend && <div className="mt-3">{legend}</div>}
      <div className="mt-4">{children}</div>
      {table && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-teal-700 hover:underline">Show data table</summary>
          <div className="mt-2 max-h-72 overflow-auto">{table}</div>
        </details>
      )}
    </section>
  );
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(v));
  const n = v / pow;
  const step = [1, 1.2, 1.6, 2, 2.4, 3, 4, 5, 6, 8, 10].find((s) => n <= s) ?? 10;
  return step * pow;
}

const compact = (n: number) => (n >= 10000 ? `${Math.round(n / 1000)}K` : formatNumber(n));

export interface ColumnDatum {
  label: string;
  values: number[];
}

/** Vertical columns, optionally stacked (values[0] at the bottom). */
export function ColumnChart({
  data,
  colors,
  seriesNames,
  height = 240,
  labelEvery = 1,
}: {
  data: ColumnDatum[];
  colors: string[];
  seriesNames: string[];
  height?: number;
  labelEvery?: number;
}) {
  const [ref, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const margin = { top: 12, right: 8, bottom: 26, left: 44 };
  const innerW = Math.max(0, width - margin.left - margin.right);
  const innerH = height - margin.top - margin.bottom;
  const max = niceMax(Math.max(0, ...data.map((d) => d.values.reduce((a, b) => a + b, 0))));
  const band = data.length ? innerW / data.length : 0;
  const barW = Math.min(24, Math.max(2, band - 2));
  const y = (v: number) => innerH - (v / max) * innerH;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * max);
  const hovered = hover !== null ? data[hover] : null;

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg width={width} height={height} role="img" aria-label={`Column chart: ${seriesNames.join(' and ')}`}>
          <g transform={`translate(${margin.left},${margin.top})`}>
            {ticks.map((t) => (
              <g key={t} transform={`translate(0,${y(t)})`}>
                <line x1={0} x2={innerW} stroke="#e2e8f0" strokeWidth={1} />
                <text x={-8} dy="0.32em" textAnchor="end" className="tabular fill-slate-500 text-[11px]">
                  {compact(t)}
                </text>
              </g>
            ))}
            {data.map((d, i) => {
              const x = i * band + (band - barW) / 2;
              let acc = 0;
              const total = d.values.reduce((a, b) => a + b, 0);
              return (
                <g key={d.label}>
                  {d.values.map((v, s) => {
                    if (v <= 0) return null;
                    const y0 = y(acc);
                    acc += v;
                    const y1 = y(acc);
                    const isTop = acc === total;
                    const h = Math.max(0, y0 - y1 - (s > 0 ? 2 : 0));
                    const r = isTop ? Math.min(4, barW / 2, h) : 0;
                    // Rounded top on the last segment only; square at the baseline.
                    const path = `M${x},${y1 + h} V${y1 + r} Q${x},${y1} ${x + r},${y1} H${x + barW - r} Q${x + barW},${y1} ${x + barW},${y1 + r} V${y1 + h} Z`;
                    return <path key={s} d={path} fill={colors[s]} opacity={hover === null || hover === i ? 1 : 0.45} />;
                  })}
                  {i % labelEvery === 0 && (
                    <text x={i * band + band / 2} y={innerH + 18} textAnchor="middle" className="tabular fill-slate-500 text-[11px]">
                      {d.label}
                    </text>
                  )}
                  <rect
                    x={i * band}
                    y={0}
                    width={band}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                  />
                </g>
              );
            })}
            <line x1={0} x2={innerW} y1={innerH} y2={innerH} stroke="#94a3b8" strokeWidth={1} />
          </g>
        </svg>
      )}
      {hovered && hover !== null && (
        <div
          className="pointer-events-none absolute z-10 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md"
          style={{
            left: Math.min(Math.max(margin.left + hover * band + band / 2 - 70, 0), Math.max(0, width - 150)),
            top: 0,
          }}
        >
          <p className="font-semibold text-navy-900">{hovered.label}</p>
          {hovered.values.map((v, s) => (
            <p key={s} className="tabular flex items-center gap-1.5 text-slate-700">
              <span className="inline-block h-2 w-2 rounded-sm" style={{ background: colors[s] }} aria-hidden="true" />
              {seriesNames[s]}: {formatNumber(v)}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

/** Horizontal ranked bars built from HTML so labels wrap naturally on small screens. */
export function BarList({
  data,
  color = SERIES[1],
  valueLabel,
}: {
  data: { label: ReactNode; key: string; value: number; title?: string }[];
  color?: string;
  valueLabel: string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <ol className="space-y-2.5">
      {data.map((d) => (
        <li key={d.key} className="grid grid-cols-[minmax(0,1fr)] gap-1 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:items-center sm:gap-3" title={d.title}>
          <span className="truncate text-sm text-slate-700">{d.label}</span>
          <span className="flex items-center gap-2">
            <span className="h-3 rounded-r" style={{ width: `${(d.value / max) * 85}%`, minWidth: 2, background: color }} aria-hidden="true" />
            <span className="tabular text-xs font-medium text-slate-700">
              {formatNumber(d.value)}
              <span className="sr-only"> {valueLabel}</span>
            </span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="table-base">
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j} className="tabular">
                {typeof c === 'number' ? formatNumber(c) : c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
