import { createServer, type Server } from 'node:http';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSigner } from './keys.js';

type Signer = Awaited<ReturnType<typeof createSigner>>;
let running: Signer;
let server: Server;
let url: URL;

beforeAll(async () => {
  running = await createSigner();
  server = createServer((_req, res) => void res.setHeader('content-type', 'application/json').end(JSON.stringify({ keys: [running.jwk] })));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = new URL(`http://127.0.0.1:${(server.address() as { port: number }).port}/jwks.json`);
});
afterAll(() => void server.close());

describe('the signing key', () => {
  it('is accepted straight after a restart by a service that still holds the old key', async () => {
    // As the gateway does: it keeps the keys, and looks again only for a key id it does not know (without its two-second pause).
    const keys = createRemoteJWKSet(url, { cooldownDuration: 0 });
    const check = (token: string) => jwtVerify(token, keys, { issuer: 'garage-identity', audience: 'garage' });
    await check(await running.sign({}, 'sam'));

    running = await createSigner();
    const { payload } = await check(await running.sign({}, 'sam'));
    expect(payload.sub).toBe('sam');
  });
});
