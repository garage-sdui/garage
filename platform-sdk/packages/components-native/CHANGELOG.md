# @garage/components-native

## 0.3.3

### Patch Changes

- Renderer 1.2.0. A screen can ask its questions in steps (`Steps`, `Step`, `Review`), let a person pick a place on a map (`MapPicker`), show a sum of what is typed (`Calculated`) and a line about what was picked (`PickedText`). A screen file can hold `lookups`: named questions a component asks while the page is open. An action can send only some fields (`pick`, `as`), a form's first value can have another to fall back on (`or`), and fields can say what to say when they are empty (`required`). On the phone, a number box keeps its decimal point while it is typed.
- Updated dependencies
  - @garage/contracts@0.2.4
  - @garage/screen-schema@0.6.1
  - @garage/renderer@0.2.3

## 0.3.2

### Patch Changes

- Updated dependencies [8eface9]
  - @garage/screen-schema@0.6.0
  - @garage/renderer@0.2.2

## 0.3.1

### Patch Changes

- Updated dependencies [00fc23f]
  - @garage/screen-schema@0.5.1
  - @garage/renderer@0.2.1

## 0.3.0

### Minor Changes

- 2fcd9df: The server fills a screen in. `finishLayout` puts each value into the prop that reads it, in words for the person's locale, takes out what does not show, and names what could not be loaded on the element that needed it. It also names every essential element whose data failed. An app is sent a layout with no raw data beside it: only what a person types is still a binding.

  `ScreenAnswer` has no `data` or `problems`, `ScreenView` takes no `me`, and `initialState` takes only the layout. `problemFor` and `keepOnly` are gone.

### Patch Changes

- Updated dependencies [2fcd9df]
  - @garage/screen-schema@0.5.0
  - @garage/renderer@0.2.0

## 0.2.5

### Patch Changes

- Updated dependencies [a17f141]
  - @garage/screen-schema@0.4.0
  - @garage/renderer@0.1.7

## 0.2.4

### Patch Changes

- Updated dependencies
  - @garage/contracts@0.2.3
  - @garage/screen-schema@0.3.1
  - @garage/renderer@0.1.6

## 0.2.3

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.3.0
  - @garage/renderer@0.1.5

## 0.2.2

### Patch Changes

- Updated dependencies
  - @garage/contracts@0.2.2
  - @garage/screen-schema@0.2.2
  - @garage/renderer@0.1.4

## 0.2.1

### Patch Changes

- Updated dependencies
  - @garage/contracts@0.2.1
  - @garage/screen-schema@0.2.1
  - @garage/renderer@0.1.3

## 0.2.0

### Minor Changes

- Apps can say which components they contain: `registeredIds()` lists them by full id (`core.Card.v1`, `vehicles.VinCard.v1`), and a screen may spell a component's name any way (`vehicles.VinCard` or `vehicles.VinCard.v1`). `registerComponent` refuses a name that is not a component name. The screen checker knows the components teams own from `@garage/contracts`. `hasFromList` turns the list an app sends into the answer to "does it have this component".

### Patch Changes

- Updated dependencies [170b94b]
  - @garage/contracts@0.2.0
  - @garage/screen-schema@0.2.0
  - @garage/renderer@0.1.2

## 0.1.1

### Patch Changes

- Updated dependencies
  - @garage/screen-schema@0.1.1
  - @garage/renderer@0.1.1
