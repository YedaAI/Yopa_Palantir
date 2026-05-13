// Object type definitions in the shape that `@osdk/cli generate` would
// emit for our ontology when pointed at a real Foundry tenant. The fixture
// client (`client.ts`) consumes these the same way the real `@osdk/client`
// consumes the generated package, so a swap to a tenant-generated OSDK
// changes the import path and (almost) nothing else.
//
// Why hand-rolled instead of pulling `@osdk/api`:
// - `@osdk/api` is a real npm package whose runtime expects a tenant URL,
//   ontology RID, and OAuth credentials. We can't satisfy that locally
//   without a tenant.
// - The shape of `ObjectTypeDefinition` from `@osdk/api` is what we mimic
//   below; the field names are stable across OSDK versions because they
//   come from the Foundry data model itself.
// - Keeping the type surface hand-rolled means the public OSS repo has zero
//   tenant-coupled deps. Swap path docs live in `./README.md`.

import type {
  ApprovalTask,
  Customer,
  OrderException,
  RecommendedResolution,
  SourceOrderRow,
  UnifiedOrder,
} from './types';

// Phantom-typed object definition. The `__model` field never appears at
// runtime; it's a TypeScript carrier that lets `client(Def)` infer the right
// model interface from the argument. `primaryKeyApiName` is intentionally
// typed as `string` (not `keyof TModel & string`) so the generic stays
// covariant — that lets the YopaClient signature use two fresh type params
// (TApiName, TModel) without running into the optional-property invariance
// edge case TypeScript's strictFunctionTypes triggers.
export interface ObjectDef<TApiName extends string, TModel> {
  readonly type: 'object';
  readonly apiName: TApiName;
  readonly primaryKeyApiName: string;
  readonly __model?: TModel;
}

function defineObject<TApiName extends string, TModel>(
  apiName: TApiName,
  primaryKeyApiName: keyof TModel & string,
): ObjectDef<TApiName, TModel> {
  return { type: 'object', apiName, primaryKeyApiName };
}

export const CustomerDef = defineObject<'Customer', Customer>('Customer', 'id');
export const UnifiedOrderDef = defineObject<'UnifiedOrder', UnifiedOrder>('UnifiedOrder', 'id');
export const SourceOrderRowDef = defineObject<'SourceOrderRow', SourceOrderRow>(
  'SourceOrderRow',
  'order_id',
);
export const OrderExceptionDef = defineObject<'OrderException', OrderException>(
  'OrderException',
  'id',
);
export const RecommendedResolutionDef = defineObject<
  'RecommendedResolution',
  RecommendedResolution
>('RecommendedResolution', 'id');
export const ApprovalTaskDef = defineObject<'ApprovalTask', ApprovalTask>('ApprovalTask', 'id');

// Action definitions mirror what `@osdk/cli generate` emits for ontology
// actions. v0.1 wires only `AssignOwner` end-to-end; the other four are
// stubbed at the writeback wrapper layer in `@yopa/functions` and would
// land here in v0.2 as full ActionDef entries.
export interface ActionDef<TApiName extends string, TInput> {
  readonly type: 'action';
  readonly apiName: TApiName;
  readonly __input?: TInput;
}

export type AssignOwnerInput = {
  unifiedOrderId: string;
  newOwner: string;
  approvalTaskId: string;
};

export const AssignOwnerAction: ActionDef<'AssignOwner', AssignOwnerInput> = {
  type: 'action',
  apiName: 'AssignOwner',
};
