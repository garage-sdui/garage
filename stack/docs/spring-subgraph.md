# A Spring Boot subgraph

The router only needs a subgraph to speak GraphQL over HTTP and to answer two questions every federation
subgraph answers: `_service { sdl }` (what is your schema?) and `_entities` (give me these objects by their
keys). It does not care what language answers. `domain-vehicles` is a Spring Boot application that does.

## What is in it

| File | What it does |
|---|---|
| `graph/schema.graphql` | The schema the team **publishes**. The build copies this same file into the jar, so what is published and what is answered cannot differ |
| `Federation.java` | Builds the runtime schema from that file (drops the `@link` line, declares the federation directives, adds `_Any`, `_Entity`, `_service` and `_entities`) and resolves entities by key |
| `SecurityConfig.java` | Takes only a token made for this subgraph: signature from the identity service's keys, issuer `garage-identity`, audience `garage:vehicles`. A person's own token, or another subgraph's, gets 401 |
| `Who.java` | The person behind the token: subject, **business** and permissions. The business comes from the token, never from an argument |
| `VehicleGraph.java` | The queries, mutations and fields. Permissions are checked here (`Who.require`), and a field only some people may see (`costPerMile`, `licenseNumber`) is `null` for the rest |
| `VehicleService.java` | The business rules, with no GraphQL in it |
| `Store.java`, `DynamoStore.java`, `MemoryStore.java` | Storage behind an interface. DynamoDB in the stack; memory in the tests |
| `GraphErrors.java` | A refusal is a GraphQL error with `extensions.code` = `FORBIDDEN` or `SIGN_IN_REQUIRED`, which the gateway turns into words |
| `IdempotencyInterceptor.java` | Hands the `Idempotency-Key` header to the mutations, so a double press runs once |

Traces: the service exports spans to the collector (`management.otlp.tracing.endpoint`) and continues the
trace of the request that called it, so a page's trace in Jaeger includes the `vehicles` hop.

## Why one service instead of two

| | Node subgraph + service | Spring Boot subgraph |
|---|---|---|
| Containers per domain | 2 | 1 |
| Hops per data request | gateway → router → graph → service | gateway → router → service |
| Models to keep in step | REST DTOs and GraphQL types | one set |
| Batching close to the data | one REST call for up to 50 entities, grouped by hand (`batches.ts`) | one query per batch (`@BatchMapping`) |
| Language the team needs | Node and Java | Java |
| Where it fits best | wrapping a backend you do not own | a team that owns the service |

The Node pattern stays for the case where the backend is not yours: a thin subgraph in front of a legacy or
vendor API. `domain-upkeep` keeps it so both are shown.

## Testing it

- `VehicleServiceTest` — the rules, against `MemoryStore`.
- `FederationTest` — the runtime schema builds and has `_entities`, and the published file has no federation fields in it.
- `GraphApiTest` — the real graph over HTTP with a token for each person: manager vs driver, another business, the missing-permission code, the federation questions, no token → 401.
- The stack tests (`stack/tests/architecture.test.mjs`) ask the running service with real tokens: a person's own token is refused, another subgraph's token is refused, and the business comes from the token.

## Limits to know about

- Federation support here is hand-written (about 120 lines). It covers `@key` entities and the directives
  the team's schema uses. If a team needs `@requires`, `@provides` or interfaces, move to `federation-jvm` or
  Netflix DGS, which have them built in.
- The service starts in a few seconds but uses more memory than Node (the compose file caps it at 512 MB).
- Native images (GraalVM) were not tried.
