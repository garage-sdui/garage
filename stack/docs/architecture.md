# Garage Next: how it is put together

Garage Next is the same product as Garage (a server-driven UI: the pages are stored as data, and the web
and phone apps draw them), laid out as it would be for many teams: one repo for each thing that has its own
owner and its own way of shipping, and nothing shared except published packages and the graph.

## The repos

| Repo | What it is | Owner | Ships as |
|---|---|---|---|
| `platform-sdk` | The shared packages: page schema, renderer, web and phone components, design tokens, the kit for writing a subgraph, the registry library, the `garage` command, the domain scaffolder | Platform SDK team | npm packages (versioned with changesets) |
| `graph` | Our gateway, Apollo Router, the **subgraph registry**, the identity stand-in, feature flags | Platform / API team | Docker images (`graph`, `router`) |
| `screens` | The screen service (a subgraph named `platform`), the screen registry, the Studio | Platform services team | Docker image (`screens`) |
| `web` | The Next.js app | Experience team | Vercel project (Docker image for local use) |
| `mobile` | The Expo app (and its browser build) | Experience team | App stores (Docker image for the browser build) |
| `domain-vehicles` | Vehicles and drivers: a **Spring Boot service that is itself the subgraph**, its screens | Vehicles team | Docker images (`vehicles`, `vehicles-publish`) |
| `domain-upkeep` | Upkeep: a **Node subgraph** in front of a Node service (the adapter pattern) | Upkeep team | Docker image (`upkeep`) |
| `domain-parts` | Made with `npm create garage-domain parts`, to show a team joining | Parts team | Docker image (`parts`) |
| `domain-fuel` | Fuel: a Node subgraph and service with its own database and an outside service (OpenStreetMap). Its page `fuel.log` is server-driven on the phone and [written by hand](create-a-native-page.html) on the website | Fuel team | Docker image (`fuel`) |
| `stack` | Runs all of it on one computer from the images; the cross-repo tests; these docs. No product code | Everyone | Not shipped |

No repo imports another. They meet in three places only:

1. **npm packages** from `platform-sdk`, installed from the registry.
2. **The graph**: every subgraph is published to the subgraph registry; the gateway reads the combined graph.
3. **HTTP calls with tokens**: apps call the gateway; the gateway calls the Router; the Router calls subgraphs.

## What runs, and who calls whom

```
 web (Vercel)   phone app                                             Studio (screens repo)
      \           /                                                         |
       \         /                       a person's token                   |
        v       v                                                           v
      gateway  (graph repo: size, token, rate limit, depth limits, per-team tokens, trace, errors)
          |  reads the combined graph from ──────────────►  subgraph registry (graph repo, :5405)
          v                                                       ^   |  asks "would a screen break?"
     Apollo Router ──► screen service = subgraph "platform" (screens repo)
          |                 │ the stored query of the page, sent back through the gateway (x-garage-inner)
          ├────────────────►│
          ├──► vehicles   (Spring Boot, Java: the subgraph and the service are one)  ──► its own DynamoDB
          ├──► upkeep-graph (Node) ──► upkeep-service (Node) ──► its own DynamoDB
          ├──► parts-graph  (Node) ──► parts-service (Node)
          └──► fuel-graph   (Node) ──► fuel-service (Node) ──► its own DynamoDB, and OpenStreetMap
```

One page is two trips through the gateway: first the screen (which holds the page's stored query), then the
query itself, which the Router splits across the teams' subgraphs. The screen service gets the person's own token;
each team's subgraph gets a short one made for it alone (`garage:<subgraph>`, two minutes at most).

## Where things moved

Garage kept the screen service and the graph together; here they are two owners:

| | Garage | Garage Next |
|---|---|---|
| Subgraph list, composition, schema checks | the screen service | `subgraphs` (graph repo) |
| Screens, modules, app profiles, Studio | the screen service | `screen-service` (screens repo) |
| "Would this schema break a screen that can still be shown?" | one function in the screen service | the registry **asks** the screen service (`POST /internal/graph-impact`, platform token only) and refuses when it cannot be answered |
| Packages | `workspace:*`, and `vendor/*.tgz` in team repos | published to the npm registry, installed by version |
| Team components in the apps | copied from sibling folders at build | `src/domains/<team>/` in the apps, described by a contract in the sdk; the app lists what it contains |
| `garage publish` | one service | the schema to the subgraph registry, modules and screens to the screen service |
| Vehicles | Node subgraph + Node service | one Spring Boot application |

## What the stack adds

- `stack/compose/base.yml`: the shared DynamoDB (two tables: `garage-graph`, `garage-registry`) and Jaeger.
- Each repo's `deploy/compose.yml` says what it runs. `stack.mjs` merges them; a repo named `domain-*` with a deploy file is found by itself.
- `docker compose` merges these files, so **nothing in them may use a relative path**: they name images and named volumes only.
- A local npm registry (Verdaccio, `localhost:4873`) and image registry (`localhost:5001`) stand in for the company's.

Next: [How a team joins](joining.md) · [Working across repos](working-across-repos.md) · [A Spring Boot subgraph](spring-subgraph.md)
