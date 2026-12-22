# How a team joins

A new team gets a repo that works on the first day, and adds pages and fields from there. Joining is
mostly self-service. These are the steps, and the two that are not.

## 1. Make the repo (self-service)

```
npm create garage-domain@latest tolls --registry=http://localhost:4873             # a Node subgraph and service
npm create garage-domain@latest tolls --registry=http://localhost:4873 -- --spring  # a Java service that is itself the subgraph
```

Run it from the folder that holds the other `domain-` folders, with the stack running. The scaffolder is in the stack's
own package registry, not on the public one, so without `--registry` the answer is `404 Not Found`.

You get `domain-tolls/` with one module, one screen (`tolls.home`), a schema, a service with tests, a
Dockerfile, a `deploy/compose.yml`, a CI file and an `AGENTS.md` that says how to work in it. The name is
filled in everywhere, and the ports are the next free ones next to the other domain repos.

The graph gets a made-up type and query named after the team, `TollsItem` and `tollsItems`. Replace them with what the team
owns, and keep starting names with the team's: a name in the graph belongs to one team, and a second one that uses it is
refused. [Create an API or a service](create-a-service.html#s3) goes through a whole example.

```
cd domain-tolls
npm install
npm run check        # types, the screen, the module file, who imports whom
npm test             # the service, and its contract
```

## 2. Run it with everything else (self-service)

Put the folder next to the other repos, then, from `stack`:

```
node scripts/stack.mjs build domain-tolls
node scripts/stack.mjs up
```

This works on a stack that is already running, and keeps your data. The new team's permissions restart the sign-in
stand-in, so anyone who was signed in signs in again.

Nothing in any other repo changes. The stack finds `deploy/compose.yml`, and the `tolls-publish` job sends:

- the schema to the **subgraph registry**, which checks that it joins the graph, only adds, and breaks no screen that can still be shown;
- the module file, the components list and the screens to the **screen service**.

From then on `node scripts/stack.mjs refresh domain-tolls` rebuilds and replaces just this team's containers.

## 3. What a team cannot do alone

| Step | Who | Why | How |
|---|---|---|---|
| Say what people may do in the team's area (`tolls:read`) | Identity | A real identity provider decides this. Locally the stack passes `deploy/permissions.json` to the stand-in, so it needs no one | In production: ask the identity team to add the permission to a role |
| Turn the module on in an app (web, phone) | Platform | An app profile lists the modules the app has. A team cannot put itself in an app | The platform team adds the module to the app's profile and publishes it ([how](create-an-app-profile.html#s3)). After that the Studio's **Profiles** page can switch it on or off. No deploy |
| Draw something the apps do not have yet (a custom component) | The team | The component is code that runs in the app | The team adds a contract in the sdk and the code under `src/domains/<team>/` in the apps, which it owns there (see below) |

A team whose pages use only the platform's own components (headings, tables, forms, pagers…) touches
no app repo at all. That is the usual case.

## 4. Custom components

Use the core components first: most pages need nothing else. When a page needs one that does not exist, three
things make it, and none needs another team's review:

1. **A contract** in the sdk: `contracts/<team>/<Name>.v1.json` says which props it takes, an example, and the
   fallback an app without it draws (core components only). The contract's team owns its folder through
   `CODEOWNERS`. Within a version a contract may only add optional props; anything else is `<Name>.v2`, and
   both versions are drawn until no supported app lacks the new one. `pnpm contracts:gen` writes the core
   contracts; the check in `@garage/contracts` refuses a change that breaks a screen already written.
2. **The code** in the web and phone apps: `src/domains/<team>/<Name>.tsx`, owned by the team through `CODEOWNERS`.
   A team folder may import the platform's packages and its own files only (`npm run check:domains`). The props
   type comes from the contract (`@garage/contracts/props`). `npm run domains:index` registers the component
   as `<team>.<Name>` and lists its id for server code. `npm run storybook` shows it without the whole stack
   (`src/domains/<team>/<Name>.stories.tsx`). The same command checks the size of the folder: gzipped, with
   react and the platform's packages left out, it must stay within `domains.budget.json` (20 KB for a team unless
   the file says more; the platform team reviews that file, so raising it is a conversation, not a side effect).
   A picture of every story is kept in the `stack` repo, so a change to how a component looks shows as a changed
   picture to approve.
3. **A screen** that names it: `"type": "vehicles.VinCard"`. The checker knows it from the contract, so a screen
   that names a component nobody has a contract for, or passes it a prop it does not take, is refused.

An app says which components it contains: every request carries `ctx.components`, the ids of all of core and of
the team components the build holds (`registeredIds()` in the browser; `src/componentIds.ts` for server code,
which a test keeps equal to it). The screen service sends the fallback for any component missing from that list,
and a team component it does send carries a core fallback too, in case the app lacks it after all. The list is
required.

An app is sent a finished screen. A screen file says where each value comes from
(`{ "$state": "/vehicle/name" }`); the screen service puts the value there, in words for the person's locale (a
`format` becomes "42,000 mi"), leaves out what does not show, and says on the element that needed it when
something could not be loaded. Only what a person types (`$bindState`, and anything read from the form) is left
for the app. A new format or date style is therefore a server change. Teams write screen files as before.

A fallback keeps a page drawable, but for some elements a stand-in is worse than no page: a price, a consent
box, a pay button. A screen marks such an element `"essential": true`. An app that cannot draw that element
itself (its renderer is too old, or it lacks the component) is not given that version: during a rollout it gets
the live version, otherwise the newest older version that fits, and if none does it is told to update. A role's
variant that needs it gives way to the default layout. It covers the data as well: if a value an essential element
shows could not be loaded, the page is not shown at all, and says it is not available (or that the person may
not open it), instead of showing without it. The flag needs `@garage/cli` 0.8.2 or later to pass
`garage check`.

The Studio holds no team's component code: it shows a team component as its fallback and lists the contracts
under Components. Open the website with `?preview=<space>` to see the real one.

## 5. Day-two changes

- **A new field**: add it to `graph/schema.graphql`, run `npx garage check --remote` (against a running graph), publish. The registry refuses a change that removes a field (mark it `@deprecated` first) or that breaks a live screen version, and names the screen.
- **A new page**: `npm run page:new -- parts.history --kind list --field items --columns name`, then `npm run check` and publish.
- **A team leaves a subgraph down**: the gateway answers the page with the fields of the other teams and an error for that team's fields. One team's outage does not take the page down.

## 6. Environments: release, promote, roll back

A team's screens reach people in steps, and no step rebuilds anything.

1. **Merge.** A merge to `main` runs `release.yml`, which runs `garage publish --env dev`. The screens are
   checked against dev's graph and made live there, and each version records the repository, commit and pull
   request it came from.
2. **Promote.** `promote.yml` (started by hand from the Actions tab) runs `garage promote --from dev --to staging`,
   then `--from staging --to prod`. It copies the live screens with their hashes: what was tested is what goes
   on, and the target refuses a file whose hash is not the one it was told to expect. `--percent 10` sends it to
   a tenth of people first. The GitHub environment named after the target holds the approval: put the team's
   reviewers on `staging` and `prod` there.
3. **Roll back.** `garage rollback vehicles.detail --env prod` moves the live pointer to the version before, in
   seconds. A retired version cannot be rolled back to.

`garage diff --from dev --to prod` shows what differs. Production takes releases, promotions and rollbacks only:
a screen cannot be created or saved there by hand, and Studio does not write to it.

The addresses of the environments are in `garage.config.json` under `environments` (these are the local ones);
in CI they come from the variables `GARAGE_ENV_DEV_URL`, `GARAGE_ENV_STAGING_URL` and `GARAGE_ENV_PROD_URL`
(and `GARAGE_ENV_<NAME>_IDENTITY_URL` where an environment signs in elsewhere).

To try it on this computer: `node scripts/stack.mjs up --envs` starts a staging and a production screen
service (ports 5411 and 5412, their own tables), then, from a domain repo,
`npx garage promote --from dev --to staging --dry-run`. `tests/environments.test.mjs` does the whole round.

## A different language for the backend

`--spring` makes the service a Spring Boot application that answers the gateway's GraphQL directly: no Express layer, one container, one fewer hop. See [A Spring Boot subgraph](spring-subgraph.md).
