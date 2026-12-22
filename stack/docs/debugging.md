# Live changes and debugging

Three ways to run the stack, all from this folder:

| Command | npm script | What runs |
| --- | --- | --- |
| `node scripts/stack.mjs up` | `npm run docker:up` | the built images, as they would be deployed |
| `node scripts/stack.mjs dev [repo…]` | `npm run docker:dev` | the same services; the repos named (all, if none) run from your files as you save them |
| `node scripts/stack.mjs debug [repo…]` | `npm run docker:debug` | `dev`, plus call logging and a debugger port on each service |

Name the repos you are working on, and only those run from your files; the others run their built images, which
need far less memory (about 5 GB with every repo live, about 2 GB with none). From inside a repo,
`npm run docker:dev` and `npm run docker:debug` do the same for that repo: `node scripts/stack.mjs dev domain-upkeep`.

`dev` and `debug` start everything, wait until it is ready, then stay in the foreground and watch your files.
Ctrl+C stops the watching; the stack keeps running. `up` puts the built images back.

Watching shows only what it copies in. To see the services' logs in the same terminal, add `--logs`:

```
node scripts/stack.mjs dev domain-upkeep --logs
```

It follows the logs of the repos you named (all that run live, if none), so a save shows the copy, the recompile, the restart and the service coming back, one after another. Ctrl+C stops the logs and the watching.

## What a save does

Each repo says this itself, in `deploy/compose.dev.yml`, laid over its `deploy/compose.yml`. A repo without
one runs its built image in `dev` too.

| You change | What happens | About |
| --- | --- | --- |
| TypeScript in graph, screens, domain-upkeep, domain-parts, domain-fuel | compiled in the container (`tsc --watch`), the service restarts (`node --watch`) | 3 s |
| a page or component in web or the Studio | `next dev` redraws it | 3 s |
| a team's `screens/`, module file or `graph/schema.graphql` | the team's publish job runs again | 5 s |
| Java, `pom.xml` or the schema in domain-vehicles | the image is built again, tests included, and replaced | 1–2 min |
| `package-lock.json` in web | the image is built again | minutes |
| the phone app | not in Docker: run `npx expo start` in `mobile/` | |

The services run compiled JavaScript, as in production, not TypeScript loaded on the fly: some libraries come
in two builds, and loading TypeScript directly picks the other one and breaks the GraphQL schema checks.

A new domain repo takes part by adding its own `deploy/compose.dev.yml`. It names its files with
`${REPO_DOMAIN_<NAME>}` (the stack sets one for every repo it finds: `REPO_GRAPH`, `REPO_DOMAIN_PARTS`, …),
because a compose file merged with others cannot use paths relative to itself.

## Call logging

`debug` sets `GARAGE_DEBUG=graphql`: a service prints each GraphQL call it makes and the answer. The service
that makes the call prints it, so look at the caller:

```
node scripts/stack.mjs logs -f web          # the queries behind a page drawn on the server
node scripts/stack.mjs logs -f upkeep-graph # with --debug=http, the REST calls a subgraph makes
node scripts/stack.mjs logs -f vehicles     # Spring prints each GraphQL request it answers (DEBUG)
```

`--debug=http` or `--debug=all` choose other calls; it also works on `up` and `dev`:
`node scripts/stack.mjs dev --debug=all`. Long answers are cut at 6000 characters (`GARAGE_DEBUG_MAX`).

## Debuggers

Under `debug` each service listens for a debugger on **its own port plus 4000**, on 127.0.0.1 only.
The stack prints the list when it is ready.

| Service | Port | | Service | Port |
| --- | --- | --- | --- | --- |
| web | 9200 | | identity | 9430 |
| studio | 9300 | | vehicles (Java) | 9500 |
| gateway | 9400 | | upkeep-graph | 9600 |
| subgraphs | 9405 | | upkeep-service | 9610 |
| screens | 9410 | | parts-graph | 9700 |
| flags | 9420 | | parts-service | 9710 |
| fuel-graph | 9800 | | fuel-service | 9810 |

The Apollo Router is Apollo's program, not ours, and has no debugger port.

**Chrome or Edge:** open `chrome://inspect`, choose Configure, add `localhost:9400` (and the others), then
inspect the target.

**VS Code**, Node services: a launch configuration per service, in the workspace that holds the repos. The
paths map the container's folders to yours; with them, breakpoints in the `.ts` files work.

```jsonc
{
  "version": "0.2.0",
  "configurations": [
    {
      "name": "gateway (Docker)", "type": "node", "request": "attach", "port": 9400, "restart": true,
      "localRoot": "${workspaceFolder}/graph", "remoteRoot": "/repo"
    },
    {
      "name": "screens (Docker)", "type": "node", "request": "attach", "port": 9410, "restart": true,
      "localRoot": "${workspaceFolder}/screens", "remoteRoot": "/repo"
    },
    {
      "name": "parts-graph (Docker)", "type": "node", "request": "attach", "port": 9700, "restart": true,
      "localRoot": "${workspaceFolder}/domain-parts", "remoteRoot": "/app"
    },
    {
      "name": "web (Docker)", "type": "node", "request": "attach", "port": 9200, "restart": true,
      "localRoot": "${workspaceFolder}/web", "remoteRoot": "/app"
    }
  ]
}
```

`restart: true` attaches again after each save, when the service restarts. graph and screens use `/repo` in the
container, the domain repos and web use `/app`.

**IntelliJ or VS Code, Java:** a "Remote JVM Debug" configuration on `localhost:9500`. The service does not
wait for the debugger (`suspend=n`). A rebuild after a Java change replaces the container, so attach again.

## Staging and production on this computer

`node scripts/stack.mjs up --envs` also starts `screens-staging` (5411) and `screens-prod` (5412), each with its
own table, for trying `garage promote` and `garage rollback` (see joining.md, section 6). Ask a service which
environment it is: `GET /registry/live` answers with `env`. `down`, `reset`, `status` and `logs` include them
without the flag.

## Not covered

- The phone app runs on the computer (Expo), not in Docker; use Expo's own tools.
- The Java rebuild on save was set up but not run here: the disk was too full to build the image again.
- Debugger ports are for this computer only. Never publish them from a shared machine.
- The VS Code configurations above were written for this layout but not tried in VS Code here; the ports were
  checked with the inspector protocol directly.
