// OSDK fixture types. Mirror ontology/objects.md exactly so that when the
// Foundry-generated OSDK lands these can be replaced with imports from the
// generated SDK without touching the screens.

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

export type Severity = 'low' | 'medium' | 'high';

export type ExceptionState = 'open' | 'in_review' | 'resolved' | 'closed_no_action';

export type ActionType =
  | 'AssignOwner'
  | 'UpdateDueDate'
  | 'SplitOrder'
  | 'EscalateToManager'
  | 'NotifyCustomer';

export type Decision = 'approved' | 'rejected';

export type CitationSource = 'a' | 'b' | 'customer' | 'policy';

export type Customer = {
  id: string;
  name: string;
  tier: Tier;
  region: Region;
  primary_owner: string;
  source_a_customer_id: string;
  source_b_customer_id: string;
};

export type SourceOrderRow = {
  order_id: string;
  customer_id: string;
  external_po: string;
  status: OrderStatus;
  due_date: string;
  owner: string;
  quantity: number;
  unit_price: number;
};

export type UnifiedOrder = {
  id: string;
  customer_id: string;
  external_po: string;
  status: OrderStatus;
  due_date: string;
  owner: string;
  quantity: number;
  unit_price: number;
  source_a_ref: string;
  source_b_ref: string;
};

export type OrderException = {
  id: string;
  unified_order_id: string;
  exception_type: ExceptionType;
  severity: Severity;
  opened_at: string;
  state: ExceptionState;
  notes?: string;
};

export type Citation = {
  source: CitationSource;
  ref: string;
  field: string;
};

export type RecommendedResolution = {
  id: string;
  exception_id: string;
  action_type: ActionType;
  // Loosely-typed payload at the UI boundary; the typed-action wrappers in
  // functions/writeback narrow it per action_type when the operator approves.
  payload: Record<string, unknown>;
  rationale: string;
  citations: Citation[];
  risk_notes: string;
  score: number;
  policy_blocked: boolean;
  missing_evidence: boolean;
};

export type ApprovalTask = {
  id: string;
  resolution_id: string;
  reviewer: string;
  decision: Decision;
  decided_at: string;
  comment?: string;
  applied_action_id?: string;
};

export type FixtureBundle = {
  customers: Customer[];
  unifiedOrders: UnifiedOrder[];
  sourceA: SourceOrderRow[];
  sourceB: SourceOrderRow[];
  exceptions: OrderException[];
  recommendations: RecommendedResolution[];
  approvalTasks: ApprovalTask[];
};
