import { createServer, type Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createPlatformCall } from './platform-token.js';

/** One small server for both sides: it gives out a token, and takes only the one it gave out last. */
let server: Server;
let base = '';
let good = '';
let signIns = 0;
let calls = 0;
let refuseAll = false;

beforeEach(async () => {
  [good, signIns, calls, refuseAll] = ['', 0, 0, false];
  server = createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/service-token') {
      signIns += 1;
      good = `token-${signIns}`;
      return void res.end(JSON.stringify({ token: good }));
    }
    calls += 1;
    res.statusCode = refuseAll || req.headers.authorization !== `Bearer ${good}` ? 401 : 200;
    res.end('{}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
});
afterEach(() => void server.close());

describe('a call as the platform team', () => {
  it('signs in once and keeps the token', async () => {
    const call = createPlatformCall(base, 'secret');
    expect((await call(`${base}/impact`, {})).status).toBe(200);
    expect((await call(`${base}/impact`, {})).status).toBe(200);
    expect(signIns).toBe(1);
  });

  it('signs in again when the token it holds is refused, as after the identity service restarts', async () => {
    const call = createPlatformCall(base, 'secret');
    await call(`${base}/impact`, {});
    good = 'made-by-the-new-key';
    expect((await call(`${base}/impact`, {})).status).toBe(200);
    expect(signIns).toBe(2);
  });

  it('tries once more, not for ever, when it is always refused', async () => {
    refuseAll = true;
    const call = createPlatformCall(base, 'secret');
    expect((await call(`${base}/impact`, {})).status).toBe(401);
    expect(calls).toBe(2);
  });
});
