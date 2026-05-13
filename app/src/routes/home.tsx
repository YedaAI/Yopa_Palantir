// Home / overview screen.
//
// Phase-12 polish: every stat card, bar-chart row, and donut slice is a
// link into the inbox or the audit trail, filtered by what the visual is
// already showing. Clicking the "Status conflict" bar takes you to
// `/inbox?type=status_conflict`; clicking the high-severity donut slice
// takes you to `/inbox?severity=high`.

import { Link } from 'react-router-dom';

import { DonutChart, HorizontalBarChart, type LabeledCount, type DonutSlice } from '../components/charts';
import { client } from '../osdk/client';
import {
  ApprovalTaskDef,
  OrderExceptionDef,
  RecommendedResolutionDef,
} from '../osdk/object-defs';
import type { ExceptionType, Severity } from '../osdk/types';
import { useOsdkQuery } from '../osdk/useOsdkQuery';

const EXCEPTION_LABEL: Record<ExceptionType, string> = {
  status_conflict: 'Status conflict',
  due_date_risk: 'Due-date risk',
  owner_mismatch: 'Owner mismatch',
  quantity_drift: 'Quantity drift',
};

const SEVERITY_COLOR: Record<Severity, string> = {
  high: '#e26d6d',
  medium: '#f0a830',
  low: '#6db1d8',
};

export function Home(): JSX.Element {
  const query = useOsdkQuery(
    async () => {
      const [allPage, openPage, tasksPage] = await Promise.all([
        client(OrderExceptionDef).fetchPage(),
        client(OrderExceptionDef).where({ state: { $eq: 'open' } }).fetchPage(),
        client(ApprovalTaskDef).fetchPage(),
      ]);
      const allExceptions = allPage.data;
      const openExceptions = openPage.data;
      const tasks = [...tasksPage.data].sort((a, b) => b.decided_at.localeCompare(a.decided_at));

      // Each chart row carries an `href` to the inbox filtered by that
      // dimension — keeps the chart component itself agnostic of how
      // navigation works.
      const byType: LabeledCount[] = (
        ['status_conflict', 'due_date_risk', 'owner_mismatch', 'quantity_drift'] as ExceptionType[]
      ).map((t) => ({
        label: EXCEPTION_LABEL[t],
        value: openExceptions.filter((e) => e.exception_type === t).length,
        href: `/inbox?type=${t}`,
      }));

      const bySeverity: DonutSlice[] = (['high', 'medium', 'low'] as Severity[]).map((sev) => ({
        label: sev,
        value: openExceptions.filter((e) => e.severity === sev).length,
        color: SEVERITY_COLOR[sev],
        href: `/inbox?severity=${sev}`,
      }));

      const approved = tasks.filter((t) => t.decision === 'approved').length;
      const approvalRate = tasks.length === 0 ? null : Math.round((approved / tasks.length) * 100);

      const recentTasksHydrated = await Promise.all(
        tasks.slice(0, 5).map(async (t) => ({
          task: t,
          rec: await client(RecommendedResolutionDef).fetchOneOrNull(t.resolution_id),
        })),
      );

      return {
        totalOpen: openExceptions.length,
        totalAll: allExceptions.length,
        highCount: openExceptions.filter((e) => e.severity === 'high').length,
        decisionsCount: tasks.length,
        approvalRate,
        byType,
        bySeverity,
        recentTasksHydrated,
      };
    },
    [],
  );

  if (query.status === 'error') {
    return (
      <section>
        <p className="error">{query.error.message}</p>
      </section>
    );
  }

  if (query.status === 'loading') {
    return (
      <section>
        <p className="empty">Loading overview…</p>
      </section>
    );
  }

  const stats = query.data;

  return (
    <section>
      <div className="page-header">
        <h1>Overview</h1>
        <p className="page-sub">
          Live snapshot of the order-exception queue. Click any stat or chart to drill in.
        </p>
      </div>

      <div className="stat-grid">
        <StatCard
          label="Open exceptions"
          value={stats.totalOpen}
          href="/inbox"
          hint="See all open exceptions →"
        />
        <StatCard
          label="High severity"
          value={stats.highCount}
          tone="warn"
          href="/inbox?severity=high"
          hint="High-severity exceptions →"
        />
        <StatCard
          label="Decisions recorded"
          value={stats.decisionsCount}
          href="/audit"
          hint="Audit trail →"
        />
        <StatCard
          label="Approval rate"
          value={stats.approvalRate === null ? '—' : `${stats.approvalRate}%`}
          {...(stats.approvalRate !== null && stats.approvalRate >= 75
            ? ({ tone: 'ok' } as const)
            : {})}
          href="/audit"
          hint="Audit trail →"
        />
      </div>

      <div className="chart-grid">
        <div className="chart-card">
          <h3>Exceptions by type (open)</h3>
          <HorizontalBarChart data={stats.byType} emptyMessage="No open exceptions." />
        </div>
        <div className="chart-card">
          <h3>Severity distribution (open)</h3>
          <DonutChart data={stats.bySeverity} />
        </div>
      </div>

      <div className="recent-activity">
        <div className="rec-header">
          <h3>Recent decisions</h3>
          <Link to="/audit" className="link-arrow">
            full audit trail →
          </Link>
        </div>
        {stats.recentTasksHydrated.length === 0 ? (
          <p className="empty">No decisions yet.</p>
        ) : (
          <ul className="recent-list">
            {stats.recentTasksHydrated.map(({ task, rec }) => (
              <li key={task.id}>
                <span className={`badge decision-${task.decision}`}>{task.decision}</span>
                <span className="mono dim">{task.decided_at.slice(0, 10)}</span>
                <span>
                  {rec ? (
                    <Link to={`/exception/${rec.exception_id}`}>
                      {rec.action_type} <span className="dim">on {rec.exception_id}</span>
                    </Link>
                  ) : (
                    <span className="dim">resolution missing</span>
                  )}
                </span>
                <span className="dim">by {task.reviewer}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Link to="/inbox" className="cta">
        Open the inbox →
      </Link>
    </section>
  );
}

function StatCard(props: {
  label: string;
  value: string | number;
  tone?: 'warn' | 'ok';
  href?: string;
  hint?: string;
}): JSX.Element {
  const toneClass = props.tone ? ` tone-${props.tone}` : '';
  const body = (
    <>
      <span className="stat-value">{props.value}</span>
      <span className="stat-label">{props.label}</span>
      {props.hint && props.href ? <span className="stat-hint">{props.hint}</span> : null}
    </>
  );
  if (props.href !== undefined) {
    return (
      <Link to={props.href} className={`stat-card stat-card-link${toneClass}`}>
        {body}
      </Link>
    );
  }
  return <div className={`stat-card${toneClass}`}>{body}</div>;
}
