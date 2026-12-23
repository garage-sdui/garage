# Add a module

A module is one capability, with its own screens and data. A team repo may hold several: `domain-vehicles` holds `vehicles` and `drivers`.

```json
{
  "id": "upkeep",
  "owner": "team-upkeep",
  "screens": ["upkeep.list", "upkeep.recalls", "upkeep.request", "upkeep.booking"],
  "nav": [{ "label": "Upkeep", "screen": "upkeep.list", "permission": "upkeep:read" }],
  "subgraph": "upkeep",
  "repo": "garage-sdui/domain-upkeep",
  "flags": ["upkeep-online-booking", "upkeep-insights"]
}
```

- The id is the **namespace**: the module may release `upkeep.*` and nothing else.
- Every screen is listed; every `nav` entry names a listed screen; every flag starts with the module id.
- `repo` is where the Studio opens its pull requests, when it is set to ([the Studio](studio.md)) (`screensDir`, default `screens`, is the folder).
- List the module file in `garage.config.json` (`modules`). Several modules may share one subgraph.
- A team's identity may cover several modules (`team-vehicles` covers `vehicles` and `drivers`). Locally that is in the sign-in stub.
- To show the module in an app, the platform team adds it to the app's profile: [profiles and flags](profiles-and-flags.md).

A whole new team starts with the scaffolder: [create an API or a service](create-a-service.html#s3).
