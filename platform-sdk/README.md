# platform-sdk

The shared packages of the Garage platform. Other repos, and other applications in the company, install them
from the npm registry.

| Package | What it is |
|---|---|
| `@garage/screen-schema` | The page format (Zod), checks for screens and module files, the renderer version rules |
| `@garage/renderer` | Draws a page from its layout and data; the state, actions and busy handling |
| `@garage/components-web` / `@garage/components-native` | The components, for the web (React) and the phone (React Native) |
| `@garage/design-tokens` | Colours, spacing, type: one source for web and phone |
| `@garage/subgraph-kit` | Writing a Node subgraph: token checks, tracing, errors, the contract tests |
| `@garage/registry` | The versioned store of screens and documents (DynamoDB, file or memory) |
| `@garage/cli` | The `garage` command: `check`, `publish`, `lint`, `pull`, and for environments `diff`, `promote`, `rollback`, `rollout`, `preview` |
| `@garage/contracts` | The contract of every component (`contracts/<team>/<Name>.v1.json`): its props, its fallback, and the types generated from them |
| `@garage/sample` | A made-up module the platform's own tests use |
| `create-garage-domain` | `npm create garage-domain <name> [--spring]` |

```
pnpm install
pnpm run check      # build, test, and that every package is ready to publish
pnpm changeset      # describe a change (required for a change other repos can see)
pnpm version        # turn changesets into versions and changelogs
pnpm release        # build and publish to the registry (locally: Verdaccio on localhost:4873)
```

Rules: a package never imports an app or a repo. A change other repos can see (a new export, a changed
default) gets a changeset. `@garage/screen-schema` keeps the current renderer version and the one before it supported.
