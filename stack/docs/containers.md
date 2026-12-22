# The Docker containers

`node scripts/stack.mjs up` merges each repo's `deploy/compose.yml` with `stack/compose/base.yml`. All ports are on `127.0.0.1`. A repo named `domain-*` with a deploy file is found by itself.

## Shared

| Container | Port | What it does |
| --- | --- | --- |
| `dynamodb` | 5440 | DynamoDB Local: the subgraph registry's table (`garage-graph`) and the screen registry's (`garage-registry`) |
| `jaeger` | 16686 | Traces, in memory |
| `garage-infra-npm-registry-1` | 4873 | Local npm registry (Verdaccio), where `platform-sdk` packages are published |
| `garage-infra-image-registry-1` | 5001 | Local image registry |

## graph

| Container | Port | What it does |
| --- | --- | --- |
| `identity` | 5430 | Sign-in stub: the made-up people, team tokens, a short token per subgraph |
| `flags` | 5420 | Feature flags (OFREP) with a small admin page |
| `subgraphs` | 5405 | The subgraph registry: composition and the checks before a schema changes |
| `gateway` | 5400 | The one public door: token, limits, per-team tokens, queries by hash, error rewriting, traces |
| `router` | none | Apollo Router: splits each query across subgraphs. Only the gateway calls it |

## screens

| Container | Port | What it does |
| --- | --- | --- |
| `screens` | 5410 | The screen service (the `platform` subgraph) and the registry API for **dev** |
| `screens-staging`, `screens-prod` | 5411, 5412 | The same for staging and production, with `up --envs` |
| `studio` | 5300 | The Studio |
| `seed` | none | A job: publishes the app profiles, then ends |

## Apps

| Container | Port | What it does |
| --- | --- | --- |
| `web` | 5200 | The website (Next.js) |
| `mobile-web` | 5250 | The phone app built for the browser |

## Team containers

| Container | Port | What it does |
| --- | --- | --- |
| `vehicles` | 5500 | Spring Boot: the vehicles team's service **is** its subgraph |
| `vehicles-db` | 5520 | Its own DynamoDB |
| `upkeep-graph`, `upkeep-service`, `upkeep-db` | 5600, 5610, 5620 | Node subgraph, Node service, database |
| `parts-graph`, `parts-service` | 5700, 5710 | Node subgraph and service |
| `fuel-graph`, `fuel-service`, `fuel-db` | 5800, 5810, 5820 | Node subgraph, Node service (which also asks OpenStreetMap for stations), database |
| `*-publish` | none | A job per team: sends schema, module and screens, then ends |

A team's service is on its own private network with its own subgraph, so another team's containers cannot call it. The ports are published so you can look; a real deployment would not.

## Start order

The databases and `identity` first, then `flags` and the subgraph registry, then the gateway and Router, the screen service and Studio, the website. The publish jobs retry until the other teams' schemas are in. A finished job shows `Exited (0)`, which is correct.

## Data

Volumes keep the registry, flags, the last good schema and each team database. `node scripts/stack.mjs reset` deletes them all.

## Changing one repo

```
node scripts/stack.mjs refresh <repo>   # rebuild it and replace only its containers
node scripts/stack.mjs dev <repo>       # live changes
```
