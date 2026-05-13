// Barrel for cross-workspace consumers. The Vite-bundled app and the eval
// runner import `@yopa/functions` rather than reaching into the subfolders,
// so the internal layout can shift without breaking callers. Subpath imports
// (`@yopa/functions/writeback`, `/reconciliation`, etc.) are also declared in
// package.json `exports` for callers that prefer them.

export * from './types';
export * from './reconciliation/match';
export * from './reconciliation/classify';
export * from './policy_checks/allow';
export * from './writeback/typed-actions';
