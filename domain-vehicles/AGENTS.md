# domain-vehicles

One team's repo: screens and a Java service that is itself the subgraph, for the modules `vehicles` and `drivers`.

- Screens are JSON in `screens/`. Run `npm run check` after changing one. Never edit a published version: publish a new one.
- `module*.json` list every screen, menu entry and flag. A flag a screen uses must be listed there, and start with the module id.
- `graph/schema.graphql` is published as it is and answered by the service as it is. The graph only adds: add fields, never remove or rename them. Make a field that may fail nullable, so the rest of the page comes back. `npx garage check --remote` says what would break.
- The business comes from the token (`Who.current().tenant()`), never from an argument. Check the permission in `VehicleGraph` (`Who.require`), and return `null` for a field only some people may see.
- Business rules live in `VehicleService`, not in the graph class. Keep storage behind `Store`; the tests use `MemoryStore`.
- Share nothing with other teams but the graph and events. Never call their service.
- Custom components: the contract is in the sdk (`contracts/vehicles/<Name>.v1.json`, with a fallback of core components); the code is in the web and mobile apps (`src/domains/vehicles/`), which this team owns there. Use the core components first.
- The platform's packages come from the npm registry (`@garage/*`). Update them by changing the version in package.json.
- Tests use recorded real answers (`src/main/resources/vin-decodes.json`), never the live NHTSA service (`garage.nhtsa-offline=true`).
