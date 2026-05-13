// Recommendation card. Renders one RecommendedResolution with citations
// that link back to the originating source row, plus the missing_evidence
// flag when set.

import type { ApprovalTask, RecommendedResolution } from '../osdk/types';

export function RecommendationCard(props: {
  recommendation: RecommendedResolution;
  existingTask: ApprovalTask | null;
  onApproveOrReject: () => void;
}): JSX.Element {
  const { recommendation, existingTask, onApproveOrReject } = props;
  const decided = existingTask !== null;

  return (
    <article className={`rec-card ${recommendation.policy_blocked ? 'policy-blocked' : ''}`}>
      <header>
        {/* Score and badges are header-level siblings of the h3 so the
            header's `display: flex; gap` actually produces visible whitespace.
            Nesting them inside the h3 made them collapse against the
            action name (e.g. "NotifyCustomerscore 0.64"). */}
        <h3 className="action-name">{recommendation.action_type}</h3>
        <span
          className="score"
          title="Evaluator confidence (0–1): 0.85+ high, 0.55–0.85 plausible top pick, 0.25–0.55 fallback, <0.1 transparency only."
        >
          score {recommendation.score.toFixed(2)}
        </span>
        {recommendation.missing_evidence ? (
          <span className="badge missing-evidence">missing evidence</span>
        ) : null}
        {recommendation.policy_blocked ? (
          <span className="badge blocked">policy blocked</span>
        ) : null}
      </header>

      <p className="rationale">{recommendation.rationale}</p>

      {recommendation.risk_notes ? (
        <p className="risk-notes">
          <strong>Risk:</strong> {recommendation.risk_notes}
        </p>
      ) : null}

      <details>
        <summary>Payload</summary>
        <pre className="payload">{JSON.stringify(recommendation.payload, null, 2)}</pre>
      </details>

      <h4>Citations ({recommendation.citations.length})</h4>
      <ul className="cite-list">
        {recommendation.citations.map((c, i) => (
          <li key={i}>
            <span className={`cite-source cite-${c.source}`}>{c.source.toUpperCase()}</span>{' '}
            <span className="mono">{c.ref}</span> · field <code>{c.field}</code>
          </li>
        ))}
      </ul>

      <div className="rec-actions">
        {decided ? (
          <span className={`badge decision-${existingTask.decision}`}>
            {existingTask.decision} by {existingTask.reviewer}
          </span>
        ) : (
          <button
            type="button"
            onClick={onApproveOrReject}
            disabled={recommendation.policy_blocked}
            title={recommendation.policy_blocked ? 'Policy-blocked recommendations cannot be approved.' : ''}
          >
            Review →
          </button>
        )}
      </div>
    </article>
  );
}
