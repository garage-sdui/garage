# domain-__name__

One team's repo: screens and a Java service that is itself the subgraph, for the module `__name__`.

- Screens are JSON in `screens/`. Run `npm run check` after changing one. Never edit a published version: publish a new one.
- `module.json` lists every screen, menu entry and flag. A flag a screen uses must be listed there, and start with the module id.
- `graph/schema.graphql` is published as it is and answered by the service as it is. The graph only adds: add fields, never remove or rename them. Make a field that may fail nullable. `npx garage check --remote` says what would break.
- One name in the graph belongs to one team, so start the names of your types and root fields with `__name__` (`__Name__Item`, `__name__Items`). Publishing refuses a type another team already has.
- The business comes from the token (`Who.current().tenant()`), never from an argument. Check the permission in the graph (`Who.require`).
- Business rules live in `ItemService`, not in `ItemGraph`. Keep storage behind `ItemStore`.
- Share nothing with other teams but the graph and events. Never call their service.
- The platform's packages come from the npm registry (`@garage/*`). Update them by changing the version in package.json.
