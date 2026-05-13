// Vite config.
//
// The custom `yopa-regenerate-api` plugin exposes a single dev-server
// endpoint (`POST /api/regenerate-recommendation`) that spawns
// `scripts/regenerate-recommendation.ts` and streams its stdout back to the
// browser. Spawning a CLI rather than inlining the logic keeps the
// model-calling code reachable directly from a terminal too, which is the
// workflow for debugging a model regression without the app running.

import { spawn } from 'node:child_process';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';

import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const __dirname = dirname(fileURLToPath(import.meta.url));

const regenerateApiPlugin: Plugin = {
  name: 'yopa-regenerate-api',
  configureServer(server) {
    server.middlewares.use(
      '/api/regenerate-recommendation',
      (req: IncomingMessage, res: ServerResponse) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          let exceptionId: string | undefined;
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString()) as { exceptionId?: string };
            exceptionId = body.exceptionId;
          } catch {
            replyJson(res, 400, { error: 'invalid JSON body' });
            return;
          }
          if (!exceptionId || typeof exceptionId !== 'string') {
            replyJson(res, 400, { error: 'missing exceptionId' });
            return;
          }
          const child = spawn('pnpm', ['exec', 'tsx', 'scripts/regenerate-recommendation.ts', exceptionId], {
            cwd: __dirname,
            env: process.env,
          });
          let stdout = '';
          let stderr = '';
          child.stdout.on('data', (d: Buffer) => {
            stdout += d.toString();
          });
          child.stderr.on('data', (d: Buffer) => {
            stderr += d.toString();
          });
          child.on('close', (code: number | null) => {
            if (code !== 0) {
              replyJson(res, 500, {
                error: stderr.trim() || `regenerate-recommendation exited with code ${code}`,
              });
              return;
            }
            res.setHeader('Content-Type', 'application/json');
            res.statusCode = 200;
            res.end(stdout);
          });
        });
      },
    );
  },
};

function replyJson(res: ServerResponse, status: number, body: unknown): void {
  res.setHeader('Content-Type', 'application/json');
  res.statusCode = status;
  res.end(JSON.stringify(body));
}

export default defineConfig({
  plugins: [react(), regenerateApiPlugin],
  server: {
    port: 5173,
    strictPort: true,
  },
});
