# stack

Runs the whole product on one computer, from the images the repos build, and holds the tests that cross repos
and the docs about how the repos fit together. No product code lives here.

Start here: clone this repo into an empty folder, then clone the others next to it.

```
mkdir garage && cd garage
git clone https://github.com/garage-sdui/stack.git
cd stack
node scripts/clone-all.mjs        # sdk, graph, screens, web, mobile and every domain-* repo (--pull updates them)
```

```
node scripts/stack.mjs build      # packages to the npm registry, images to the image registry (first time: several minutes)
node scripts/stack.mjs up         # everything, and waits until it is ready   (npm run docker:up)
node scripts/stack.mjs up --envs  # also a staging and a production screen service, to try promote and rollback
node scripts/stack.mjs dev        # the same, with live changes                (npm run docker:dev)
node scripts/stack.mjs debug      # dev, plus call logging and debugger ports  (npm run docker:debug)
node scripts/stack.mjs dev web --logs   # dev, with the logs of what is watched in the same terminal
npm test                          # API, architecture, gateway and environment tests (the last needs up --envs, else it is skipped)
npm run test:browser              # pages and flows in a browser (PW_CHANNEL=msedge uses an installed Edge)
node scripts/stack.mjs refresh graph   # after changing one repo
node scripts/stack.mjs down | reset | status | logs [service] | repos
```

**Without Docker** (no Docker engine, no administrator rights; Node from nvm, Java and Maven from sdkman):

```
node local/run.mjs check          # the tools and the download addresses
node local/run.mjs build          # install and build everything (several minutes)
node local/run.mjs up             # start it all and stay; Ctrl+C stops it
node local/run.mjs reset          # delete the data it keeps
```

It uses the same addresses, with a router in Node and memory or files in place of DynamoDB. The steps and the differences are in the repository's README, "Run it without Docker".

**GraphQL playground:** `up` starts it at http://127.0.0.1:5460 (with Docker, the first time it installs its packages in `local`). To read the schema and try queries.

The repos sit next to this folder (`../graph`, `../web`, `../domain-vehicles`, …). A repo with a
`deploy/compose.yml` takes part; `domain-*` repos are found by name. Needs Docker, Node 24+ and, to build the
Java service outside Docker, Java 21 and Maven (the image build needs neither).

**New here?** Open [docs/how-it-works.html](docs/how-it-works.html) in a browser for an illustrated tour, then follow [getting started](docs/getting-started.md). All documents: [docs/README.md](docs/README.md).

- [How it is put together](docs/architecture.md)
- [How a team joins](docs/joining.md)
- [Working across repos](docs/working-across-repos.md)
- [Live changes and debugging](docs/debugging.md)
- [A Spring Boot subgraph](docs/spring-subgraph.md)
- [What was checked, and what was not](docs/verification.md)

Web http://127.0.0.1:5200 · Studio http://127.0.0.1:5300 · phone app (browser) http://127.0.0.1:5250 · traces http://127.0.0.1:16686 · packages http://127.0.0.1:4873.
Sign in as Dana (manager, Northside), Lee (driver), Priya (manager, Harbor), Sam (publishes for every team), Vera or Uma (one team's editor).
