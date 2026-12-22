# @garage/contracts

## 0.2.3

### Patch Changes

- A release of content that an older version holds can now be rolled out to a share (and the same share again changes nothing), and content only a retired version holds is refused with that version named. Production refuses to delete a screen. A change inside a contract version is checked against the last released set (`contracts/released.json`, written by `pnpm contracts:release`). A module's `repo` cannot name a parent folder. A preview space made in a pull request run is named for the repository too (`domain-vehicles-pr-3`).

## 0.2.2

### Patch Changes

- The contracts are held in a JavaScript module instead of read from a file, so a browser bundle (the web app, Studio) can include them.

## 0.2.1

### Patch Changes

- `coreIds()` lists the core components' ids, for a server that sends them as the list an app contains. `garage-team-components` reads each team package's `ids.json` and writes the full ids to `types.ts`.

## 0.2.0

### Minor Changes

- 170b94b: Component contracts: one JSON file for each component version (`core.Card.v1`, `vehicles.VinCard.v1`) in `platform-sdk/contracts`, with name forms (`canonicalType`), a check that a change only adds, and generated props types. The core contracts are generated from the Zod definitions.
