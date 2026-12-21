# Decision trees

## Does this need a deploy?

| What changed | What ships |
| --- | --- |
| Order, wording, adding or removing existing components; a field already in the graph; a button | A screen release. **No deploy** |
| Which modules an app shows | The app profile |
| A flag | Switch it |
| A new field or change in the graph | Deploy your subgraph. The apps are not touched |
| A business rule or stored data | Deploy your service |
| A core component | An app release: website deploy, phone build |
| A team's own component | A contract, then an app release; until then older apps draw its fallback |
| A date or number format | The screen service (it formats), no app release |

## Component or prop?

- **A new kind of thing:** a new component with a fallback an older app can draw.
- **A new option:** a new optional prop. Never change what a prop means, and never add an allowed value to one: an older app would drop the element.
- **A breaking change:** a new major version (`.v2`), drawn alongside `.v1` until no supported app lacks it.

## Where does it live?

| It is | Put it in |
| --- | --- |
| What a person sees and does | A screen |
| Which data a page needs | The screen's query |
| A sentence made of several fields | A field in your subgraph |
| A rule, a permission, a stored fact | Your service, with the permission also checked in the graph |
| Something every team needs | A core component or package |
| Something only your team needs | Your own component, under `src/domains/<team>/` |

## A screen has another team's data

Ask for their field in your query. Never call their service. If it can fail, your page still shows, and that part says so. Mark it `essential` only if the page would mislead without it.
