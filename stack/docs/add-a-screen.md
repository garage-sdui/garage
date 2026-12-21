# Add a screen

A screen is a JSON file in your team repo: a title, who may open it, its params, the query that fills it, its actions, and a layout of components.

```
npm run page:new -- upkeep.history --kind list --field serviceRequests --columns title,status --permission upkeep:read --nav History
npm run check
```

In the Studio, **New screen** does the same and opens a pull request. The full walk is in [create a new layout](new-layout-end-to-end.md).

## By hand

```json
{
  "id": "vehicles.detail",
  "title": "Vehicle",
  "permission": "vehicles:read",
  "params": { "id": { "type": "id", "required": true } },
  "query": "query ($id: ID!) { vehicle(id: $id) { name odometer } }",
  "layout": {
    "root": "page",
    "elements": {
      "page": { "type": "Stack", "props": {}, "children": ["name", "miles"] },
      "name": { "type": "Heading", "props": { "text": { "$state": "/vehicle/name" } } },
      "miles": { "type": "Stat", "props": { "label": "Odometer", "value": { "$state": "/vehicle/odometer" }, "format": "distance" } }
    }
  }
}
```

List it in `module.json` (`screens`, and `nav` for a menu entry).

## Good to know

- **Values are filled in by the server.** `format` (`number`, `money`, `distance`, `date`, `dateTime`, `yesNo`) turns a raw value into words for the person's locale. A sentence made of several fields is a field in your subgraph.
- **Essential parts.** `"essential": true` on an element means the page is worthless or misleading without it: if its data cannot be loaded, the page is not shown; if the app lacks its component, the person gets an older version or "Update the app". Mark the element that shows the value, not a box around it (the check refuses that). Use it rarely. It needs `@garage/cli` 0.8.2 or later.
- **Permissions, flags, visibility.** `requires` on an element removes it, and its values, for people without the permission. `flag` removes it while the flag is off. `visible` is for looks only.
- **Params.** `"params": { "id": { "type": "id", "required": true, "example": "v1" } }`. The example is what the Studio shows in its Params box.
- **Variants.** `vehicles.detail~manager.json` with `"variant": "manager"` is served to people whose role is `manager`.
- **Actions.** `"on": { "submit": { "action": "submit", "params": { "name": "add" } } }` runs `actions.add`: `{ "mutation": "...", "permission": "...", "then": { "navigate": { "screen": "...", "params": { "id": { "$result": "vehicle.id" } } } } }`. A mutation returns `problems { field message }`, which show under the fields. `"offline": true` marks one that is safe to send later from a phone.
- **Ask the graph first.** An action may carry a `check`: a query run as the person before the mutation; when it comes back empty, the action is refused with your message under the field.
- **A form that must not overwrite** starts a hidden value from the data: `"state": { "form": { "expectedVersion": { "$state": "/vehicle/version" } } }`, and the mutation takes `expectedVersion`.
- **Checks.** `npm run check` works without the stack. `npx garage check --remote` also checks queries against the live graph, and a release always does.
