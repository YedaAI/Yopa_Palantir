# OSDK client — shape, swap, and the line we hold

This folder is the data layer the React app talks to. It is intentionally **shaped like the Foundry OSDK** so swapping the local fixture for a real tenant's generated SDK is an import change, not a rewrite.

```
app/src/osdk/
├── types.ts            ← TypeScript model types (mirror ontology/objects.md)
├── object-defs.ts      ← OSDK-style ObjectDef + ActionDef declarations
├── client.ts           ← The Promise-based, fluent client. Swap target.
├── useOsdkQuery.ts     ← React hook for the async client
├── fixture.gen.ts      ← Auto-generated in-memory data (build-fixture.ts)
└── README.md           ← This file
```

## What the client looks like to consumers

```ts
import { client, sorted } from './osdk/client';
import { OrderExceptionDef } from './osdk/object-defs';

// Fluent query
const { data: open } = await client(OrderExceptionDef)
  .where({ state: { $eq: 'open' } })
  .fetchPage();

// By primary key
const one = await client(OrderExceptionDef).fetchOne('EX-00001');

// Typed action
import { AssignOwnerAction } from './osdk/object-defs';
const event = await client.applyAction(AssignOwnerAction, {
  unifiedOrderId: 'UO::CUST-0001::PO-XYZ',
  newOwner: 'priya.patel',
  approvalTaskId: 'AT-00007',
});
```

That call surface — `client(Def).where(filter).fetchPage()`, `fetchOne(id)`, `client.applyAction(ActionDef, input)` — is the same shape `@osdk/client` exposes against a real Foundry tenant. The differences below are limited to **where the data physically lives**.

## What we hand-rolled vs. what the real OSDK ships

| Concern | Today (fixture) | Real OSDK |
|---|---|---|
| Object definitions | `object-defs.ts` (hand-typed) | `@your-tenant/osdk` — auto-emitted by `npx @osdk/cli generate` |
| Client runtime | `client.ts` (in-memory, async-returning) | `@osdk/client` `createClient(tenantUrl, ontologyRid, auth)` |
| Auth | None (local fixture) | `@osdk/oauth` `createPublicOauthClient(...)` or developer token |
| Filter grammar | `{ $eq, $ne, $in }` (subset) | Full OSDK where-clause language |
| Pagination | `pageSize` only | Real `nextPageToken` over the network |
| Actions | `client.applyAction(AssignOwnerAction, ...)` typed wrapper | `client(MyAction).applyAction(...)` against the tenant |

The intent is: the *shape* matches, the *substrate* is what swaps.

## Swap path to a real Foundry tenant

When you provision the ontology in a Foundry tenant and generate the OSDK, three things change. Nothing else.

### 1. Add the generated OSDK + auth deps

```sh
pnpm --filter @yopa/app add @osdk/client @osdk/oauth
# plus the package the CLI emits, e.g.:
pnpm --filter @yopa/app add @your-tenant/osdk
```

### 2. Replace `app/src/osdk/client.ts` content with the real client

```ts
// app/src/osdk/client.ts (real-tenant version)
import { createClient } from '@osdk/client';
import { createPublicOauthClient } from '@osdk/oauth';

const FOUNDRY_URL = import.meta.env.VITE_FOUNDRY_URL;
const ONTOLOGY_RID = import.meta.env.VITE_FOUNDRY_ONTOLOGY_RID;
const CLIENT_ID = import.meta.env.VITE_FOUNDRY_OAUTH_CLIENT_ID;

const auth = createPublicOauthClient(CLIENT_ID, FOUNDRY_URL);
export const client = createClient(FOUNDRY_URL, ONTOLOGY_RID, auth);
```

### 3. Replace `app/src/osdk/object-defs.ts` with re-exports from the generated package

```ts
// app/src/osdk/object-defs.ts (real-tenant version)
export {
  Customer as CustomerDef,
  UnifiedOrder as UnifiedOrderDef,
  OrderException as OrderExceptionDef,
  RecommendedResolution as RecommendedResolutionDef,
  ApprovalTask as ApprovalTaskDef,
  SourceOrderRow as SourceOrderRowDef,
  AssignOwner as AssignOwnerAction,
} from '@your-tenant/osdk';
```

Add `.env.local` with `VITE_FOUNDRY_URL`, `VITE_FOUNDRY_ONTOLOGY_RID`, `VITE_FOUNDRY_OAUTH_CLIENT_ID`. Restart `pnpm dev`. Every screen now runs against the live tenant.

**No screen file changes.** The screens consume `client(...)` and `sorted.*` only.

## Why we didn't install `@osdk/client` here

The runtime expects a tenant URL, an ontology RID, and OAuth credentials at construction time. There's no "offline mode" in `@osdk/client` — it's a client for a real tenant.

Installing it without those would either:
- Force every Yopa OSS evaluator to provision a tenant before `pnpm dev` works, or
- Force us to wrap the real client in a mock that ignores its constructor and that's worse than the current hand-rolled shape.

So the line we hold for v0.1: same surface, no tenant-coupled deps. The README above is the literal recipe for crossing the line when you have a tenant.

## What stays the same across the swap

- The five ontology objects + five actions (`ontology/objects.md`, `ontology/actions.md`).
- The deterministic `functions/` workspace (matching, classification, policy checks, typed writeback).
- The model flows in `logic/` and the `logic/run-flow.ts` shim.
- Every React component under `app/src/components/` and `app/src/routes/`.
- The eval harness in `evals/`.

The architecture in `docs/architecture.md` §3 spells out the *layer split* this folder is the bottom of. That split is what makes the swap trivial.
