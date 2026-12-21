import express from 'express';
import { createServer, type Server } from 'node:http';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { debugGraphql, debugHttp, debugOn } from './debug.js';
import { checkAnswer, compareRoutes, routesInApp, routesInContract } from './contract.js';
import { startClientSpan, startServerSpan, startTracing, tracingMiddleware } from './tracing.js';

const PARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

describe('tracing', () => {
  startTracing('kit-test');
  it('continues the trace a caller started, with a span of its own', () => {
    const span = startServerSpan('GET /x', PARENT);
    expect(span.traceId).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    expect(span.traceparent).toMatch(/^00-4bf92f3577b34da6a3ce929d0e0e4736-[0-9a-f]{16}-01$/);
    expect(span.traceparent).not.toContain('00f067aa0ba902b7');
    span.end();
  });

  it('starts a new trace when nobody sent one, and a client span stays in its parent\'s trace', () => {
    const fresh = startServerSpan('GET /x', undefined);
    expect(fresh.traceId).toMatch(/^[0-9a-f]{32}$/);
    const child = startClientSpan('GET /y', fresh.traceparent);
    expect(child.traceId).toBe(fresh.traceId);
    expect(child.traceparent).not.toBe(fresh.traceparent);
    child.end();
    fresh.end();
  });

  describe('the Express middleware', () => {
    let server: Server;
    let base = '';
    beforeAll(async () => {
      const app = express();
      app.use(tracingMiddleware('kit-test'));
      app.get('/x', (req, res) => void res.json({ trace: req.trace?.traceId }));
      app.get('/health', (req, res) => void res.json({ trace: req.trace?.traceId ?? null }));
      server = createServer(app);
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
      base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    });
    afterAll(() => void server.close());

    it('puts the caller\'s trace id on the response and in the request', async () => {
      const r = await fetch(`${base}/x`, { headers: { traceparent: PARENT } });
      expect(r.headers.get('x-trace-id')).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
      expect(((await r.json()) as { trace: string }).trace).toBe('4bf92f3577b34da6a3ce929d0e0e4736');
    });
    it('does not trace a health check', async () => {
      const r = await fetch(`${base}/health`);
      expect(r.headers.get('x-trace-id')).toBeNull();
    });
  });
});

describe('the contract helpers', () => {
  const doc = {
    paths: { '/things': { get: { responses: { '200': { content: { 'application/json': { schema: { $ref: '#/components/schemas/Page' } } } } } } }, '/things/{id}': { get: { responses: {} } } },
    components: { schemas: { Page: { type: 'object', required: ['rows'], properties: { rows: { type: 'array', items: { type: 'string' } } } } } },
  };
  const app = express();
  app.get('/things', () => undefined);
  app.get('/things/:id', () => undefined);

  it('reads the routes of the file and of the app in the same notation', () => {
    expect(routesInContract(doc as never)).toEqual(['GET /things', 'GET /things/{id}']);
    expect(routesInApp(app)).toEqual(['GET /things', 'GET /things/{id}']);
    expect(compareRoutes(app, doc as never)).toEqual([]);
  });
  it('names a route that is in only one of them', () => {
    const more = express();
    more.get('/things', () => undefined);
    more.get('/extra', () => undefined);
    expect(compareRoutes(more, doc as never)).toEqual(['GET /extra is in the service but not in the contract', 'GET /things/{id} is in the contract but not in the service']);
  });
  it('checks an answer against the schema, following references', () => {
    expect(checkAnswer(doc as never, 'get', '/things', 200, { rows: ['a'] })).toEqual([]);
    expect(checkAnswer(doc as never, 'get', '/things', 200, { rows: [1] })[0]).toContain('/rows/0 must be string');
    expect(checkAnswer(doc as never, 'get', '/things', 500, {})[0]).toContain('no 500 answer');
  });
});

describe('the debug level', () => {
  afterEach(() => { delete process.env.GARAGE_DEBUG; delete process.env.GARAGE_DEBUG_MAX; vi.restoreAllMocks(); });
  const call = { route: 'web → gateway', query: 'query Screen($id: ID!) {\n  screen(id: $id) { id }\n}', variables: { id: 'a.b', token: 'abc123', nested: { password: 'p' } }, status: 200, ms: 12, answer: { data: { screen: { id: 'a.b' } } }, traceId: 'trace1' };

  it('prints nothing unless it is switched on', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    debugGraphql(call);
    debugHttp({ route: 'x', method: 'GET', path: '/y', status: 200, ms: 1, answer: {} });
    expect(log).not.toHaveBeenCalled();
    expect(debugOn('graphql')).toBe(false);
  });

  it('switches graphql, http, or both on by name', () => {
    process.env.GARAGE_DEBUG = 'graphql';
    expect([debugOn('graphql'), debugOn('http')]).toEqual([true, false]);
    process.env.GARAGE_DEBUG = 'http';
    expect([debugOn('graphql'), debugOn('http')]).toEqual([false, true]);
    process.env.GARAGE_DEBUG = 'all';
    expect([debugOn('graphql'), debugOn('http')]).toEqual([true, true]);
  });

  it('lays out the query, the variables and the answer, and hides secrets', () => {
    process.env.GARAGE_DEBUG = 'graphql';
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    debugGraphql(call);
    const out = String(log.mock.calls[0]?.[0]);
    expect(out).toContain('web → gateway');
    expect(out).toContain('200   12 ms   trace trace1');
    expect(out).toContain('│   query Screen($id: ID!) {\n│     screen(id: $id) {\n│       id\n');
    expect(out).toContain('"id": "a.b"');
    expect(out).toContain('"token": "«hidden»"');
    expect(out).toContain('"password": "«hidden»"');
    expect(out).not.toContain('abc123');
    expect(out).toContain('{ "data": { "screen": { "id": "a.b" } } }');
    expect(out.split('\n').slice(1).every((line) => line.startsWith('│') || line === '└')).toBe(true);
  });

  it('says plainly when a call failed or was refused, and lists the errors', () => {
    process.env.GARAGE_DEBUG = 'graphql';
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    debugGraphql({ ...call, status: 503, answer: { errors: [{ message: 'The service did not answer.' }] } });
    debugGraphql({ ...call, status: 401 });
    expect(String(log.mock.calls[0]?.[0])).toContain('503 FAILED');
    expect(String(log.mock.calls[0]?.[0])).toContain('│ errors\n│   ["The service did not answer."]');
    expect(String(log.mock.calls[1]?.[0])).toContain('401 refused');
  });

  it('opens up what does not fit on a line, and hides secrets in a body that was already text', () => {
    process.env.GARAGE_DEBUG = 'http';
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const rows = [1, 2].map((n) => ({ id: `r${n}`, title: 'a title long enough to need a line of its own here' }));
    debugHttp({ route: 'x', method: 'POST', path: '/y', status: 200, ms: 1, request: '{"password":"abc123"}', answer: { rows } });
    const out = String(log.mock.calls[0]?.[0]);
    expect(out).toContain('{ "password": "«hidden»" }');
    expect(out).not.toContain('abc123');
    expect(out).toContain('│     "rows": [\n│       { "id": "r1", ');
  });

  it('cuts a long answer and says how to see more', () => {
    process.env.GARAGE_DEBUG = 'http';
    process.env.GARAGE_DEBUG_MAX = '300';
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    debugHttp({ route: 'subgraph → service', method: 'GET', path: '/orders?first=5', status: 200, ms: 3, answer: { rows: 'x'.repeat(2000) } });
    const out = String(log.mock.calls[0]?.[0]);
    expect(out).toContain('GET /orders?first=5');
    expect(out).toMatch(/more characters; GARAGE_DEBUG_MAX raises the limit/);
    expect(out.length).toBeLessThan(700);
  });
});

