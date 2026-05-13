// Detail screen. Reads through the OSDK-shape async client.

import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';

import { ApprovalDrawer } from '../components/ApprovalDrawer';
import { RecommendationCard } from '../components/RecommendationCard';
import { client, sorted } from '../osdk/client';
import {
  ApprovalTaskDef,
  CustomerDef,
  OrderExceptionDef,
  SourceOrderRowDef,
  UnifiedOrderDef,
} from '../osdk/object-defs';
import type {
  ApprovalTask,
  CitationSource,
  RecommendedResolution,
  SourceOrderRow,
} from '../osdk/types';
import { useOsdkQuery } from '../osdk/useOsdkQuery';

const CONFLICT_FIELDS = ['status', 'due_date', 'owner', 'quantity', 'unit_price'] as const;
type ConflictField = (typeof CONFLICT_FIELDS)[number];

export function Detail(): JSX.Element {
  const { exceptionId = '' } = useParams<{ exceptionId: string }>();

  // Bumping this re-runs the queries after approval drawer mutations.
  const [refreshTick, setRefreshTick] = useState(0);
  const [openDrawerFor, setOpenDrawerFor] = useState<RecommendedResolution | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [regenError, setRegenError] = useState<string | null>(null);

  const query = useOsdkQuery(
    async () => {
      const exception = await client(OrderExceptionDef).fetchOneOrNull(exceptionId);
      if (!exception) return null;
      const order = await client(UnifiedOrderDef).fetchOneOrNull(exception.unified_order_id);
      if (!order) return { exception, order: null };
      const [customer, a, b, recommendations] = await Promise.all([
        client(CustomerDef).fetchOneOrNull(order.customer_id),
        client(SourceOrderRowDef).fetchOneOrNull(order.source_a_ref),
        client(SourceOrderRowDef).fetchOneOrNull(order.source_b_ref),
        sorted.recommendationsByScore(exception.id),
      ]);
      // Pre-load any existing tasks for each recommendation so the cards
      // know if they're already decided.
      const taskByResolution = new Map<string, ApprovalTask>();
      const { data: tasks } = await client(ApprovalTaskDef).fetchPage();
      for (const t of tasks) taskByResolution.set(t.resolution_id, t);
      return { exception, order, customer, a, b, recommendations, taskByResolution };
    },
    [exceptionId, refreshTick],
  );

  async function regenerate(): Promise<void> {
    if (!query.data?.exception) return;
    setRegenerating(true);
    setRegenError(null);
    try {
      const response = await fetch('/api/regenerate-recommendation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exceptionId: query.data.exception.id }),
      });
      const payload = (await response.json()) as
        | { error: string }
        | { exception_id: string; missing_evidence: boolean; recommendations: unknown[] };
      if (!response.ok || 'error' in payload) {
        const errMsg = 'error' in payload ? payload.error : `HTTP ${response.status}`;
        throw new Error(errMsg);
      }
      const now = Date.now();
      const replacements: RecommendedResolution[] = payload.recommendations.map((raw, idx) => {
        const r = raw as {
          action_type: RecommendedResolution['action_type'];
          payload: Record<string, unknown>;
          rationale: string;
          citations: Array<{ source: CitationSource; ref: string; field: string }>;
          risk_notes: string;
          score: number;
          policy_blocked?: boolean;
        };
        return {
          id: `RR-MODEL-${now}-${idx}`,
          exception_id: query.data!.exception!.id,
          action_type: r.action_type,
          payload: r.payload,
          rationale: r.rationale,
          citations: r.citations,
          risk_notes: r.risk_notes,
          score: r.score,
          policy_blocked: r.policy_blocked ?? false,
          missing_evidence: payload.missing_evidence,
        };
      });
      await client.replaceRecommendationsForException(
        query.data!.exception!.id,
        replacements,
      );
      setRefreshTick((t) => t + 1);
    } catch (e) {
      setRegenError(e instanceof Error ? e.message : String(e));
    } finally {
      setRegenerating(false);
    }
  }

  if (query.status === 'error') {
    return (
      <section>
        <p className="error">{query.error.message}</p>
        <Link to="/inbox">← back to inbox</Link>
      </section>
    );
  }
  if (query.status === 'loading') {
    return (
      <section>
        <p className="empty">Loading exception…</p>
      </section>
    );
  }
  if (!query.data) {
    return (
      <section>
        <p className="empty">Exception {exceptionId} not found.</p>
        <Link to="/inbox">← back to inbox</Link>
      </section>
    );
  }

  const { exception, order, customer, a, b, recommendations, taskByResolution } = query.data;
  if (!order || !customer || !a || !b) {
    return (
      <section>
        <p className="empty">Order context missing for {exception.id}.</p>
        <Link to="/inbox">← back to inbox</Link>
      </section>
    );
  }

  const conflictMap = computeConflictMap(a, b);

  return (
    <section>
      <Link to="/inbox" className="back-link">
        ← inbox
      </Link>
      <div className="page-header">
        <h1>
          {exception.exception_type.replace('_', ' ')} · {customer.name}
        </h1>
        <p className="page-sub">
          {exception.id} · severity {exception.severity} · opened {exception.opened_at.slice(0, 10)}
        </p>
      </div>

      <h2>Source rows</h2>
      <div className="source-grid">
        <SourceColumn label="Source A" row={a} conflicts={conflictMap} />
        <SourceColumn label="Source B" row={b} conflicts={conflictMap} />
      </div>

      <div className="rec-header">
        <h2>Recommendations ({recommendations.length})</h2>
        <button
          type="button"
          className="regenerate"
          onClick={() => void regenerate()}
          disabled={regenerating}
          title="Calls logic/recommend_action via the dev-server proxy. Needs ANTHROPIC_API_KEY in the dev env."
        >
          {regenerating ? 'Regenerating with model…' : 'Regenerate with model'}
        </button>
      </div>
      <p className="rec-explainer">
        Sorted by <strong>score</strong> (0–1) — the evaluator's confidence that the action is the
        right next step given evidence + policy. <code>0.85+</code> = high confidence,{' '}
        <code>0.55–0.85</code> = plausible top pick, <code>0.25–0.55</code> = reasonable fallback,{' '}
        <code>&lt;0.1</code> = transparency only (policy-blocked or low-evidence).
      </p>
      {regenError ? <RegenerateError error={regenError} /> : null}
      {recommendations.length === 0 ? (
        <p className="empty">No recommendations yet.</p>
      ) : (
        <ul className="rec-list">
          {recommendations.map((rec) => (
            <li key={rec.id}>
              <RecommendationCard
                recommendation={rec}
                existingTask={taskByResolution.get(rec.id) ?? null}
                onApproveOrReject={() => setOpenDrawerFor(rec)}
              />
            </li>
          ))}
        </ul>
      )}

      {openDrawerFor !== null ? (
        <ApprovalDrawer
          recommendation={openDrawerFor}
          onClose={() => setOpenDrawerFor(null)}
          onDecided={() => {
            setRefreshTick((t) => t + 1);
            setOpenDrawerFor(null);
          }}
        />
      ) : null}
    </section>
  );
}

function RegenerateError({ error }: { error: string }): JSX.Element {
  const schemaMarker = 'Model output failed schema validation after retry:';
  if (error.startsWith(schemaMarker)) {
    return (
      <div className="error">
        <p>
          The model returned a response that didn't match the expected schema after one retry. This
          is the architecture's §6.2 reject-don't-coerce path — the previous recommendations are
          still showing. Click <strong>Regenerate with model</strong> again to retry, or adjust the
          prompt in <code>logic/recommend_action/prompt.md</code>.
        </p>
        <details>
          <summary>Raw validation issues</summary>
          <pre className="payload">{error.slice(schemaMarker.length).trim()}</pre>
        </details>
      </div>
    );
  }
  return <p className="error">{error}</p>;
}

function SourceColumn({
  label,
  row,
  conflicts,
}: {
  label: string;
  row: SourceOrderRow;
  conflicts: Set<ConflictField>;
}): JSX.Element {
  return (
    <div className="source-col">
      <h3>
        {label} <span className="mono">{row.order_id}</span>
      </h3>
      <dl>
        {CONFLICT_FIELDS.map((field) => (
          <FieldRow
            key={field}
            field={field}
            value={String(row[field])}
            highlighted={conflicts.has(field)}
          />
        ))}
        <FieldRow field="customer_id" value={row.customer_id} highlighted={false} />
        <FieldRow field="external_po" value={row.external_po} highlighted={false} />
      </dl>
    </div>
  );
}

function FieldRow({
  field,
  value,
  highlighted,
}: {
  field: string;
  value: string;
  highlighted: boolean;
}): JSX.Element {
  return (
    <div className={`field-row ${highlighted ? 'conflict' : ''}`}>
      <dt>{field}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function computeConflictMap(a: SourceOrderRow, b: SourceOrderRow): Set<ConflictField> {
  const out = new Set<ConflictField>();
  for (const f of CONFLICT_FIELDS) {
    if (String(a[f]) !== String(b[f])) out.add(f);
  }
  return out;
}
