# domain-__name__

One team's repo: screens, subgraph and a backend, for the module `__name__`.

- Screens are JSON in `screens/`. Run `npm run check` after changing one. Never edit a published version: publish a new one.
- `module.json` lists every screen, menu entry and flag. A flag a screen uses must be listed there, and start with the module id.
- The graph only adds: add fields, never remove or rename them. Old screen versions may still use them, rollback included. Make a field that may fail nullable, so the rest of the page comes back. `garage check --remote` says what would break.
- One name in the graph belongs to one team, so start the names of your types and root fields with `__name__` (`__Name__Item`, `__name__Items`). Publishing refuses a type another team already has.
- Business rules live in the service, never in the graph or a screen. Check permissions in the graph and again in the service. The business comes from the token, passed to the service as `x-garage-tenant`.
- Share nothing with other teams but contracts: the graph, `contracts/__name__.openapi.json` and events. Never call their service.
- The platform's packages come from the npm registry (`@garage/*`). Update them by changing the version in package.json, never by copying files.
