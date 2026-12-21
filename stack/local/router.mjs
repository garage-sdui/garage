// The router, in Node, for running without Docker. In Docker the product uses Apollo Router (graph/apps/router);
// this does what that router's config and script do, with Apollo's gateway library, from the same supergraph file.
//
//   - the platform subgraph gets the person's own token; each team's gets the token the gateway made for it
//   - nothing else of the caller's is passed on, except what router.yaml lists
//   - errors name the subgraph as `service`, and one that did not answer has the Rust router's code
//   - the schema is loaded again when the file changes; introspection is off
import { readFileSync, unwatchFile, watchFile } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { ApolloGateway, RemoteGraphQLDataSource } from '@apollo/gateway';
import { ApolloServer } from '@apollo/server';
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled';
import { startStandaloneServer } from '@apollo/server/standalone';
import { GraphQLError } from 'graphql';

// The same limits as router.yaml: a team gets 5 seconds, the platform (which calls teams itself) 8.
const TIMEOUT_MS = { platform: 8000, team: 5000 };

/** The supergraph holds the addresses services have inside Docker. On this computer each is the same port here. */
export function localAddress(url) {
  const out = new URL(url);
  out.hostname = '127.0.0.1';
  return out.href;
}

class Subgraph extends RemoteGraphQLDataSource {
  constructor(name, url) {
    const limit = name === 'platform' ? TIMEOUT_MS.platform : TIMEOUT_MS.team;
    super({ url: localAddress(url), fetcher: (address, init) => fetch(address, { ...init, signal: AbortSignal.timeout(limit) }) });
    this.name = name;
  }

  willSendRequest({ request, context }) {
    const headers = context?.headers;
    if (!headers) return;
    const pass = (name, as = name) => { if (typeof headers[name] === 'string') request.http.headers.set(as, headers[name]); };
    pass('idempotency-key');
    pass('traceparent');
    if (this.name === 'platform') {
      pass('authorization');
      pass('x-garage-inner');
      return;
    }
    const token = headers[`x-garage-token-${this.name}`];
    if (typeof token !== 'string') {
      throw new GraphQLError('A service is not available right now. Try again in a moment.', { extensions: { code: 'UNAVAILABLE', service: this.name } });
    }
    request.http.headers.set('authorization', `Bearer ${token}`);
  }

  /** A call that got no usable answer: say so as the Rust router does, so the gateway's edge treats it the same. */
  didEncounterError(error) {
    if (error.extensions?.code === 'UNAVAILABLE') return;
    error.extensions = { ...error.extensions, code: 'SUBREQUEST_HTTP_ERROR', service: this.name };
  }
}

function asRouter(formatted) {
  // The Rust router answers a schema question with its own code.
  if (/introspection/i.test(formatted.message)) return { message: 'introspection has been disabled', extensions: { code: 'INTROSPECTION_DISABLED' } };
  const { serviceName, stacktrace: _stacktrace, ...extensions } = formatted.extensions ?? {};
  return { ...formatted, extensions: { ...extensions, ...(serviceName && { service: serviceName }) } };
}

export async function startRouter({ supergraphFile, port = 4000, healthPort = 8088, pollMs = 1000 }) {
  const read = () => readFileSync(supergraphFile, 'utf8');
  const gateway = new ApolloGateway({
    supergraphSdl: async ({ update }) => {
      watchFile(supergraphFile, { interval: pollMs }, () => {
        try {
          update(read());
        } catch (error) {
          // The last good schema stays in use.
          console.error(`router: the new schema was not loaded: ${error.message}`);
        }
      });
      return { supergraphSdl: read(), cleanup: async () => unwatchFile(supergraphFile) };
    },
    buildService: ({ name, url }) => new Subgraph(name, url),
  });
  const server = new ApolloServer({
    gateway,
    introspection: false,
    includeStacktraceInErrorResponses: false,
    // Only the gateway calls this, on this computer, with JSON.
    csrfPrevention: false,
    plugins: [ApolloServerPluginLandingPageDisabled()],
    formatError: asRouter,
  });
  const { url } = await startStandaloneServer(server, { listen: { port, host: '127.0.0.1' }, context: async ({ req }) => ({ headers: req.headers }) });
  const health = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end('{"status":"UP"}');
  });
  await new Promise((resolve) => health.listen(healthPort, '127.0.0.1', resolve));
  return {
    port: Number(new URL(url).port),
    healthPort: health.address().port,
    async stop() {
      health.closeAllConnections();
      health.close();
      await server.stop();
      unwatchFile(supergraphFile);
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const router = await startRouter({
    supergraphFile: process.env.ROUTER_SUPERGRAPH_FILE,
    port: Number(process.env.ROUTER_PORT ?? 4000),
    healthPort: Number(process.env.ROUTER_HEALTH_PORT ?? 8088),
  });
  console.log(`router (Node) listening on 127.0.0.1:${router.port}`);
}
