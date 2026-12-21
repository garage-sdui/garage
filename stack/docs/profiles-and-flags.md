# Profiles and flags

## App profiles

Each app has a profile listing the modules it shows (`screens/profiles/*.json`, published to the registry, editable in the Studio by the platform team).

```json
{ "app": "garage-driver", "start": "vehicles.mine",
  "modules": [ { "id": "vehicles", "enabled": true },
               { "id": "upkeep", "enabled": true, "tenants": ["northside", "harbor"] } ] }
```

The website is `garage-web`; the phone app is `garage-driver`.

- Pilot with one customer: list their business in `tenants`.
- Keep the phone app small: list fewer modules.
- Pause a module: `enabled: false`. Its pages and menu entries disappear on the next request.
- A profile decides what an app **shows**, not what a person may **do**. Subgraphs and services check permissions every time.

## Flags

A flag is off until someone turns it on. Teams list theirs in `module.json`; they start with the module id. The flag page (<http://127.0.0.1:5420>) reads the list from the published module files. A team switches only its own flags; the platform team switches all.

| Where a flag is used | While off |
| --- | --- |
| On a profile's module entry | The module is gone from that app |
| On a rollout | Nobody gets that version |
| On a screen | "There is no screen" for everyone |
| On an element | The server removes that part, and its values |

The screen service asks OpenFeature over OFREP, so another flag provider can replace the stand-in. If it does not answer, the last known value is used, then off.
