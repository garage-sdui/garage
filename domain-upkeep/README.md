# domain-upkeep

The upkeep team's repo: the module `upkeep`, with safety recalls and service requests. A Node subgraph in front of a
Node service, which is the pattern for a team that wraps a backend it does not own (the vehicles repo shows the other one).

```
npm install
npm run check            # types, screens and the module file
npm test                 # the service and its contract (needs this team's DynamoDB: node ../stack/scripts/stack.mjs up)
npm run page:new         # add a screen
npm run image            # builds and pushes localhost:5001/garage/upkeep:dev
```

| Folder | Holds |
| --- | --- |
| `module.json` | What the module offers: screens, menu entries, flags |
| `screens/` | JSON screens, each with its query |
| `graph/` | The team's subgraph: `schema.graphql` and resolvers |
| `service/` | The team's backend. The business rules live here |
| `contracts/` | The OpenAPI file for the service; the tests check every route and answer against it |
| `deploy/compose.yml` | What this team runs; the stack finds it by itself |

To run it with everything else: `node ../stack/scripts/stack.mjs build domain-upkeep && node ../stack/scripts/stack.mjs up`.

## Components

Use the core components first. If a screen needs one that does not exist, write its contract in the sdk (`contracts/upkeep/<Name>.v1.json`, with a fallback made only of core components) and its code in the web and mobile apps (`src/domains/upkeep/`, which this team owns through CODEOWNERS). A screen may name it in any app: an app that was not built with it draws its fallback.
