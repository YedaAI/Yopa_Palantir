// OSDK-shape fixture client.
//
// This module is what gets *swapped* when you point the app at a real
// Foundry tenant — see `./README.md` for the literal diff. The shape below
// mirrors `@osdk/client`'s public surface:
//
//   const result = await client(OrderExceptionDef)
//     .where({ state: { $eq: 'open' } })
//     .fetchPage();
//   //   ↑ result.data is OrderException[]
//
//   const one = await client(OrderExceptionDef).fetchOne('EX-00001');
//
//   const event = await client.applyAction(AssignOwnerAction, {
//     unifiedOrderId, newOwner, approvalTaskId,
//   });
//
// Backed by the in-memory `fixture.gen.ts` plus a small mutable layer so
// approvals during a session show up on subsequent reads.

import { assignOwner, type AuditEvent } from '@yopa/functions';

import {
  type ActionDef,
  AssignOwnerAction,
  ApprovalTaskDef,
  CustomerDef,
  type ObjectDef,
  OrderExceptionDef,
  RecommendedResolutionDef,
  SourceOrderRowDef,
  UnifiedOrderDef,
} from './object-defs';
import { fixture } from './fixture.gen';
import type {
  ApprovalTask,
  Decision,
  OrderException,
  RecommendedResolution,
  Severity,
  UnifiedOrder,
} from './types';

// ---- Live mutable stores -------------------------------------------------

// In-memory mutations persist for the session and reset on page reload —
// matches the architecture's local-fixture deployment topology (§8.1).
const liveTasks: ApprovalTask[] = fixture.approvalTasks.map((task) => ({ ...task }));
const liveOrders: UnifiedOrder[] = fixture.unifiedOrders.map((u) => ({ ...u }));
const liveRecommendations: RecommendedResolution[] = fixture.recommendations.map((rec) => ({
  ...rec,
}));
const appliedEvents: AppliedActionEvent[] = [];

export type AppliedActionEvent = {
  approval_task_id: string;
  applied_at: string;
  event: unknown;
};

// ---- Filter primitives ---------------------------------------------------

// A narrow subset of `@osdk/client`'s `where` clause grammar. Enough to
// drive every read this app does without forcing consumers to invent helper
// methods. New operators land here, not at the call site.
type Comparable = string | number | boolean;
export type FieldFilter<V> =
  | V
  | { $eq: V }
  | { $ne: V }
  | { $in: readonly V[] };

export type WhereClause<T> = {
  [K in keyof T]?: T[K] extends Comparable ? FieldFilter<T[K]> : never;
};

function matchesField<V extends Comparable | undefined>(value: V, filter: FieldFilter<V>): boolean {
  if (typeof filter === 'object' && filter !== null) {
    if ('$eq' in filter) return value === filter.$eq;
    if ('$ne' in filter) return value !== filter.$ne;
    if ('$in' in filter) return filter.$in.includes(value as never);
  }
  return value === filter;
}

function matchesWhere<T>(row: T, where: WhereClause<T> | undefined): boolean {
  if (!where) return true;
  for (const key of Object.keys(where) as Array<keyof T>) {
    const filter = where[key];
    if (filter === undefined) continue;
    if (!matchesField(row[key] as Comparable, filter as FieldFilter<Comparable>)) {
      return false;
    }
  }
  return true;
}

// ---- ObjectSet ------------------------------------------------------------

export type FetchPageResult<T> = {
  data: T[];
  nextPageToken?: string;
};

export interface ObjectSet<T> {
  where(clause: WhereClause<T>): ObjectSet<T>;
  fetchPage(opts?: { pageSize?: number }): Promise<FetchPageResult<T>>;
  fetchOne(primaryKey: string): Promise<T>;
  fetchOneOrNull(primaryKey: string): Promise<T | null>;
}

// Every ObjectSet is backed by a `getAll` closure that resolves the full
// data slice for one ObjectDef. The closure resolves against the live
// stores so post-mutation reads see the latest values.
function makeObjectSet<TApi extends string, T>(
  def: ObjectDef<TApi, T>,
  getAll: () => ReadonlyArray<T>,
  appliedWheres: WhereClause<T>[] = [],
): ObjectSet<T> {
  const resolve = (): T[] =>
    getAll().filter((row) => appliedWheres.every((w) => matchesWhere<T>(row, w)));

  return {
    where(clause) {
      return makeObjectSet(def, getAll, [...appliedWheres, clause]);
    },
    async fetchPage(opts) {
      const all = resolve();
      const size = opts?.pageSize ?? Number.POSITIVE_INFINITY;
      return { data: all.slice(0, size) };
    },
    async fetchOne(primaryKey) {
      const all = resolve();
      const row = all.find(
        (r) => (r as Record<string, unknown>)[def.primaryKeyApiName] === primaryKey,
      );
      if (!row) {
        throw new Error(`${def.apiName} ${primaryKey} not found`);
      }
      return row;
    },
    async fetchOneOrNull(primaryKey) {
      const all = resolve();
      const row = all.find(
        (r) => (r as Record<string, unknown>)[def.primaryKeyApiName] === primaryKey,
      );
      return row ?? null;
    },
  };
}

// ---- Object source registry ----------------------------------------------

// Each ObjectDef maps to a getter that returns the live data. The real OSDK
// resolves these to network calls; the fixture client returns in-memory slices.
const objectSources = new Map<string, () => ReadonlyArray<unknown>>([
  [CustomerDef.apiName, () => fixture.customers],
  [UnifiedOrderDef.apiName, () => liveOrders],
  [SourceOrderRowDef.apiName, () => [...fixture.sourceA, ...fixture.sourceB]],
  [OrderExceptionDef.apiName, () => fixture.exceptions],
  [RecommendedResolutionDef.apiName, () => liveRecommendations],
  [ApprovalTaskDef.apiName, () => liveTasks],
]);

// ---- Client --------------------------------------------------------------

export interface ApprovalTaskInput {
  resolution_id: string;
  reviewer: string;
  decision: Decision;
  comment?: string;
}

export interface YopaClient {
  <TApi extends string, TModel>(def: ObjectDef<TApi, TModel>): ObjectSet<TModel>;
  applyAction<TInput>(
    action: ActionDef<string, TInput>,
    input: TInput,
  ): Promise<AuditEvent<string, unknown> | null>;
  // The OSDK's mutation API is `client(MyAction).applyAction(input)`; for
  // domain operations that aren't yet wrapped as ontology Actions (e.g.,
  // writing an ApprovalTask) we expose a typed helper. These collapse once
  // the action is provisioned in Ontology Manager.
  createApprovalTask(input: ApprovalTaskInput): Promise<ApprovalTask>;
  recentAppliedEvents(): AppliedActionEvent[];
  // Recommendation mutation is a UI-side concern (replace the displayed
  // cards after a model regenerate). The real OSDK would express this as a
  // re-query against the tenant; here it's an in-memory swap.
  replaceRecommendationsForException(
    exceptionId: string,
    replacements: RecommendedResolution[],
  ): Promise<void>;
}

function buildClient(): YopaClient {
  const fn = (<TApi extends string, T>(def: ObjectDef<TApi, T>): ObjectSet<T> => {
    const source = objectSources.get(def.apiName);
    if (!source) {
      throw new Error(`No object source registered for ${def.apiName}`);
    }
    return makeObjectSet(def, source as () => ReadonlyArray<T>);
  }) as YopaClient;

  fn.applyAction = async (action, input) => {
    if (action.apiName !== AssignOwnerAction.apiName) {
      // v0.1: only AssignOwner is wired through the typed wrapper. Other
      // actions land in v0.2 — the architecture's "writeback only via typed
      // wrappers" invariant (architecture §4.2) is held the same way.
      return null;
    }
    const payload = input as { unifiedOrderId: string; newOwner: string; approvalTaskId: string };
    const order = liveOrders.find((u) => u.id === payload.unifiedOrderId);
    const task = liveTasks.find((t) => t.id === payload.approvalTaskId);
    if (!order || !task || task.decision !== 'approved' || task.applied_action_id) return null;
    const prior_owner = order.owner;
    const event = assignOwner({
      approval_task_id: task.id,
      requested_by: task.reviewer,
      applied_at: task.decided_at,
      unified_order_id: payload.unifiedOrderId,
      new_owner: payload.newOwner,
      prior_owner,
    });
    order.owner = payload.newOwner;
    task.applied_action_id = `ACT-${String(appliedEvents.length + 1).padStart(5, '0')}`;
    appliedEvents.push({
      approval_task_id: task.id,
      applied_at: task.decided_at,
      event,
    });
    return event;
  };

  fn.createApprovalTask = async (input) => {
    const id = `AT-${String(liveTasks.length + 1).padStart(5, '0')}`;
    const task: ApprovalTask = {
      id,
      resolution_id: input.resolution_id,
      reviewer: input.reviewer,
      decision: input.decision,
      decided_at: new Date().toISOString(),
      ...(input.comment !== undefined ? { comment: input.comment } : {}),
    };
    liveTasks.push(task);
    return task;
  };

  fn.recentAppliedEvents = () =>
    [...appliedEvents].sort((x, y) => y.applied_at.localeCompare(x.applied_at));

  fn.replaceRecommendationsForException = async (exceptionId, replacements) => {
    for (let i = liveRecommendations.length - 1; i >= 0; i--) {
      const rec = liveRecommendations[i];
      if (rec && rec.exception_id === exceptionId) {
        liveRecommendations.splice(i, 1);
      }
    }
    liveRecommendations.push(...replacements);
  };

  return fn;
}

export const client: YopaClient = buildClient();

// ---- Sorted-view helpers --------------------------------------------------
// The where-grammar above doesn't yet support ORDER BY. These narrow helpers
// keep the UI screens free of sort logic and reflect the same ordering the
// real OSDK would express with `.orderBy()`. Each one returns a Promise so
// the call-site shape matches the rest of the client.

export const sorted = {
  async openExceptionsBySeverity(): Promise<OrderException[]> {
    const order: Record<Severity, number> = { high: 0, medium: 1, low: 2 };
    const { data } = await client(OrderExceptionDef)
      .where({ state: { $eq: 'open' } })
      .fetchPage();
    return [...data].sort((x, y) => {
      const s = order[x.severity] - order[y.severity];
      if (s !== 0) return s;
      return y.opened_at.localeCompare(x.opened_at);
    });
  },
  async recommendationsByScore(exceptionId: string): Promise<RecommendedResolution[]> {
    const { data } = await client(RecommendedResolutionDef)
      .where({ exception_id: { $eq: exceptionId } })
      .fetchPage();
    return [...data].sort((x, y) => y.score - x.score);
  },
  async approvalTasksByDecidedAt(): Promise<ApprovalTask[]> {
    const { data } = await client(ApprovalTaskDef).fetchPage();
    return [...data].sort((x, y) => y.decided_at.localeCompare(x.decided_at));
  },
};
