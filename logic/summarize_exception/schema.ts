// Output schema for logic/summarize_exception. The shim validates the model
// response against this schema; on failure AIP Logic retries once with the
// validation error appended (architecture §6.2). The flow itself is described
// in `spec.md` alongside this file.

import { z } from 'zod';

export const citedField = z.enum(['status', 'due_date', 'owner', 'quantity', 'unit_price']);

export const summarizeExceptionOutput = z.object({
  exception_id: z.string().min(1),
  summary: z.string().min(1).max(500),
  one_line: z.string().min(1).max(140),
  bullets: z.array(z.string().max(140)).min(2).max(5),
  cited_fields: z.array(citedField).min(1),
});

export type SummarizeExceptionOutput = z.infer<typeof summarizeExceptionOutput>;
