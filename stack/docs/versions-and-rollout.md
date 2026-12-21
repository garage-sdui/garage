# Versions, releases and rollout

A saved version never changes. A change makes a new one. Releasing moves a pointer; rolling back moves it back.

| What | Versioned as | Changed by | App release? |
| --- | --- | --- | --- |
| A screen | 1, 2, 3 and a hash of its content | The owning team | No |
| An app profile | 1, 2, 3 | Platform team | No |
| A component | `vehicles.VinCard.v1`; only additions within a version | Its contract's team | Yes, for new code |
| The renderer | 1.1.0 style; each component says when it first drew | Platform | Yes |
| The GraphQL schema | Only additions | The owning team | No |

A version is `draft`, `published` or `retired`. The live version cannot be retired.

## Which version does a person get?

1. Is the module on in this app's profile, for this business? If not, there is no such page.
2. May the person open it?
3. Is there a layout named for their role? Try it first, then the default.
4. Is a version rolling out, its flag on, their business included and they in the share? They get it. The share comes from the person and the screen, so it does not change between visits.
5. Otherwise the live version.
6. If their app cannot draw it (renderer too old, or missing an `essential` component), the newest older version it can. If none: "Update the app".

Parts an app lacks become their fallbacks, at most three in a row.

## Environments

`dev` is the usual stack. `node scripts/stack.mjs up --envs` adds `staging` (5411) and `prod` (5412), each with its own registry. In a team repo, `garage.config.json` names them.

| Command | Does |
| --- | --- |
| `garage publish --env dev` | Releases this commit's screens to an environment, recording repo, commit and pull request |
| `garage diff --from dev --to staging [screen]` | What differs |
| `garage promote --from staging --to prod [--percent 10] [--dry-run]` | Copies the same files, checked by hash |
| `garage rollout vehicles.detail --env prod --percent 50` / `--stop` | Widens (100 is everyone) or stops |
| `garage rollback vehicles.detail --env prod [--to 3]` | Back to an earlier version |

Production takes releases only: nothing can be created, saved, seeded or deleted there. Taking a screen down is allowed. The CI workflows that run these (`release`, `promote`, `preview`) are in each team repo and have not been run.

## Preview spaces

`garage preview --space my-change` puts this commit's screens in a space of their own. Add `?preview=my-change` to the website's address. Only a request that names the space sees them; production ignores it; it expires after seven days; only the owning team or the platform can close it (`--close`).

## Without `--env`

`garage publish` releases to the screen service the command line points at (on your computer, the stack's). It does the same steps: schema, module files, then every screen released. A share of people first is `promote --percent` or `rollout`.

## Changes at the same moment

Releasing, publishing, stopping a rollout, taking down, retiring and deleting all check that nobody changed the screen since it was read. The second is told `CONFLICT` and nothing is written.
