# The GraphQL gateway and the subgraphs

Each team serves its own GraphQL schema (a **subgraph**). A **router** joins them into one graph, so one query can ask for several teams' data.

## 1. A subgraph is an ordinary GraphQL server

The vehicles team owns `Vehicle`:

```graphql
type Vehicle @key(fields: "id") {
  id: ID!
  name: String!
  vin: String!
  make: String!
  model: String!
  year: Int!
  odometer: Int
}
```

## 2. Another subgraph adds fields to the first team's type

```graphql
type Vehicle @key(fields: "id") {
  id: ID!
  make: String! @external
  model: String! @external
  year: Int! @external
  recalls(first: Int!): [Recall!] @requires(fields: "make model year")
  serviceRequests(first: Int!): [ServiceRequest!]
}
```

`@key` says how to find the same vehicle in both. `@requires` says the upkeep team needs the make, model and year, which the router fetches from vehicles first.

## 3. Publishing a schema

`PUT /registry/graph/:name` on the subgraph registry (which `garage publish` calls) refuses a schema that:

1. is for a subgraph the team does not own, or uses `@override` (platform only);
2. does not join the others;
3. removes something apps could ask for (deprecate instead);
4. would break a screen version that can still be shown (the registry asks the screen service).

## 4. One question, answered by several teams

```graphql
{ me { name } vehicle(id: "v1") { name recalls(first: 1) { title } } }
```

```json
{
  "me": { "name": "Dana" },
  "vehicle": {
    "name": "2013 Ford F-150",
    "recalls": [{ "title": "Power train › automatic transmission › control module (tcm/pcm/tecm)" }]
  }
}
```

`me` comes from the screen service, `name` from vehicles, `recalls` from upkeep.

## 5. Who may see what

The gateway checks the person's token. The screen service gets that token. Each **team** subgraph gets a short token made for it alone (audience `garage:<subgraph>`, at most two minutes), so one team's service cannot use it elsewhere. Every subgraph and service still checks permissions itself.

## 6. When a subgraph is down

The query still answers. The failed fields are null and listed in `errors` by path, with no internal names. The router gives a team 5 seconds, the screen service waits 7 for its query, and a whole request has 9.

## 7. Limits and hashes

The gateway refuses a query deeper than 12, with more than 400 fields or 20 aliases, or a body over 1 MB, and limits calls per person (240 a minute) and per unsigned address (120).

A client may send a query's SHA-256 instead of its text (`extensions.persistedQuery`). The gateway answers `PERSISTED_QUERY_NOT_FOUND` once, then knows it. It saves bytes; it is not a safelist. Details are in the `graph` repo's README.
