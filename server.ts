import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handler as netlifyApiHandler } from './netlify/functions/api.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Preserve raw JSON body up to 15 MB so base64 file uploads (10 MB max decoded) pass cleanly
  app.use('/api', express.text({ type: 'application/json', limit: '15mb' }));

  app.all('/api/*', async (req: Request, res: Response) => {
    try {
      const headers: Record<string, string> = {};
      for (const [key, val] of Object.entries(req.headers)) {
        if (typeof val === 'string') headers[key] = val;
        else if (Array.isArray(val)) headers[key] = val.join(', ');
      }

      const queryStringParameters: Record<string, string> = {};
      for (const [key, val] of Object.entries(req.query)) {
        if (typeof val === 'string') queryStringParameters[key] = val;
      }

      const result = (await netlifyApiHandler({
        httpMethod: req.method,
        path: req.originalUrl.split('?')[0],
        headers,
        queryStringParameters,
        body: typeof req.body === 'string' ? req.body : undefined,
        isBase64Encoded: false,
      })) as {
        statusCode?: number;
        headers?: Record<string, string | number | boolean | undefined>;
        body?: string;
        isBase64Encoded?: boolean;
      };

      res.status(result.statusCode || 200);
      if (result.headers) {
        for (const [key, val] of Object.entries(result.headers)) {
          if (val !== undefined) {
            res.setHeader(key, String(val));
          }
        }
      }

      if (result.isBase64Encoded && result.body) {
        res.send(Buffer.from(result.body, 'base64'));
      } else {
        res.send(result.body ?? '');
      }
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Internal server error.',
      });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
