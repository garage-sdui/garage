# domain-fuel

The fuel team's repo: the module `fuel`, with fill-ups, stations from OpenStreetMap and totals for each vehicle. A Node
subgraph in front of a Node service with its own database.

It has two pages. `fuel.list` is an ordinary server-driven page. `fuel.log` is one too on the phone; on the website a
page written by hand, with a map and steps, takes its place (`web/app/fuel/log`, which this team owns). How that works:
[Create a native page](../stack/docs/create-a-native-page.html).

```
npm install
npm run check            # types, screens and the module file
npm test                 # the service and its contract (needs this team's DynamoDB: node ../stack/scripts/stack.mjs up)
npm run page:new         # add a screen
npm run image            # builds and pushes localhost:5001/garage/fuel:dev
```

| Folder | Holds |
| --- | --- |
| `module.json` | What the module offers: screens, menu entries, flags |
| `screens/` | JSON screens, each with its query |
| `graph/` | The team's subgraph: `schema.graphql` and resolvers |
| `service/` | The team's backend. The business rules live here |
| `contracts/` | The OpenAPI file for the service; the tests check every route and answer against it |
| `deploy/compose.yml` | What this team runs; the stack finds it by itself |

To run it with everything else: `node ../stack/scripts/stack.mjs build domain-fuel && node ../stack/scripts/stack.mjs up`.

## Components

Use the core components first. If a screen needs one that does not exist, write its contract in the sdk (`contracts/fuel/<Name>.v1.json`, with a fallback made only of core components) and its code in the web and mobile apps (`src/domains/fuel/`, which this team owns through CODEOWNERS). A screen may name it in any app: an app that was not built with it draws its fallback.
