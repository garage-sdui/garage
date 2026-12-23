# @garage/cli

## 0.9.1

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.6.1

## 0.9.0

### Minor Changes

- 8eface9: Code kept for earlier versions of this project is gone. `hasFromList` takes the list every app sends; `specFor` and `missingEssential` need it. Components come from contracts only (no team-published lists). The registry no longer seeds from files. `garage publish` releases every screen (`--live` and `--rollout` are gone; use `promote --percent` or `rollout`).

### Patch Changes

- Updated dependencies [8eface9]
  - @garage/screen-schema@0.6.0

## 0.8.4

### Patch Changes

- Updated dependencies [00fc23f]
  - @garage/screen-schema@0.5.1

## 0.8.3

### Patch Changes

- Updated dependencies [2fcd9df]
  - @garage/screen-schema@0.5.0

## 0.8.2

### Patch Changes

- Updated dependencies [a17f141]
  - @garage/screen-schema@0.4.0

## 0.8.1

### Patch Changes

- A release of content that an older version holds can now be rolled out to a share (and the same share again changes nothing), and content only a retired version holds is refused with that version named. Production refuses to delete a screen. A change inside a contract version is checked against the last released set (`contracts/released.json`, written by `pnpm contracts:release`). A module's `repo` cannot name a parent folder. A preview space made in a pull request run is named for the repository too (`domain-vehicles-pr-3`).
- Updated dependencies
  - @garage/screen-schema@0.3.1

## 0.8.0

### Minor Changes

- A module file names the repository its screens are in (`repo`, and `screensDir` if it is not `screens`), so Studio knows where to open a pull request. `garage rollout <screen> --env <env> --percent N` sends what is rolling out to more people (100 is everyone), and `--stop` stops it.

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.3.0

## 0.7.0

### Minor Changes

- Team components live in the web and mobile apps now (`src/domains/<team>/`), described by a contract in `platform-sdk/contracts/<team>/`. `garage-team-components` and the `components` setting of `garage.config.json` are gone, and a new domain repo has no `components/` folder; its README says where a component goes.

## 0.6.1

### Patch Changes

- The word `off` is not a preview space name: the web app uses `?preview=off` to leave a preview.

## 0.6.0

### Minor Changes

- `garage preview` puts this commit's screens in a throwaway preview space (`pr-<number>` in a pull request run, else the branch name), shown by the web app with `?preview=<space>`. `--close` removes the space at once.

## 0.5.1

### Patch Changes

- `promote`, `diff` and `rollback` find the screen or module they are about wherever it stands among the flags (`garage promote --from dev --to staging vehicles.help`).

## 0.5.0

### Minor Changes

- Environments in the command line: `garage publish --env <name>` releases this commit's screens (with the repository and commit they came from), `garage diff --from <env> --to <env>` shows what differs, `garage promote --from <env> --to <env>` copies what is live in one to the other (the same hash, nothing rebuilt; `--percent N` rolls it out to a share first, `--dry-run` only lists), and `garage rollback <screen> --env <env>` goes back to an earlier version. Environments are listed in `garage.config.json` under `environments`.

## 0.4.2

### Patch Changes

- @garage/screen-schema@0.2.2

## 0.4.1

### Patch Changes

- `coreIds()` lists the core components' ids, for a server that sends them as the list an app contains. `garage-team-components` reads each team package's `ids.json` and writes the full ids to `types.ts`.
  - @garage/screen-schema@0.2.1

## 0.4.0

### Minor Changes

- Apps can say which components they contain: `registeredIds()` lists them by full id (`core.Card.v1`, `vehicles.VinCard.v1`), and a screen may spell a component's name any way (`vehicles.VinCard` or `vehicles.VinCard.v1`). `registerComponent` refuses a name that is not a component name. The screen checker knows the components teams own from `@garage/contracts`. `hasFromList` turns the list an app sends into the answer to "does it have this component".

### Patch Changes

- Updated dependencies [170b94b]
  - @garage/screen-schema@0.2.0

## 0.3.2

### Patch Changes

- Team components reach only the apps that have them. `specFor` takes the app's list of team components (from `ctx.teamComponents`) and sends the fallback to an app built without one. A team component that is sent keeps a fallback made of core components, so an app that lacks it after all draws that instead of nothing. `garage-team-components` also writes `types.ts`, the list of team component types the app was built with, for the app to send.
- Updated dependencies
  - @garage/screen-schema@0.1.1

## 0.3.1

### Patch Changes

- `garage publish` checks the schema before writing anything, then writes the schema and module files, then checks every screen against the graph and writes all of them or none. `check` and `publish` send the repo's own module files and components with each screen check, so a screen may use a flag or component the same change adds.

## 0.3.0

### Minor Changes

- `garage publish` checks everything against the platform before it writes anything, so a publish is never half done. `garage check --remote` checks screens against the graph as it would be with this repo's schema, so a screen may use a field the same change adds.

## 0.2.1

### Patch Changes

- `garage-team-components` finds the team packages in a folder above the app, as in a workspace.

## 0.2.0

### Minor Changes

- `garage publish` and `garage check --remote` send the schema to the subgraph registry (GARAGE_GRAPH_URL), and check it before publishing. New command `garage-team-components` registers the components teams publish as @garage-teams/\* packages.
