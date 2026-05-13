// Unit tests for the deterministic helpers in run-flow.ts. The model-calling
// path is not tested here — it requires a live ANTHROPIC_API_KEY.

import { describe, it, expect } from 'vitest';

import { PromptParseError, parsePrompt, safeExtractJson, substituteSlots } from './run-flow';

describe('parsePrompt', () => {
  it('extracts the system and user sections from a well-formed prompt.md', () => {
    const text = [
      '# Some title',
      '',
      '## System',
      'You are Yopa.',
      'Be helpful.',
      '',
      '## User',
      'Process: {{exception}}',
      '',
    ].join('\n');
    const result = parsePrompt(text);
    expect(result.system).toBe('You are Yopa.\nBe helpful.');
    expect(result.user).toBe('Process: {{exception}}');
  });

  it('throws PromptParseError when the System section is missing', () => {
    const text = '## User\nHello.';
    expect(() => parsePrompt(text)).toThrow(PromptParseError);
  });

  it('throws PromptParseError when the User section is missing', () => {
    const text = '## System\nYou are Yopa.';
    expect(() => parsePrompt(text)).toThrow(PromptParseError);
  });
});

describe('substituteSlots', () => {
  it('replaces named slots with string values verbatim', () => {
    expect(substituteSlots('hello {{name}}', { name: 'world' })).toBe('hello world');
  });

  it('JSON-stringifies non-string slot values', () => {
    const out = substituteSlots('payload: {{thing}}', { thing: { a: 1, b: [2, 3] } });
    expect(out).toContain('"a": 1');
    expect(out).toContain('"b": [');
  });

  it('leaves unknown slots as the literal {{slot}} so missing wiring is visible', () => {
    expect(substituteSlots('hello {{missing}}', { other: 'x' })).toBe('hello {{missing}}');
  });
});

describe('safeExtractJson', () => {
  it('parses bare JSON output', () => {
    expect(safeExtractJson('{"a": 1}')).toEqual({ a: 1 });
  });

  it('strips markdown fences before parsing', () => {
    const text = '```json\n{ "x": "y" }\n```';
    expect(safeExtractJson(text)).toEqual({ x: 'y' });
  });

  it('returns undefined on unparseable text', () => {
    expect(safeExtractJson('not json at all')).toBeUndefined();
  });

  it('returns undefined when a code fence wraps invalid JSON', () => {
    expect(safeExtractJson('```json\nnot { valid\n```')).toBeUndefined();
  });
});
