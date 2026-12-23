# @garage/registry

## 0.5.1

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.6.1

## 0.5.0

### Minor Changes

- 8eface9: Code kept for earlier versions of this project is gone. `hasFromList` takes the list every app sends; `specFor` and `missingEssential` need it. Components come from contracts only (no team-published lists). The registry no longer seeds from files. `garage publish` releases every screen (`--live` and `--rollout` are gone; use `promote --percent` or `rollout`).

### Patch Changes

- Updated dependencies [8eface9]
  - @garage/screen-schema@0.6.0

## 0.4.2

### Patch Changes

- Updated dependencies [00fc23f]
  - @garage/screen-schema@0.5.1

## 0.4.1

### Patch Changes

- Updated dependencies [2fcd9df]
  - @garage/screen-schema@0.5.0

## 0.4.0

### Minor Changes

- 861664e: `pickVersion` takes an optional `accepts` test on the viewer. A version it refuses is passed over like one the app's renderer is too old for: the rolling version gives way to the live one, the live one to the newest older published one that fits.

## 0.3.5

### Patch Changes

- Updated dependencies [a17f141]
  - @garage/screen-schema@0.4.0

## 0.3.4

### Patch Changes

- A release of content that an older version holds can now be rolled out to a share (and the same share again changes nothing), and content only a retired version holds is refused with that version named. Production refuses to delete a screen. A change inside a contract version is checked against the last released set (`contracts/released.json`, written by `pnpm contracts:release`). A module's `repo` cannot name a parent folder. A preview space made in a pull request run is named for the repository too (`domain-vehicles-pr-3`).
- Updated dependencies
  - @garage/screen-schema@0.3.1

## 0.3.3

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.3.0

## 0.3.2

### Patch Changes

- Closing a preview space works on DynamoDB too (it asked for an empty sort-key prefix, which DynamoDB refuses).

## 0.3.1

### Patch Changes

- The word `off` is not a preview space name: the web app uses `?preview=off` to leave a preview.

## 0.3.0

### Minor Changes

- Preview spaces: `previewBackend(base, space)` is the same storage under a `PREVIEW#<space>#` prefix, every item expiring after seven days (DynamoDB time to live on `expiresAt`, and never read once expired); `dropPreview` removes a whole space at once. `PREVIEW_SPACE` is the name rule.

## 0.2.1

### Patch Changes

- @garage/screen-schema@0.2.2

## 0.2.0

### Minor Changes

- `release()` makes a screen live in an environment and records where it came from (`provenance`, or `promotedFrom` for a promotion). The same content already live changes nothing, content an older version holds makes that version live again, and a hash that does not match the file is refused. A registry made with `{ env: 'prod' }` takes releases, promotions and rollbacks only: no create, save or seed.

## 0.1.3

### Patch Changes

- @garage/screen-schema@0.2.1

## 0.1.2

### Patch Changes

- Updated dependencies [170b94b]
  - @garage/screen-schema@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.1.1
