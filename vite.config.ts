import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import type {IncomingMessage, ServerResponse} from 'http';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

interface ApiHandlerResult {
  statusCode?: number;
  headers?: Record<string, string | number | boolean | undefined>;
  body?: string;
  isBase64Encoded?: boolean;
}

function readRawBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export default defineConfig(({mode}) => {
  // Populate server-side process.env from .env files without exposing keys to client bundles.
  const loaded = loadEnv(mode, process.cwd(), '');
  for (const key of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'SESSION_SECRET']) {
    if (!process.env[key] && loaded[key]) {
      process.env[key] = loaded[key];
    }
  }

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Handles /api/* directly during standalone Vite dev/preview using the same Netlify handler.
      // When served through server.ts, Express handles /api/* before reaching Vite middlewares.
      {
        name: 'api-proxy-middleware',
        apply: 'serve',
        configureServer(server) {
          server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
            const rawUrl = req.url || '/';
            if (!rawUrl.startsWith('/api/')) {
              next();
              return;
            }
            void (async () => {
              try {
                const mod = (await import('./netlify/functions/api.js')) as {
                  handler: (event: Record<string, unknown>) => Promise<ApiHandlerResult>;
                };
                const parsedUrl = new URL(rawUrl, 'http://localhost');
                const queryStringParameters: Record<string, string> = {};
                parsedUrl.searchParams.forEach((value, key) => {
                  queryStringParameters[key] = value;
                });

                const headers: Record<string, string> = {};
                for (const [key, val] of Object.entries(req.headers)) {
                  if (typeof val === 'string') headers[key] = val;
                  else if (Array.isArray(val)) headers[key] = val.join(', ');
                }

                const method = (req.method || 'GET').toUpperCase();
                const body =
                  method === 'GET' || method === 'HEAD' || method === 'OPTIONS'
                    ? undefined
                    : await readRawBody(req);

                const result = await mod.handler({
                  httpMethod: method,
                  path: parsedUrl.pathname,
                  headers,
                  queryStringParameters,
                  body,
                  isBase64Encoded: false,
                });

                res.statusCode = result.statusCode || 200;
                if (result.headers) {
                  for (const [key, val] of Object.entries(result.headers)) {
                    if (val !== undefined) {
                      res.setHeader(key, String(val));
                    }
                  }
                }
                if (result.isBase64Encoded && result.body) {
                  res.end(Buffer.from(result.body, 'base64'));
                } else {
                  res.end(result.body ?? '');
                }
              } catch (err) {
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(
                  JSON.stringify({
                    error: err instanceof Error ? err.message : 'Internal API proxy error.',
                  })
                );
              }
            })();
          });
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    // Pre-bundle pre-installed React hook libraries at boot so lazy discovery
    // with HMR disabled cannot split React across mismatched .vite/deps hashes.
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
