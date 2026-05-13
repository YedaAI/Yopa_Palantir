// Small React hook for the Promise-based OSDK-shape client. The real
// Foundry OSDK's queries are network calls so
// every read is async; this hook holds the loading/data/error state so each
// screen doesn't reinvent the pattern. Fixture reads resolve synchronously
// on a microtask tick which means the loading flicker is invisible in
// practice — same code works against a real tenant where it actually waits.

import { useEffect, useState } from 'react';

export type QueryResult<T> =
  | { status: 'loading'; data: undefined; error: undefined }
  | { status: 'ready'; data: T; error: undefined }
  | { status: 'error'; data: undefined; error: Error };

export function useOsdkQuery<T>(
  query: () => Promise<T>,
  // `deps` shape mirrors useEffect/useMemo — pass the values the query
  // closes over so a refresh re-runs when they change.
  deps: ReadonlyArray<unknown>,
): QueryResult<T> {
  const [result, setResult] = useState<QueryResult<T>>({
    status: 'loading',
    data: undefined,
    error: undefined,
  });

  useEffect(() => {
    let cancelled = false;
    setResult({ status: 'loading', data: undefined, error: undefined });
    query().then(
      (data) => {
        if (cancelled) return;
        setResult({ status: 'ready', data, error: undefined });
      },
      (err: unknown) => {
        if (cancelled) return;
        setResult({
          status: 'error',
          data: undefined,
          error: err instanceof Error ? err : new Error(String(err)),
        });
      },
    );
    return () => {
      cancelled = true;
    };
    // `deps` is passed through verbatim — callers control re-fetch by what
    // they include in the array. `eslint-plugin-react-hooks` would normally
    // flag this dynamic dep array; we don't have that plugin enabled, but
    // the contract is the same as useEffect/useMemo's deps.
  }, deps);

  return result;
}
