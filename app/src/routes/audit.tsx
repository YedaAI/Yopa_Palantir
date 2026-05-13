// Audit trail screen. Reverse-chronological list of every ApprovalTask
// through the OSDK-shape async client.

import { Link } from 'react-router-dom';

import { client, sorted } from '../osdk/client';
import { RecommendedResolutionDef } from '../osdk/object-defs';
import { useOsdkQuery } from '../osdk/useOsdkQuery';

export function Audit(): JSX.Element {
  const query = useOsdkQuery(
    async () => {
      const tasks = await sorted.approvalTasksByDecidedAt();
      const hydrated = await Promise.all(
        tasks.map(async (t) => ({
          task: t,
          rec: await client(RecommendedResolutionDef).fetchOneOrNull(t.resolution_id),
        })),
      );
      return hydrated;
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
        <p className="empty">Loading audit trail…</p>
      </section>
    );
  }

  const rows = query.data;

  return (
    <section>
      <div className="page-header">
        <h1>Audit trail</h1>
        <p className="page-sub">
          {rows.length} decision{rows.length === 1 ? '' : 's'} recorded
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="empty">
          No decisions yet. Approve or reject a recommendation to populate the trail.
        </p>
      ) : (
        <table className="audit-table">
          <thead>
            <tr>
              <th>Decided</th>
              <th>Reviewer</th>
              <th>Action</th>
              <th>Decision</th>
              <th>Comment</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ task, rec }) => (
              <tr key={task.id}>
                <td>{task.decided_at.replace('T', ' ').slice(0, 16)}</td>
                <td>{task.reviewer}</td>
                <td>
                  {rec ? (
                    <Link to={`/exception/${rec.exception_id}`}>
                      {rec.action_type} <span className="mono dim">{rec.exception_id}</span>
                    </Link>
                  ) : (
                    <span className="dim">resolution missing</span>
                  )}
                </td>
                <td>
                  <span className={`badge decision-${task.decision}`}>{task.decision}</span>
                </td>
                <td className="comment">{task.comment ?? <span className="dim">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
