# domain-vehicles

The vehicles team's repo: the modules `vehicles` and `drivers`. The service is a **Spring Boot application that is
itself the subgraph**: it answers the gateway's GraphQL, checks the token made for it, and keeps its data in its own DynamoDB.

```
npm install
npm run check              # screens, module files, who imports whom
npm test                   # the Java tests (needs Java 21 and Maven; the image build runs them too)
npm run page:new           # add a screen
npm run image              # builds and pushes localhost:5001/garage/vehicles:dev and vehicles-publish:dev
```

| Folder | Holds |
| --- | --- |
| `module.vehicles.json`, `module.drivers.json` | What each module offers: screens, menu entries, flags |
| `screens/` | JSON screens, each with its query |
| `graph/schema.graphql` | The schema. It is published as it is, and the service answers with this same file |
| `src/main/java/dev/garage/vehicles/` | The service: `VehicleGraph` (permissions), `VehicleService` (rules), `Store` (DynamoDB, or memory in tests), `Federation` |
| `deploy/compose.yml` | What this team runs; the stack finds it by itself |

To run it with everything else: `node ../stack/scripts/stack.mjs build domain-vehicles && node ../stack/scripts/stack.mjs up`.
See `../stack/docs/spring-subgraph.md` for how the service is a subgraph.
