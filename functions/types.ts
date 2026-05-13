// Shared types for the deterministic Functions surface. The Foundry tenant
// will generate equivalent OSDK types from the Ontology Manager configuration;
// these stand in until then so the unit-tested functions have something to
// compile against. Field names mirror ontology/objects.md exactly.

export type Tier = 'standard' | 'gold' | 'platinum';

export type Region = 'NA-East' | 'NA-West' | 'EU-DACH' | 'EU-Nordics' | 'APAC-JP';

export type OrderStatus =
  | 'open'
  | 'in_fulfillment'
  | 'shipped'
  | 'delivered'
  | 'on_hold'
  | 'cancelled';

export type ExceptionType =
  | 'status_conflict'
  | 'due_date_risk'
  | 'owner_mismatch'
  | 'quantity_drift';

export type Customer = {
  id: string;
  name: string;
  tier: Tier;
  region: Region;
  primary_owner: string;
  source_a_customer_id: string;
  source_b_customer_id: string;
};

// Both source systems have the same shape in v0.1 — the difference is only
// which customer_id namespace they use.
export type SourceOrderRow = {
  order_id: string;
  customer_id: string;
  external_po: string;
  status: OrderStatus;
  due_date: string; // YYYY-MM-DD
  owner: string;
  quantity: number;
  unit_price: number;
};

// One reconciled candidate where source A and source B agree on the join key
// (unified customer id + external_po). Field-level disagreements between
// `a` and `b` are surfaced as OrderException rows by classify.ts.
export type UnifiedOrderCandidate = {
  unified_id: string;
  customer_id: string;
  external_po: string;
  source_a_ref: string;
  source_b_ref: string;
  a: SourceOrderRow;
  b: SourceOrderRow;
};

export type UnmatchedReason =
  | 'no_counterpart'
  | 'ambiguous_multiple_a'
  | 'ambiguous_multiple_b'
  | 'unknown_customer';

export type UnmatchedRow = {
  side: 'a' | 'b';
  row: SourceOrderRow;
  reason: UnmatchedReason;
};
