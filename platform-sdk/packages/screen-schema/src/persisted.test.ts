import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { persistedExtension, sendPersisted, sha256Hex } from './persisted.js';

const nodeHash = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');

describe('the hash a client sends in place of a query', () => {
  it('is the same SHA-256 the server works out, for short, long and non-ASCII text', () => {
    const samples = ['', 'abc', 'query { me { name } }', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'x'.repeat(1000), 'café ☕ 车 😀', '\n\t{ a }'];
    for (const text of samples) expect(sha256Hex(text), JSON.stringify(text.slice(0, 20))).toBe(nodeHash(text));
  });

  it('is sent as the persistedQuery extension, version 1', () => {
    expect(persistedExtension('{ a }')).toEqual({ persistedQuery: { version: 1, sha256Hash: nodeHash('{ a }') } });
  });
});

describe('sending a query by its hash', () => {
  type Body = { query?: string; variables?: unknown; extensions?: { persistedQuery?: { sha256Hash: string } } };
  const notFound = { errors: [{ message: 'PersistedQueryNotFound', extensions: { code: 'PERSISTED_QUERY_NOT_FOUND' } }] };

  it('sends only the hash first, and stops there when the server knows the query', async () => {
    const seen: Body[] = [];
    const out = await sendPersisted('{ a }', { x: 1 }, async (body) => (seen.push(body as Body), { status: 200, body: { data: { a: 1 } } }));
    expect(seen).toHaveLength(1);
    expect(seen[0]!.query).toBeUndefined();
    expect(seen[0]!.variables).toEqual({ x: 1 });
    expect(seen[0]!.extensions?.persistedQuery?.sha256Hash).toBe(nodeHash('{ a }'));
    expect(out.body).toEqual({ data: { a: 1 } });
  });

  it('sends the query with its hash once, when the server does not know it yet', async () => {
    const seen: Body[] = [];
    const out = await sendPersisted('{ a }', {}, async (body) => {
      seen.push(body as Body);
      return seen.length === 1 ? { status: 200, body: notFound } : { status: 200, body: { data: { a: 1 } } };
    });
    expect(seen).toHaveLength(2);
    expect(seen[1]!.query).toBe('{ a }');
    expect(seen[1]!.extensions?.persistedQuery?.sha256Hash).toBe(nodeHash('{ a }'));
    expect(out.body).toEqual({ data: { a: 1 } });
  });

  it('does not ask a third time when the second answer is also "not found"', async () => {
    let calls = 0;
    await sendPersisted('{ a }', {}, async () => (calls++, { status: 200, body: notFound }));
    expect(calls).toBe(2);
  });

  it('passes any other answer through, errors included', async () => {
    let calls = 0;
    const out = await sendPersisted('{ a }', {}, async () => (calls++, { status: 401, body: { errors: [{ message: 'no', extensions: { code: 'SIGN_IN_REQUIRED' } }] } }));
    expect(calls).toBe(1);
    expect(out.status).toBe(401);
  });
});
