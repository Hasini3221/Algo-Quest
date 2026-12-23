import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { app } from './server/app.js';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);

// Mount Vite in dev or serve dist/ in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : true,
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'custom',
    });

    // When HMR is disabled (AI Studio preview), Vite 8's CSS transform still imports
    // updateStyle/removeStyle/createHotContext from /@vite/client, which would otherwise
    // open a failing WebSocket to port 24678. Serve a lightweight no-WS shim instead.
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res
          .status(200)
          .type('application/javascript')
          .set('Cache-Control', 'no-store')
          .end(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);

    // Serve SPA HTML via Vite transforms; omit /@vite/client when HMR is intentionally disabled
    // so Vite 8's middlewareMode does not attempt a dead WebSocket connection on port 24678.
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        let html = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        if (hmrDisabled) {
          html = html.replace(
            /<script\s+type="module"\s+src="\/@vite\/client"><\/script>\s*/gi,
            ''
          );
        }
        res
          .status(200)
          .set({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ALGO QUEST server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ALGO QUEST server:', err);
  process.exit(1);
});
