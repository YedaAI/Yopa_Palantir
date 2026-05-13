// Inline-SVG charts used on the home page. Two reasons not to pull in
// recharts/chart.js for this:
// - the home page shows two small charts; a library would dominate the
//   bundle and make the cuopt-style lean-app feel disappear.
// - the data shapes are tiny (4 bars, 3 donut slices); hand-rolled SVG is
//   ~50 LoC each and lets us match the panel theme without overrides.
//
// Each chart accepts an optional `href`/`onSliceClick` per data entry so the
// home page can wire chart elements to filtered inbox routes — clicking the
// "Status conflict" bar takes the operator straight to the inbox filtered
// to that exception_type.

import type { ReactElement } from 'react';
import { Link } from 'react-router-dom';

export type LabeledCount = { label: string; value: number; href?: string };

export function HorizontalBarChart({
  data,
  emptyMessage = 'No data yet.',
}: {
  data: LabeledCount[];
  emptyMessage?: string;
}): ReactElement {
  const max = Math.max(...data.map((d) => d.value), 1);
  if (data.length === 0) return <p className="empty">{emptyMessage}</p>;
  return (
    <div className="bar-chart">
      {data.map((row) => {
        const body = (
          <>
            <span className="bar-label">{row.label}</span>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{ width: `${Math.max((row.value / max) * 100, 2)}%` }}
                aria-label={`${row.label}: ${row.value}`}
              />
            </div>
            <span className="bar-value">{row.value}</span>
          </>
        );
        if (row.href !== undefined) {
          return (
            <Link key={row.label} to={row.href} className="bar-row bar-row-link">
              {body}
            </Link>
          );
        }
        return (
          <div key={row.label} className="bar-row">
            {body}
          </div>
        );
      })}
    </div>
  );
}

export type DonutSlice = {
  label: string;
  value: number;
  color: string;
  href?: string;
};

export function DonutChart({
  data,
  size = 160,
}: {
  data: DonutSlice[];
  size?: number;
}): ReactElement {
  const total = data.reduce((sum, d) => sum + d.value, 0);
  const cx = size / 2;
  const cy = size / 2;
  const r = size / 2 - 8;
  const innerR = r * 0.6;

  if (total === 0) {
    return (
      <svg viewBox={`0 0 ${size} ${size}`} className="donut">
        <circle cx={cx} cy={cy} r={r} fill="var(--panel-2)" />
        <text x={cx} y={cy} textAnchor="middle" dominantBaseline="middle" fill="var(--muted)">
          0
        </text>
      </svg>
    );
  }

  let cumulative = 0;
  return (
    <div className="donut-wrap">
      <svg viewBox={`0 0 ${size} ${size}`} className="donut" role="img">
        {data.map((slice) => {
          const fraction = slice.value / total;
          const startAngle = (cumulative / total) * Math.PI * 2 - Math.PI / 2;
          const endAngle = ((cumulative + slice.value) / total) * Math.PI * 2 - Math.PI / 2;
          cumulative += slice.value;
          const x1 = cx + r * Math.cos(startAngle);
          const y1 = cy + r * Math.sin(startAngle);
          const x2 = cx + r * Math.cos(endAngle);
          const y2 = cy + r * Math.sin(endAngle);
          const largeArc = fraction > 0.5 ? 1 : 0;
          // For a full circle (fraction == 1) the arc path is undefined;
          // fall back to a single <circle> element to avoid an invisible slice.
          if (fraction === 1) {
            return slice.href !== undefined ? (
              <Link key={slice.label} to={slice.href}>
                <circle cx={cx} cy={cy} r={r} fill={slice.color}>
                  <title>{`${slice.label}: ${slice.value}`}</title>
                </circle>
              </Link>
            ) : (
              <circle key={slice.label} cx={cx} cy={cy} r={r} fill={slice.color} />
            );
          }
          const path = (
            <path
              d={`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`}
              fill={slice.color}
              className={slice.href ? 'slice-clickable' : undefined}
            >
              <title>{`${slice.label}: ${slice.value}`}</title>
            </path>
          );
          return slice.href !== undefined ? (
            <Link key={slice.label} to={slice.href}>
              {path}
            </Link>
          ) : (
            <g key={slice.label}>{path}</g>
          );
        })}
        {/* Inner cut-out + total label */}
        <circle cx={cx} cy={cy} r={innerR} fill="var(--panel)" />
        <text
          x={cx}
          y={cy - 4}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="22"
          fontWeight="700"
          fill="var(--text)"
        >
          {total}
        </text>
        <text
          x={cx}
          y={cy + 14}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="10"
          fill="var(--muted)"
        >
          total
        </text>
      </svg>
      <ul className="donut-legend">
        {data.map((slice) => {
          const swatch = <span className="legend-swatch" style={{ background: slice.color }} />;
          const inner = (
            <>
              {swatch}
              {slice.label}
              <span className="legend-value">{slice.value}</span>
            </>
          );
          return slice.href !== undefined ? (
            <li key={slice.label}>
              <Link to={slice.href} className="legend-link">
                {inner}
              </Link>
            </li>
          ) : (
            <li key={slice.label}>{inner}</li>
          );
        })}
      </ul>
    </div>
  );
}
