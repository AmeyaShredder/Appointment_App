import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { errorCode, startTestApp, type TestApp } from './helpers.js';

describe('HTTP platform', () => {
  let app: TestApp;

  beforeAll(async () => {
    app = await startTestApp({ GRAPHQL_MAX_DEPTH: '3' });
  });
  afterAll(() => app.stop());

  it('reports liveness and readiness', async () => {
    await app.http.get('/healthz').expect(200, { status: 'ok' });
    await app.http.get('/readyz').expect(200, { status: 'ready' });
  });

  it('sets security headers and a request id', async () => {
    const res = await app.http.get('/healthz').set('x-request-id', 'trace-123');
    expect(res.headers['x-request-id']).toBe('trace-123');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects queries nested deeper than the limit', async () => {
    expect(errorCode(await app.gql(`{ doctors { nodes { name } } }`))).toBeUndefined();
    const deep = await app.gql(`{ availableSlots { nodes { doctor { name } } } }`);
    expect(errorCode(deep)).toBe('GRAPHQL_VALIDATION_FAILED');
    expect(deep.errors?.[0]?.message).toMatch(/nested 4 levels deep; the maximum is 3/);
  });

  it('checks heavily nested fragments quickly instead of hanging', async () => {
    // Each fragment uses the next one twice: 2^60 paths if measured naively.
    let query = '{ ...F0 }';
    for (let i = 0; i < 60; i += 1) {
      query += ` fragment F${i} on Query { ...F${i + 1} ...F${i + 1} }`;
    }
    query += ' fragment F60 on Query { specializations }';
    const started = performance.now();
    expect(errorCode(await app.gql(query))).toBe('GRAPHQL_VALIDATION_FAILED');
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('stops aliases packing many operations into one request', async () => {
    const login = (n: number) =>
      `a${n}: login(input: { email: "a${n}@example.com", password: "guess" }) { token }`;
    const mutation = await app.gql(`mutation { ${login(1)} ${login(2)} }`);
    expect(mutation.errors?.[0]?.message).toMatch(/Too many top-level fields/);

    const lists = Array.from({ length: 6 }, (_, i) => `d${i}: specializations`).join(' ');
    expect(errorCode(await app.gql(`{ ${lists} }`))).toBe('GRAPHQL_VALIDATION_FAILED');

    const huge = '__typename '.repeat(2000);
    expect(errorCode(await app.gql(`{ ${huge} }`))).toBe('GRAPHQL_PARSE_FAILED');
  });

  it('reports client mistakes with specific codes, not as server errors', async () => {
    // A syntax error is the client's fault, so its message is returned as-is.
    const syntax = await app.gql(`{ doctors { `);
    expect(errorCode(syntax)).toBe('GRAPHQL_PARSE_FAILED');
    // A variable of the wrong type is reported as bad input, not a server error.
    const badVar = await app.gql(`query($f: Int) { doctors(first: $f) { nodes { id } } }`, {
      f: 'x',
    });
    expect(errorCode(badVar)).toBe('BAD_USER_INPUT');
  });

  it('blocks cross-site GET requests (CSRF protection)', async () => {
    await app.http.get('/graphql').query({ query: '{ __typename }' }).expect(400);
  });

  it('returns JSON errors for malformed bodies and unknown routes', async () => {
    const bad = await app.http
      .post('/graphql')
      .set('content-type', 'application/json')
      .send('{"query": ');
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: 'Bad request' });
    await app.http.get('/nope').expect(404, { error: 'Not found' });
  });
});

describe('serving the web client', () => {
  let app: TestApp;
  let dir: string;

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'web-'));
    await mkdir(path.join(dir, 'assets'));
    await writeFile(path.join(dir, 'index.html'), '<!doctype html><title>Web client</title>');
    await writeFile(path.join(dir, 'assets', 'app-abc123.js'), 'console.log(1)');
    app = await startTestApp({ STATIC_DIR: dir });
  });
  afterAll(async () => {
    await app.stop();
    await rm(dir, { recursive: true, force: true });
  });

  it('serves the page for the root and for client-side routes, uncached', async () => {
    for (const url of ['/', '/doctors/123']) {
      const res = await app.http.get(url).set('accept', 'text/html').expect(200);
      expect(res.text).toContain('Web client');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('caches hashed assets for a year and 404s missing files', async () => {
    const asset = await app.http.get('/assets/app-abc123.js').expect(200);
    expect(asset.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    await app.http.get('/assets/old-build.js').expect(404, { error: 'Not found' });
  });

  it('still answers API and health requests', async () => {
    expect(errorCode(await app.gql('{ specializations }'))).toBeUndefined();
    await app.http.get('/healthz').expect(200, { status: 'ok' });
  });
});
