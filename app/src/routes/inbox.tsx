// Inbox screen.
//
// Phase-12 polish: reads optional `?severity=` and `?type=` query params so
// the home-page stat cards and chart elements can deep-link into a filtered
// view. Active filters render as chips with a clear button. Without query
// params the page behaves identically to before (all open exceptions).

import { Link, useNavigate, useSearchParams } from 'react-router-dom';

import { client, sorted } from '../osdk/client';
import { CustomerDef, UnifiedOrderDef } from '../osdk/object-defs';
import type { ExceptionType, OrderException, Severity } from '../osdk/types';
import { useOsdkQuery } from '../osdk/useOsdkQuery';

const EXCEPTION_LABEL: Record<ExceptionType, string> = {
  status_conflict: 'Status conflict',
  due_date_risk: 'Due-date risk',
  owner_mismatch: 'Owner mismatch',
  quantity_drift: 'Quantity drift',
};

const SEVERITY_CLASS: Record<Severity, string> = {
  high: 'sev-high',
  medium: 'sev-medium',
  low: 'sev-low',
};

const VALID_TYPES = new Set<ExceptionType>([
  'status_conflict',
  'due_date_risk',
  'owner_mismatch',
  'quantity_drift',
]);
const VALID_SEVERITIES = new Set<Severity>(['high', 'medium', 'low']);

function parseFilters(params: URLSearchParams): {
  type: ExceptionType | null;
  severity: Severity | null;
} {
  const t = params.get('type');
  const s = params.get('severity');
  return {
    type: t && VALID_TYPES.has(t as ExceptionType) ? (t as ExceptionType) : null,
    severity: s && VALID_SEVERITIES.has(s as Severity) ? (s as Severity) : null,
  };
}

export function Inbox(): JSX.Element {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const filters = parseFilters(searchParams);
  const filterKey = `${filters.type ?? ''}|${filters.severity ?? ''}`;

  const query = useOsdkQuery(
    async () => {
      const rows = await sorted.openExceptionsBySeverity();
      const filtered = rows.filter((ex) => matchesFilters(ex, filters));
      const decorated = await Promise.all(
        filtered.map(async (ex) => {
          const order = await client(UnifiedOrderDef).fetchOneOrNull(ex.unified_order_id);
          const customer = order
            ? await client(CustomerDef).fetchOneOrNull(order.customer_id)
            : null;
          return { ex, order, customer };
        }),
      );
      return decorated;
    },
    [filterKey],
  );

  const activeFilters: Array<{ label: string; clearTo: string }> = [];
  if (filters.type) {
    activeFilters.push({
      label: `type = ${EXCEPTION_LABEL[filters.type]}`,
      clearTo: clearParam(searchParams, 'type'),
    });
  }
  if (filters.severity) {
    activeFilters.push({
      label: `severity = ${filters.severity}`,
      clearTo: clearParam(searchParams, 'severity'),
    });
  }

  return (
    <section>
      <div className="page-header">
        <h1>Open exceptions</h1>
        <p className="page-sub">
          {query.status === 'ready' ? `${query.data.length} shown` : 'Loading…'} · sorted by severity
        </p>
      </div>

      {activeFilters.length > 0 ? (
        <div className="filter-chips">
          {activeFilters.map((f) => (
            <Link key={f.label} to={f.clearTo} className="filter-chip" title="Clear this filter">
              {f.label} <span className="filter-chip-x">×</span>
            </Link>
          ))}
          {activeFilters.length > 1 ? (
            <Link to="/inbox" className="filter-chip filter-chip-clear-all">
              clear all
            </Link>
          ) : null}
        </div>
      ) : null}

      {query.status === 'error' ? (
        <p className="error">{query.error.message}</p>
      ) : query.status === 'loading' ? (
        <p className="empty">Loading exceptions…</p>
      ) : (
        <table className="inbox-table">
          <thead>
            <tr>
              <th>Type</th>
              <th>Severity</th>
              <th>Customer</th>
              <th>Order</th>
              <th>Opened</th>
            </tr>
          </thead>
          <tbody>
            {query.data.map(({ ex, order, customer }) => (
              <tr
                key={ex.id}
                className="inbox-row"
                onClick={() => navigate(`/exception/${ex.id}`)}
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') navigate(`/exception/${ex.id}`);
                }}
              >
                <td>{EXCEPTION_LABEL[ex.exception_type]}</td>
                <td>
                  <span className={`sev-pill ${SEVERITY_CLASS[ex.severity]}`}>{ex.severity}</span>
                </td>
                <td>{customer?.name ?? '—'}</td>
                <td className="mono">{order?.external_po ?? '—'}</td>
                <td>{ex.opened_at.slice(0, 10)}</td>
              </tr>
            ))}
            {query.data.length === 0 ? (
              <tr>
                <td colSpan={5} className="empty">
                  No open exceptions {activeFilters.length > 0 ? 'match the active filters' : ''}.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      )}
    </section>
  );
}

function matchesFilters(
  ex: OrderException,
  filters: { type: ExceptionType | null; severity: Severity | null },
): boolean {
  if (filters.type && ex.exception_type !== filters.type) return false;
  if (filters.severity && ex.severity !== filters.severity) return false;
  return true;
}

function clearParam(params: URLSearchParams, key: string): string {
  const next = new URLSearchParams(params);
  next.delete(key);
  const qs = next.toString();
  return qs ? `/inbox?${qs}` : '/inbox';
}
