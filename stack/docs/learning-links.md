# Learning links: the ideas behind Garage

Articles, official docs and talks for each idea this repository uses. Every link answered when this page was written, except the Airbnb article: Medium refuses scripts, so that one was taken from search results and not opened. Video titles, channels, years and lengths are as YouTube reports them. The videos were chosen by subject, channel and date; nobody has watched them all for this page. This repo uses Federation 2, Next.js 16 and Expo 58, so take ideas from an older video and code from the official docs.

**A good order for someone new:** GraphQL basics, then federation, then server-driven UI, then the backend-for-frontend pattern. The rest you can read when you meet it in the code.

## Free courses

Step by step, with something to build. Start with the first two.

| Course | What it teaches |
| --- | --- |
| [Lift-off I: Basics](https://www.apollographql.com/tutorials/lift-off-part1) (Apollo) | GraphQL from nothing: a schema, a server, a page that asks it |
| [Federation with TypeScript and Apollo Server](https://www.apollographql.com/tutorials/federation-typescript) (Apollo) | Two subgraphs and a router, as in `domain-parts` and `domain-upkeep` |
| [Voyage I: Federation from Day One](https://www.apollographql.com/tutorials/voyage-part1) (Apollo) | A longer federation course |
| [Federation with Java and DGS](https://www.apollographql.com/tutorials/federation-dgs) (Apollo) | The same in Java. DGS is another library than the one `domain-vehicles` uses; the ideas carry over |
| [How to GraphQL](https://www.howtographql.com/) | A free full-stack GraphQL tutorial |
| [Learn Next.js](https://nextjs.org/learn) (Vercel) | The App Router, by building a dashboard |
| [Expo tutorial](https://docs.expo.dev/tutorial/introduction/) (Expo) | One app for Android, iOS and the web |
| [Docker workshop](https://docs.docker.com/get-started/workshop/) (Docker) | Images, containers, data and Compose. Needs a Docker engine |

Apollo's courses may ask for a free Apollo account for some steps. Garage itself needs none.

## Where each idea is in this repo

| Idea | Where it is in this repo |
| --- | --- |
| [GraphQL basics](#graphql-basics) | the public schema, [`stack/local/playground.mjs`](../local/playground.mjs) |
| [Federated GraphQL](#federated-graphql) | [`graph/apps/subgraphs`](../../graph/apps/subgraphs), [`graph/apps/router`](../../graph/apps/router), each `domain-*/graph/schema.graphql` |
| [Server-driven UI](#server-driven-ui) | screens in [`screens/`](../../screens), the renderer in [`platform-sdk/packages/renderer`](../../platform-sdk/packages/renderer) |
| [Backend for frontend](#backend-for-frontend) | the screen service, [`graph/apps/gateway`](../../graph/apps/gateway) |
| [Web and phone apps](#web-and-phone-apps) | [`web/`](../../web), [`mobile/`](../../mobile), [`screens/apps/studio`](../../screens/apps/studio) |
| [Monorepos and packages](#monorepos-and-packages) | [`platform-sdk/`](../../platform-sdk), `pnpm-workspace.yaml`, the package registry on port 4873 |
| [Docker Compose](#docker-compose) | [`stack/compose`](../compose), [`stack/scripts/stack.mjs`](../scripts/stack.mjs) |
| [DynamoDB](#dynamodb) | [`platform-sdk/packages/registry`](../../platform-sdk/packages/registry), [`domain-upkeep/service`](../../domain-upkeep/service) |
| [Tracing](#tracing) | Jaeger on port 16686, `traceparent` in the gateway |
| [Sign-in tokens](#sign-in-tokens) | [`graph/apps/identity-stub`](../../graph/apps/identity-stub) |
| [Feature flags](#feature-flags) | [`graph/apps/flags`](../../graph/apps/flags) |
| [Java and Spring](#java-and-spring) | [`domain-vehicles`](../../domain-vehicles) |

## GraphQL basics

- [Introduction to GraphQL](https://graphql.org/learn/): the official guide: queries, mutations, types, schemas.
- [GraphQL Full Course – Novice to Expert](https://www.youtube.com/watch?v=ed8SzALpx1Q) (freeCodeCamp.org, 2018, 4 h): a long course that builds a small app. Follow the ideas, not the setup.
- [GraphQL in 100 Seconds](https://www.youtube.com/watch?v=JkgbC41POG8) (Byteprint Dev, 2026, 2 min): the shortest overview.
- [GraphiQL](https://github.com/graphql/graphiql): the in-browser editor the [playground](../../README.md#graphql-playground) uses.

## Federated GraphQL

One graph, written by several teams. Each team runs a **subgraph**; the **router** plans a query across them; **composition** joins the schemas into the **supergraph**. Read these in order.

1. [GraphQL federation](https://graphql.org/learn/federation/) (graphql.org): the idea, in vendor-neutral words.
2. [Introduction to Apollo Federation](https://www.apollographql.com/docs/graphos/schema-design/federated-schemas/federation): supergraph, subgraphs, router.
3. [Introduction to entities](https://www.apollographql.com/docs/graphos/schema-design/federated-schemas/entities/intro): how two teams add fields to the same type, such as `Vehicle`. This is what `@key` and `@external` do in the schemas here.
4. [Schema composition](https://www.apollographql.com/docs/graphos/schema-design/federated-schemas/composition): how the subgraphs are checked and joined, and why a bad change is refused.
5. [Federation directives](https://www.apollographql.com/docs/graphos/schema-design/federated-schemas/reference/directives): `@key`, `@external`, `@requires`, `@shareable`, one by one.
6. [About the router](https://www.apollographql.com/docs/graphos/routing/about-router) and [Rhai scripts](https://www.apollographql.com/docs/graphos/routing/customization/rhai): what [`router.yaml` and the script](../../graph/apps/router) configure.
7. [Persisted queries](https://www.apollographql.com/docs/graphos/routing/security/persisted-queries): why apps send an id and not the query text.
8. [Self-hosting the router](https://www.apollographql.com/docs/graphos/routing/self-hosted) and the [production readiness checklist](https://www.apollographql.com/docs/graphos/schema-design/guides/production-readiness/checklist).

Talks:

- [What is Apollo Federation?](https://www.youtube.com/watch?v=0aJ4ZuPOvXA) (Learn With Jason, CodeTV, 2020, 1 h 30): a guest explains it from the start. It predates Federation 2.
- [Using the @key directive](https://www.youtube.com/watch?v=6Bj2ByOBRa4) (Apollo GraphQL, 2024, 4 min): a short one on entities.
- [GraphQL APIs 101: Creating a Federated Service](https://www.youtube.com/watch?v=Uq3V0ytDCIM) (Eve Porcello, This Dot Media, 2022, 17 min): building a federated service.
- [Apollo Federation: Connecting GraphQL Microservices](https://www.youtube.com/watch?v=FXd31Lv34NA) (Allen Azemia, NDC Melbourne 2022, 47 min).
- [Building a distributed graph with Apollo Federation](https://www.youtube.com/watch?v=1nCq_a6-4bg) (JSConf US 2019, 28 min): why teams split a graph. It predates Federation 2, which this repo uses, so skip its code.

## Server-driven UI

The server sends a description of the page; the app draws it with components it already has. A change to a page needs no app release.

- [A Deep Dive into Airbnb's Server-Driven UI System](https://medium.com/airbnb-engineering/a-deep-dive-into-airbnbs-server-driven-ui-system-842244c5f5) (Airbnb Engineering): the best-known write-up: sections, screens, actions and one GraphQL schema for web, iOS and Android. Medium may ask you to sign in; if the link fails, search the title.
- [Server-driven UI](https://www.thoughtworks.com/radar/techniques/server-driven-ui) (Thoughtworks Technology Radar): a short opinion, with the warning to use it where pages change often and not everywhere.
- [json-render](https://github.com/vercel-labs/json-render): the JSON format (a `root` and a map of `elements`) the screen files here follow.

Talks:

- [What is Server-Driven UI?](https://www.youtube.com/watch?v=B7_RcXqOOWM) (Steve, Builder.io, 2022, 2 min): a plain explanation to start with.
- [Using server-driven UI to rapidly iterate across platforms](https://www.youtube.com/watch?v=Nr8roecD-oU) (droidcon SF 2018, 28 min).
- [Lona: Scaling Server-driven UI](https://www.youtube.com/watch?v=Ir8lq4rSyyc) (KotlinConf 2019, 32 min).
- [How Nubank Scales: From Binary Hell to Server-Driven UI](https://www.youtube.com/watch?v=uVmC2y-xGB8) (InfoQ, 2026, 50 min).
- [Revisiting Server-Driven UI: Scalable Approaches in Large Companies](https://www.youtube.com/watch?v=xSYFiJt6Z-0) (Front End Happy Hour, 2024, 57 min).

## Backend for frontend

A server made for one kind of app, so the app does not stitch many calls together. The screen service plays this part in Garage ([how it works](how-it-works.html)).

- [Pattern: Backends For Frontends](https://samnewman.io/patterns/architectural/bff/) and the original [Backends For Frontends – A Microservice Pattern](https://samnewman.io/blog/2015/11/23/backends-for-frontends-a-microservice-pattern/) (Sam Newman).
- [Backends for Frontends pattern](https://learn.microsoft.com/azure/architecture/patterns/backends-for-frontends) (Azure Architecture Center): when to use it, and its costs.

Watch:

- ["Backends for Frontends": what is it?](https://www.youtube.com/watch?v=tmGnpU8xOGE) (Software Developer Diaries, 2024, 7 min): a short start
- [You're Probably Doing Backend-for-Frontend (BFF) Wrong](https://www.youtube.com/watch?v=qCavnUoN37g) (Auth0, 2026, 10 min)
- [The BFF Pattern: Glue or Liability?](https://www.youtube.com/watch?v=3Sv2mUlHRbA) (Platformatic, 2025, 47 min): where it helps, and where it does not

## Web and phone apps

- [Learn Next.js](https://nextjs.org/learn): the official course, and the [App Router documentation](https://nextjs.org/docs/app) (the `app/` folders in `web` and the studio).
- [Create your first app](https://docs.expo.dev/tutorial/create-your-first-app/) and [Expo Router](https://docs.expo.dev/router/introduction/) (Expo): the phone app.
- [Work with monorepos](https://docs.expo.dev/guides/monorepos/) (Expo): why the phone app can use packages from `platform-sdk/`.
- [Tailwind CSS documentation](https://tailwindcss.com/docs) and [Zod](https://zod.dev) (the checks on screen files).
- [Design Tokens Community Group](https://www.designtokens.org/): the idea behind [`platform-sdk/packages/design-tokens`](../../platform-sdk/packages/design-tokens).

Watch:

- [Next.js Caching & Rendering Tutorial](https://www.youtube.com/watch?v=qYk_BqGHXEg) (freeCodeCamp.org, 2025, 1 h 40)
- [MASTER Next.js (App Router)](https://www.youtube.com/watch?v=d8pRD11pFC0) (Code Ryan, 2023, 6 h): a full course
- [React Native Full Course 2026: Build a Mobile App Using Expo](https://www.youtube.com/watch?v=RdJhqaOIWn0) (PedroTech, 2026, 5 h 20): a full course

## Monorepos and packages

- [pnpm workspaces](https://pnpm.io/workspaces) and [catalogs](https://pnpm.io/catalogs): one install for many packages, and one place for shared versions.
- [Verdaccio](https://verdaccio.org/docs/what-is-verdaccio): the small package registry the stack runs, so repos can publish `@garage/*` packages without a public registry.
- [Semantic Versioning](https://semver.org): what "a screen needs renderer 1.1.0 or newer" rests on. See also [versions and rollout](versions-and-rollout.md).

Watch:

- [Monorepos don't HAVE to be hard](https://www.youtube.com/watch?v=SOWx0vhoEGI) (Joshua Morony, 2025, 9 min): why, and a small one with pnpm
- [Build a Monorepo using PNPM workspace](https://www.youtube.com/watch?v=pz4f9Q6VYZA) (Mohit Kumar Toshniwal, 2023, 37 min)

## Docker Compose

- [Docker Compose quickstart](https://docs.docker.com/compose/gettingstarted/) and the [Compose file reference](https://docs.docker.com/reference/compose-file/).
- [Use Compose Watch](https://docs.docker.com/compose/how-tos/file-watch/): what `dev` uses to sync changes into running containers.

Watch:

- [Learn Docker in 1 Hour](https://www.youtube.com/watch?v=GFgJkfScVNU) (JavaScript Mastery, 2024, 1 h 27): containers from nothing
- [Docker Compose Tutorial](https://www.youtube.com/watch?v=HG6yIjZapSA) (Programming with Mosh, 2022, 33 min)
- [Docker Crash Course #11: Docker Compose](https://www.youtube.com/watch?v=TSySwrQcevM) (Net Ninja, 2022, 11 min)

## DynamoDB

- [The What, Why, and When of Single-Table Design with DynamoDB](https://alexdebrie.com/posts/dynamodb-single-table) (Alex DeBrie): why the registry keeps screens, versions and audit rows in one table (`SCREEN#key` and `V#n`).
- [Data modeling foundations in DynamoDB](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/data-modeling-foundations.html) (AWS).

Watch:

- [Data modeling with Amazon DynamoDB (CMY304)](https://www.youtube.com/watch?v=DIQVJqiSUkE) (AWS re:Invent 2019, 39 min): start here
- [Alex DeBrie: NoSQL Data Modeling with Amazon DynamoDB](https://www.youtube.com/watch?v=h7mH2Bxkc6k) (Dennis Traub, 2022, 45 min)
- [DynamoDB Deep Dive: Advanced Design Patterns (DAT401)](https://www.youtube.com/watch?v=HaEPXoXVf2k) (AWS re:Invent 2018, 59 min): for people who know the basics

## Tracing

- [Traces](https://opentelemetry.io/docs/concepts/signals/traces/) and [Context propagation](https://opentelemetry.io/docs/concepts/context-propagation/) (OpenTelemetry): spans, and how one page load stays one trace across services.
- [W3C Trace Context](https://www.w3.org/TR/trace-context/): the `traceparent` header the gateway passes on. See [tracing](tracing.md).
- [Jaeger getting started](https://www.jaegertracing.io/docs/latest/getting-started/): the viewer on port 16686.

Watch:

- [Practical introduction to OpenTelemetry tracing](https://www.youtube.com/watch?v=mCg4xdDUsw8) (Nicolas Fränkel, Quarkus Club, 2026, 1 h)
- [Getting Started with OpenTelemetry and Distributed Tracing in Node.js](https://www.youtube.com/watch?v=ai0hUzsdhb0) (Lightstep, 2020, 1 h 15): a workshop; its package names are old
- [How To Do Distributed Tracing With OpenTelemetry in Spring Boot](https://www.youtube.com/watch?v=jfbUwZwzC98) (Refactor First, 2023, 11 min)

## Sign-in tokens

- [Introduction to JSON Web Tokens](https://jwt.io/introduction).
- [Demystifying the JOSE family](https://auth0.com/blog/demystifying-jose-jwt-family/) (Auth0): signed tokens and key sets.
- [RFC 7517: JSON Web Key](https://www.rfc-editor.org/rfc/rfc7517): the format of the `/jwks.json` page the services read to check a token.

Watch:

- [JWT Explained In Under 10 Minutes](https://www.youtube.com/watch?v=Y2H3DXDeS3Q) (Ariel Weinberger, 2024, 9 min)
- [Demystifying JWK & JWKS](https://www.youtube.com/watch?v=jUzv7_SEPyo) (Tekgainers, 2022, 5 min): how a service gets the keys that check a token

## Feature flags

- [Feature Toggles](https://martinfowler.com/articles/feature-toggles.html) (Martin Fowler): kinds of flag, and why to remove them.
- [OpenFeature introduction](https://openfeature.dev/docs/reference/intro): a vendor-neutral way to ask for a flag.

Watch:

- [Standardizing Feature Flagging with OpenFeature](https://www.youtube.com/watch?v=UqdfOiuTthI) (GopherCon 2025, 6 min)
- [Feature flags explained: What they are and how to implement them](https://www.youtube.com/watch?v=_kYAQsuTtqQ) (Unleash, 2022, 1 h 50)

## Java and Spring

- [Spring for GraphQL](https://docs.spring.io/spring-graphql/reference/): how the vehicles service answers GraphQL. See [a Spring Boot subgraph](spring-subgraph.md).
- [Spring Boot reference](https://docs.spring.io/spring-boot/index.html).

Watch:

- [How to get started with Spring for GraphQL](https://www.youtube.com/watch?v=3PCNqXrU-2g) (Dan Vega, 2022, 32 min): the library `domain-vehicles` uses
- [Spring Boot GraphQL Tutorial: Full Course](https://www.youtube.com/playlist?list=PLiwhu8iLxKwL1TU0RMM6z7TtkyW-3-5Wi) (Philip Starritt): a playlist. It may use an older library, so compare with the reference above.
