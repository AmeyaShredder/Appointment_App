import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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
