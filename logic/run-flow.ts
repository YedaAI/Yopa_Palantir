// The local runtime shim for `logic/<flow>`.
//
// Replaces the "model integration deferred" stub in evals/runner.ts with a
// real Anthropic Messages call. Implements three architectural invariants
// from `docs/architecture.md` §6.2:
//
//   1. Every model output is parsed and validated against the flow's zod
//      schema. Invalid output is rejected, never coerced.
//   2. On the first schema-validation failure, the prompt is retried *once*
//      with the validation error appended. The second failure surfaces as
//      a typed `SchemaValidationError`; callers decide how to render it
//      (the eval runner counts it as a `fail`, the app shows "no
//      recommendation available").
//   3. The shim is stateless. Inputs in, validated output out — no hidden
//      caching, no implicit retry beyond the single schema-retry.
//
// What this is *not*: it is not a production AIP Logic runtime. AIP Logic
// runs the same prompts inside a Foundry tenant with the tenant's own
// observability, throttling, and credential management. The shim exists so
// the public repo's eval harness and operator app can exercise the same
// prompts locally without provisioning a tenant.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';

const __dirname = dirname(fileURLToPath(import.meta.url));

export type FlowName = 'summarize_exception' | 'recommend_action' | 'escalate_or_approve';

// Default model for v0.1. Sonnet 4.6 is the cost/capability sweet spot for the
// orchestrator + worker outputs this repo exercises; override via `model` for
// experiments. Architecture §11 tracks this as an open decision.
export const DEFAULT_MODEL = 'claude-sonnet-4-6';
const DEFAULT_MAX_TOKENS = 4096;

export type RunFlowOpts<T extends z.ZodTypeAny> = {
  flow: FlowName;
  schema: T;
  slots: Record<string, unknown>;
  apiKey: string;
  model?: string;
  maxTokens?: number;
};

export class SchemaValidationError extends Error {
  public readonly details: z.ZodError;
  public readonly rawOutput: string;
  constructor(details: z.ZodError, rawOutput: string) {
    super(`Model output failed schema validation after retry: ${details.message}`);
    this.name = 'SchemaValidationError';
    this.details = details;
    this.rawOutput = rawOutput;
  }
}

export class PromptParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PromptParseError';
  }
}

export async function runFlow<T extends z.ZodTypeAny>(
  opts: RunFlowOpts<T>,
): Promise<z.infer<T>> {
  const { flow, schema, slots, apiKey, model = DEFAULT_MODEL, maxTokens = DEFAULT_MAX_TOKENS } = opts;

  const promptText = readFileSync(join(__dirname, flow, 'prompt.md'), 'utf8');
  const parsed = parsePrompt(promptText);
  const systemPrompt = substituteSlots(parsed.system, slots);
  let userPrompt = substituteSlots(parsed.user, slots);

  const client = new Anthropic({ apiKey });

  let lastError: z.ZodError | null = null;
  let lastRaw = '';

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.messages.create({
      model,
      max_tokens: maxTokens,
      system: systemPrompt,
      messages: [{ role: 'user', content: userPrompt }],
    });

    const text = firstTextBlock(response);
    lastRaw = text;
    const candidate = safeExtractJson(text);
    if (candidate === undefined) {
      // The model returned text but it wasn't parseable JSON. Treat the same
      // way as a schema failure — feed the parse problem back and retry once.
      if (attempt === 0) {
        userPrompt = appendRetryHint(
          userPrompt,
          'Your previous reply was not parseable as JSON. Return a single JSON object only — no prose, no markdown fences.',
        );
        continue;
      }
      throw new Error(`Model output was not parseable JSON after retry. Raw output: ${text.slice(0, 400)}…`);
    }

    const result = schema.safeParse(candidate);
    if (result.success) {
      return result.data;
    }

    lastError = result.error;
    if (attempt === 0) {
      userPrompt = appendRetryHint(
        userPrompt,
        `Your previous output failed schema validation:\n${JSON.stringify(result.error.format(), null, 2)}\nReturn a corrected JSON object that matches the schema.`,
      );
    }
  }

  if (!lastError) {
    // Defensive — the loop guarantees lastError is set by the second iteration
    // on the schema-fail path. This branch is unreachable in practice.
    throw new Error('runFlow exhausted retries with no recorded validation error.');
  }
  throw new SchemaValidationError(lastError, lastRaw);
}

// ---- Pure helpers (exported for unit tests) -------------------------------

export function parsePrompt(text: string): { system: string; user: string } {
  // Prompts in logic/<flow>/prompt.md are markdown with `## System` and
  // `## User` H2 sections. The headers are matched against the start of a
  // line so a `## System` mentioned in prose doesn't get picked up.
  const sysMatch = text.match(/(?:^|\n)## System\s*\n([\s\S]*?)(?=\n## (?:User|System)\b|$)/);
  const userMatch = text.match(/(?:^|\n)## User\s*\n([\s\S]*?)(?=\n## (?:User|System)\b|$)/);
  const system = sysMatch?.[1];
  const user = userMatch?.[1];
  if (system === undefined) {
    throw new PromptParseError('prompt.md is missing a `## System` section');
  }
  if (user === undefined) {
    throw new PromptParseError('prompt.md is missing a `## User` section');
  }
  return { system: system.trim(), user: user.trim() };
}

export function substituteSlots(template: string, slots: Record<string, unknown>): string {
  // Replaces `{{name}}` with the slot value. Strings pass through; everything
  // else is JSON.stringify'd two-space-indented so the model sees structured
  // shapes rather than `[object Object]`. Unknown slots are left as the literal
  // `{{name}}` so missing wiring is visible in the prompt the model sees.
  return template.replace(/\{\{(\w+)\}\}/g, (match, key: string) => {
    const value = slots[key];
    if (value === undefined) return match;
    if (typeof value === 'string') return value;
    return JSON.stringify(value, null, 2);
  });
}

export function safeExtractJson(text: string): unknown | undefined {
  // Tries the response verbatim first, then falls back to extracting the
  // contents of a ```json ... ``` fenced block. Anything else is undefined.
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    /* fall through */
  }
  const fenceMatch = trimmed.match(/```(?:json)?\s*\n([\s\S]*?)\n```/);
  const inner = fenceMatch?.[1];
  if (inner !== undefined) {
    try {
      return JSON.parse(inner);
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function appendRetryHint(prompt: string, hint: string): string {
  return `${prompt}\n\n---\n${hint}`;
}

function firstTextBlock(response: Anthropic.Messages.Message): string {
  for (const block of response.content) {
    if (block.type === 'text') return block.text;
  }
  throw new Error('Model response contained no text block.');
}
