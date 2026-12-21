# Technical flows, with requests and responses

The answers here were captured from a running stack and shortened with `…`.

## 1. Sign in

```
POST http://127.0.0.1:5430/token
{ "person": "dana" }
→ { "token": "eyJ…" }
```

The token carries who the person is:

```json
{ "sub": "dana", "name": "Dana", "tenant": "northside", "role": "manager",
  "permissions": ["vehicles:read", "vehicles:write", "drivers:read", "…"],
  "iss": "garage-identity", "aud": "garage" }
```

The website keeps it in a cookie the page cannot read; the phone keeps it in secure storage.

## 2. Open a page

The website's server (and the phone) asks the gateway:

```graphql
query Screen($id: ID!, $params: JSON, $ctx: ClientContext!) {
  screen(id: $id, params: $params, ctx: $ctx) { id version variant title params layout maxAgeSec info }
}
```

```json
{ "id": "vehicles.detail", "params": { "id": "v1" },
  "ctx": { "app": "garage-web", "platform": "web", "rendererVersion": "1.1.0",
           "locale": "en-US", "timeZone": "UTC",
           "components": ["core.Stack.v1", "core.Stat.v1", "vehicles.VinCard.v1", "…"] } }
```

The screen service then:

1. finds the module in the app's profile and checks the person's permission;
2. picks the version (role layout, rollout, live, or an older one the app can draw);
3. removes what this person may not see, and swaps in fallbacks for components the app lacks;
4. runs the screen's stored query back through the gateway with the person's token;
5. puts each value where it is used, formatted, and marks what could not be loaded.

The answer:

```json
{ "id": "vehicles.detail", "version": 1, "variant": "manager", "params": { "id": "v1" },
  "info": { "hash": "sha256:2b08…", "minRenderer": "1.0.0", "ms": 474, "queryMs": 431, "rollout": false, "requestId": "ba97…" },
  "layout": {
    "root": "page",
    "state": { "form": { "id": "v1", "expectedVersion": 1 } },
    "elements": {
      "head":     { "type": "Heading", "props": { "text": "2013 Ford F-150", "subtitle": "1FTFW1ET5DFC10312" } },
      "vin":      { "type": "vehicles.VinCard",
                    "props": { "vin": "1FTFW1ET5DFC10312", "make": "Ford", "model": "F-150", "year": 2013 },
                    "fallback": { "type": "Text", "props": { "text": "Update the app to see this vehicle's card.", "tone": "muted" } } },
      "odometer": { "type": "Stat", "props": { "label": "Odometer", "value": "98,210 mi" } },
      "recalls":  { "type": "DataList", "props": { "title": "Safety recalls", "primary": "title",
                    "secondary": { "field": "reportedOn" },
                    "rows": [ { "id": "19V075000", "title": "Power train › …", "reportedOn": "Feb 11, 2019" }, "…" ] } },
      "service":  { "type": "Link", "props": { "label": "Ask for service", "screen": "upkeep.request", "params": { "vehicleId": "v1" } } },
      "release":  { "type": "Form", "props": { "submitLabel": "Take the driver out" },
                    "on": { "submit": { "action": "submit", "params": { "name": "release" } } } }
    } } }
```

No raw data travels beside it: the values are in the layout.

### When a part fails

```json
"recalls": { "type": "DataList", "props": { "title": "Safety recalls", "rows": null }, "unavailable": { "rows": "UNAVAILABLE" } }
```

If that element were `essential`, the answer would instead be an error with code `UNAVAILABLE` (or `FORBIDDEN`), and no screen.

## 3. The menu

```graphql
query Nav($ctx: ClientContext!) { navigation(ctx: $ctx) { start items { label screen } } me { sub name tenant role permissions } }
```

```json
{ "navigation": { "start": "vehicles.list",
    "items": [ { "label": "Vehicles", "screen": "vehicles.list" }, { "label": "Drivers", "screen": "drivers.list" }, "…" ] } }
```

## 4. Press a button that saves

```graphql
mutation Run($input: RunActionInput!, $ctx: ClientContext!) {
  runAction(input: $input, ctx: $ctx) { ok message fieldProblems { field message } navigate { screen params } refresh }
}
```

```json
{ "input": { "screen": "vehicles.add", "version": 1, "action": "add",
             "input": { "vin": "abc", "odometer": 1 }, "key": "7c1e8a52-…" } }
```

The key also goes as the `idempotency-key` header, so a double press saves once.

```json
{ "ok": false, "message": "Fix the problems below.",
  "fieldProblems": [ { "field": "vin", "message": "A VIN is 17 letters and numbers, without I, O or Q." } ],
  "navigate": null, "refresh": false }
```

The mutation is stored in the released screen. The app never holds one.

## 5. Move around in the page

A filter or "Next page" asks for `screen` again with new `params`; values typed in the form stay.

## 6. A release

CI signs in as the team and releases the file (this is what `garage publish --env dev` does):

```
POST http://127.0.0.1:5410/registry/releases
Authorization: Bearer <team token>
{ "file": { …screen file… }, "provenance": { "repo": "garage-sdui/domain-vehicles", "commit": "abc1234", "pr": 7 } }
→ { "result": "same", "key": "vehicles.help", "version": 1, "hash": "sha256:65e2…" }
```

The same file twice changes nothing (`same`). A new one is `created` and live.

`GET /registry/live?module=vehicles` lists what is live, which is what `garage diff` compares:

```json
{ "env": "dev", "screens": [ { "key": "vehicles.add", "version": 1, "hash": "sha256:c77a…" }, "…" ] }
```

## 7. Report something the app could not draw

```graphql
mutation Report($input: ClientErrorInput!, $ctx: ClientContext!) { reportClientError(input: $input, ctx: $ctx) }
```

It is logged with the team that owns the screen (at most 30 reports a minute for one person).
