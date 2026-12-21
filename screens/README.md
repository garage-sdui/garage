# screens

Where pages live.

| App | What it does |
|---|---|
| `screen-service` | A subgraph named `platform` (`screen`, `navigation`, `runAction`) and the REST API of the registry: screens, versions, rollouts, modules, app profiles |
| `studio` | The Next.js app where people edit, preview, publish and roll out screens |

```
pnpm install
pnpm run check            # build and test
npm run image             # builds localhost:5001/garage/screens:dev and pushes it
```

The screen service reads the combined graph from the subgraph registry (`GRAPH_URL`) to check screens
against it, publishes its own part of the graph to it on start (retrying until it answers), and answers the
registry's question "would a screen break?" at `POST /internal/graph-impact`.

The Studio holds no team's component code: in a preview a team component shows as the fallback its contract
names (the website, with `?preview=<space>`, draws the real one). The component list (`/components`) comes from
the contracts in the sdk.

Data: DynamoDB table `garage-registry`. `profiles/` holds the starting app profiles; once published, they are changed in the Studio.
