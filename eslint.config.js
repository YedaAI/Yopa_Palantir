// Flat ESLint config (ESLint 9 default).
//
// Rules in this file enforce three project-wide bans:
//   1. `any` is forbidden everywhere (TypeScript carries the design intent;
//      escaping it via `any` makes the strict-mode tsconfig pointless).
//   2. Exported boundary functions inside `functions/` must declare return
//      types — that workspace is the deterministic typed surface that the
//      ontology layer leans on (CLAUDE.md §Architecture).
//   3. `console.log` is forbidden everywhere except `evals/runner.ts`, where
//      printing pass/fail to stdout *is* the deliverable (status.md 6.3).
import tsParser from '@typescript-eslint/parser';
import tsPlugin from '@typescript-eslint/eslint-plugin';

export default [
  {
    // Repo-wide ignores. node_modules / dist / lockfiles never get linted.
    // ontology/, automations/, logic/ are markdown-only surfaces (per
    // CLAUDE.md §Architecture). sample-data/*.csv is generated output — the
    // generator TS inside that folder *does* get linted.
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/build/**',
      '**/.git/**',
      'pnpm-lock.yaml',
      'sample-data/*.csv',
      'ontology/**',
      'doc/**',
      'docs/**',
      'memory/**',
      '.claude/**',
      'automations/**',
      'logic/**/*.md',
    ],
  },
  {
    files: ['**/*.ts', '**/*.tsx'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 2022,
        sourceType: 'module',
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-console': 'error',
      eqeqeq: ['error', 'always'],
    },
  },
  {
    // Functions workspace: explicit return types on the exported boundary.
    // Rationale in the header comment above (point 2).
    files: ['functions/**/*.ts'],
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'error',
    },
  },
  {
    // Console.log carve-outs: the eval runner prints pass/fail to stdout by
    // design (status.md 6.3), the data generator and case generator print a
    // one-line summary of what they wrote (status.md 1.1 + 6.1), and the
    // app fixture builder reports row counts after writing the gen file
    // (status.md 4.1).
    files: [
      'evals/runner.ts',
      'evals/cases/generate-cases.ts',
      'sample-data/generate.ts',
      'app/scripts/build-fixture.ts',
      'examples/**/*.ts',
    ],
    rules: {
      'no-console': 'off',
    },
  },
];
