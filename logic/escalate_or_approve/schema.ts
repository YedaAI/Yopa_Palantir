// Output schema for logic/escalate_or_approve. Routing decision returned to
// the operator app. `decision = block` is intentionally a terminal state —
// the approval drawer never opens, and the exception waits for new
// recommendations or a manager override.

import { z } from 'zod';

export const escalateOrApproveOutput = z.object({
  exception_id: z.string().min(1),
  decision: z.enum(['escalate', 'auto_present', 'block']),
  rationale: z.string().min(1),
  manager_role_required: z.boolean(),
});

export type EscalateOrApproveOutput = z.infer<typeof escalateOrApproveOutput>;
