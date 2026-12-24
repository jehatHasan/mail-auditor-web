import express from 'express';
import type { Request, Response } from 'express';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DRIVE_FOLDER_NAME = 'بينات الموقع مدقق الرواجع';
const PORT = Number(process.env.PORT) || 3000;
const APPS_SCRIPT_PREFIX = 'https://script.google.com/macros/s/';

function getConfiguredAppsScriptUrl(): string | null {
  const raw = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  if (!raw || !raw.startsWith(APPS_SCRIPT_PREFIX)) {
    return null;
  }
  return raw;
}

function isValidPayloadObject(body: unknown): body is Record<string, unknown> {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  const obj = body as Record<string, unknown>;
  const requiredArrays = ['sessions', 'groups', 'items', 'scans', 'resentParcels'];
  return requiredArrays.every((key) => Array.isArray(obj[key]));
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/drive-sync/status', (_req: Request, res: Response) => {
    const url = getConfiguredAppsScriptUrl();
    res.json({
      configured: Boolean(url),
      folderName: DRIVE_FOLDER_NAME,
    });
  });

  app.get('/api/drive-sync', async (_req: Request, res: Response) => {
    const scriptUrl = getConfiguredAppsScriptUrl();
    if (!scriptUrl) {
      res.status(503).json({
        configured: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not configured yet.',
      });
      return;
    }

    try {
      const upstream = await fetch(scriptUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'application/json' },
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        res.status(502).json({
          error: `Google Drive bridge returned HTTP ${upstream.status}.`,
        });
        return;
      }

      const data = JSON.parse(text);
      res.json(data);
    } catch (err) {
      console.error('Drive sync GET failed:', err instanceof Error ? err.message : err);
      res.status(502).json({
        error: 'Failed to load data from Google Drive bridge.',
      });
    }
  });

  app.post('/api/drive-sync', async (req: Request, res: Response) => {
    const scriptUrl = getConfiguredAppsScriptUrl();
    if (!scriptUrl) {
      res.status(503).json({
        configured: false,
        error: 'GOOGLE_APPS_SCRIPT_URL is not configured yet.',
      });
      return;
    }

    if (!isValidPayloadObject(req.body)) {
      res.status(400).json({ error: 'Invalid parcel payload format.' });
      return;
    }

    try {
      const upstream = await fetch(scriptUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(req.body),
      });

      const text = await upstream.text();
      if (!upstream.ok) {
        res.status(502).json({
          error: `Google Drive bridge returned HTTP ${upstream.status}.`,
        });
        return;
      }

      let parsed: unknown = { ok: true };
      try {
        parsed = JSON.parse(text);
      } catch {
        // Apps Script sometimes returns plain text on redirect edge cases.
      }
      res.json(parsed);
    } catch (err) {
      console.error('Drive sync POST failed:', err instanceof Error ? err.message : err);
      res.status(502).json({
        error: 'Failed to save data to Google Drive bridge.',
      });
    }
  });

  const distDir = path.resolve(__dirname, 'dist');
  const isProduction = process.env.NODE_ENV === 'production' && fs.existsSync(distDir);

  if (isProduction) {
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
