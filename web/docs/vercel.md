# Running the web app on Vercel

The web app is a Next.js app with no state of its own: it writes nothing to disk, keeps nothing between
requests that matters, and gets every address from the environment. That is what lets it run as a Vercel project.

## Settings

| Setting | Value | Why |
|---|---|---|
| Framework | Next.js | `vercel.json` says so |
| Install command | `npm ci` | The lock file decides versions |
| Build command | `npm run build` | the teams' components are in `src/domains`, so nothing is made first |
| Region | next to the gateway (`vercel.json` has `iad1`) | A page is two trips through the gateway; keep them short |
| Function duration | 15 s | The gateway call times out at 12 s |

## Environment variables

| Variable | Meaning |
|---|---|
| `GATEWAY_URL` | The gateway's GraphQL address (server side only) |
| `IDENTITY_URL` | The sign-in service's address (server side only) |
| `GARAGE_DEBUG` | Leave empty. Prints the queries and answers of calls to the gateway when set |

Nothing here is public: the browser talks to the app's own `/api/graphql`, which adds the person's token and
forwards to the gateway. The token lives in an http-only cookie.

## The registry for `@garage/*`

Vercel must be able to install the `@garage` packages. Add an `.npmrc` through the project's
environment (an `NPM_RC` secret written at build time), or use Vercel's private npm support, pointing both scopes at the company registry.

## Reaching the gateway

The gateway is not meant to be public. Three ways, in order of how much work they are:

1. **Allow Vercel's addresses** at the gateway's load balancer (static IPs need Vercel's Secure Compute).
2. **Secure Compute / private connectivity** between the Vercel project and the gateway's network.
3. **Public gateway** with the limits it already has (token required, rate limit per person and per address, size and depth limits). Acceptable for a first release, not for the end state.

## Not done in this proof of concept

- No deploy was made. `vercel.json`, the environment contract and the build were checked locally with `npm run build`.
- Preview deployments need their own `GATEWAY_URL`; a preview must never point at production data.
- Edge runtime was not tried; the routes use the Node runtime.
