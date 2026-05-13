// Approval drawer. The operator approves or rejects; both paths write an
// ApprovalTask via the
// OSDK-shape client. On approve, the typed action wrapper from
// @yopa/functions is invoked through `client.applyAction` so the
// architecture's "no writeback without an ApprovalTask" invariant (§6.1)
// holds at the type level.

import { useState } from 'react';

import { client } from '../osdk/client';
import { AssignOwnerAction } from '../osdk/object-defs';
import type { ApprovalTask, RecommendedResolution } from '../osdk/types';

const DEFAULT_REVIEWER = 'demo.operator';

export function ApprovalDrawer(props: {
  recommendation: RecommendedResolution;
  onClose: () => void;
  onDecided: (task: ApprovalTask) => void;
}): JSX.Element {
  const { recommendation, onClose, onDecided } = props;
  const [comment, setComment] = useState('');
  const [reviewer, setReviewer] = useState(DEFAULT_REVIEWER);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function decide(decision: 'approved' | 'rejected'): Promise<void> {
    setSubmitting(true);
    setError(null);
    try {
      const task = await client.createApprovalTask({
        resolution_id: recommendation.id,
        reviewer,
        decision,
        ...(comment.length > 0 ? { comment } : {}),
      });
      // Apply the typed action only on approve, and only for AssignOwner —
      // the one action wired end-to-end in v0.1. Other action types still
      // write the ApprovalTask (so the audit row exists) but skip the
      // fixture mutation. The architecture's writeback path is the same;
      // wiring the other four is the v0.2 lift.
      if (
        decision === 'approved' &&
        recommendation.action_type === 'AssignOwner'
      ) {
        const payload = recommendation.payload as {
          unified_order_id: string;
          new_owner: string;
        };
        await client.applyAction(AssignOwnerAction, {
          unifiedOrderId: payload.unified_order_id,
          newOwner: payload.new_owner,
          approvalTaskId: task.id,
        });
      }
      onDecided(task);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside
        className="drawer"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Approve or reject"
      >
        <header>
          <h2>Approve {recommendation.action_type}</h2>
          <button type="button" className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <p className="rationale">{recommendation.rationale}</p>

        <label>
          <span>Reviewer</span>
          <input
            type="text"
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
            spellCheck={false}
          />
        </label>

        <label>
          <span>Comment (required on reject; optional on approve)</span>
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            rows={3}
            placeholder="Why approving or rejecting…"
          />
        </label>

        {error ? <p className="error">{error}</p> : null}

        <footer>
          <button
            type="button"
            className="reject"
            onClick={() => void decide('rejected')}
            disabled={comment.trim().length === 0 || submitting}
            title={comment.trim().length === 0 ? 'Add a comment to reject.' : ''}
          >
            Reject
          </button>
          <button
            type="button"
            className="approve"
            onClick={() => void decide('approved')}
            disabled={submitting}
          >
            {submitting ? 'Applying…' : 'Approve & apply'}
          </button>
        </footer>
      </aside>
    </div>
  );
}
