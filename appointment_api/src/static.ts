import { existsSync } from 'node:fs';
import path from 'node:path';
import express, { type Express } from 'express';

/**
 * Serves the built web client from the same origin as the API, so one
 * container is the whole app and the browser needs no CORS.
 */
export function serveWebClient(app: Express, dir: string): void {
  const root = path.resolve(dir);
  const indexHtml = path.join(root, 'index.html');
  if (!existsSync(indexHtml)) {
    throw new Error(`STATIC_DIR is set to ${root}, but there is no index.html in it`);
  }

  // Vite puts a content hash in every asset name, so they can be cached forever.
  app.use(
    '/assets',
    express.static(path.join(root, 'assets'), { immutable: true, maxAge: '1y', index: false }),
  );
  app.use(express.static(root, { index: false, maxAge: '1h' }));

  // Client-side routes (/doctors/123) all load the same page. Requests that
  // look like files fall through to the JSON 404 instead.
  app.use((req, res, next) => {
    const isPage = req.method === 'GET' && !path.extname(req.path) && req.accepts('html');
    if (!isPage) {
      next();
      return;
    }
    // index.html names the current assets, so it must always be revalidated.
    res.set('Cache-Control', 'no-cache');
    res.sendFile(indexHtml);
  });
}
