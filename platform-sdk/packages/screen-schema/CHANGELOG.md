# @garage/screen-schema

## 0.6.1

### Patch Changes

- Renderer 1.2.0. A screen can ask its questions in steps (`Steps`, `Step`, `Review`), let a person pick a place on a map (`MapPicker`), show a sum of what is typed (`Calculated`) and a line about what was picked (`PickedText`). A screen file can hold `lookups`: named questions a component asks while the page is open. An action can send only some fields (`pick`, `as`), a form's first value can have another to fall back on (`or`), and fields can say what to say when they are empty (`required`). On the phone, a number box keeps its decimal point while it is typed.
- Updated dependencies
  - @garage/contracts@0.2.4

## 0.6.0

### Minor Changes

- 8eface9: Code kept for earlier versions of this project is gone. `hasFromList` takes the list every app sends; `specFor` and `missingEssential` need it. Components come from contracts only (no team-published lists). The registry no longer seeds from files. `garage publish` releases every screen (`--live` and `--rollout` are gone; use `promote --percent` or `rollout`).

## 0.5.1

### Patch Changes

- 00fc23f: `essential` is refused on an element that has children: only an element's own values are checked.

## 0.5.0

### Minor Changes

- 2fcd9df: The server fills a screen in. `finishLayout` puts each value into the prop that reads it, in words for the person's locale, takes out what does not show, and names what could not be loaded on the element that needed it. It also names every essential element whose data failed. An app is sent a layout with no raw data beside it: only what a person types is still a binding.

  `ScreenAnswer` has no `data` or `problems`, `ScreenView` takes no `me`, and `initialState` takes only the layout. `problemFor` and `keepOnly` are gone.

## 0.4.0

### Minor Changes

- a17f141: A screen element may be marked `essential`: an app that cannot draw it itself (its renderer is too old, or it lacks the component) does not get the screen, and its fallback does not count. New `missingEssential`. `minRendererFor` asks for the renderer that draws an essential element itself.

  New `sha256Hex`, `persistedExtension` and `sendPersisted`: an app sends a query by its hash, and again with its text only when the gateway has not seen it.

## 0.3.1

### Patch Changes

- A release of content that an older version holds can now be rolled out to a share (and the same share again changes nothing), and content only a retired version holds is refused with that version named. Production refuses to delete a screen. A change inside a contract version is checked against the last released set (`contracts/released.json`, written by `pnpm contracts:release`). A module's `repo` cannot name a parent folder. A preview space made in a pull request run is named for the repository too (`domain-vehicles-pr-3`).
- Updated dependencies
  - @garage/contracts@0.2.3

## 0.3.0

### Minor Changes

- A module file names the repository its screens are in (`repo`, and `screensDir` if it is not `screens`), so Studio knows where to open a pull request. `garage rollout <screen> --env <env> --percent N` sends what is rolling out to more people (100 is everyone), and `--stop` stops it.

## 0.2.2

### Patch Changes

- Updated dependencies
  - @garage/contracts@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies
  - @garage/contracts@0.2.1

## 0.2.0

### Minor Changes

- 170b94b: Component contracts: one JSON file for each component version (`core.Card.v1`, `vehicles.VinCard.v1`) in `platform-sdk/contracts`, with name forms (`canonicalType`), a check that a change only adds, and generated props types. The core contracts are generated from the Zod definitions.

### Patch Changes

- Updated dependencies [170b94b]
  - @garage/contracts@0.2.0

## 0.1.1

### Patch Changes

- Team components reach only the apps that have them. `specFor` takes the app's list of team components (from `ctx.teamComponents`) and sends the fallback to an app built without one. A team component that is sent keeps a fallback made of core components, so an app that lacks it after all draws that instead of nothing. `garage-team-components` also writes `types.ts`, the list of team component types the app was built with, for the app to send.
