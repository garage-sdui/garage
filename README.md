# Server-driven UI proof of concept

The screens of a website and a phone app are stored as data. Teams own their screens, their part of one GraphQL graph and their backend. The platform owns how a screen is stored, checked, delivered and drawn. A page can change without releasing either app.

The example is a small business keeping track of its vehicles, drivers and upkeep, with made-up people.

## Architecture

```mermaid
flowchart LR
  web["Website<br/>Next.js :5200"] --> gw
  phone["Phone app<br/>Expo :5250"] --> gw
  studio["Studio :5300"] --> screens
  gw["Gateway :5400<br/>token, limits"] --> router["Apollo Router"]
  router --> screens["Screen service :5410"]
  router --> vehicles["Vehicles<br/>Spring Boot"]
  router --> upkeep["Upkeep<br/>Node"]
  router --> parts["Parts<br/>Node"]
  router --> fuel["Fuel<br/>Node"]
  fuel -. "stations" .-> osm["OpenStreetMap"]
  screens -. "the screen's own query" .-> gw
  screens --> reg[("Screen registry<br/>DynamoDB")]
  gw -. "joined schema" .-> sub["Subgraph registry :5405"]
```

### Opening a page

1. The app asks the gateway for a screen by id, and says which components it contains.
2. The screen service picks the version this person gets and removes what they may not see.
3. It runs the screen's stored GraphQL query back through the gateway, which splits it across the teams.
4. It puts each value into the layout, formatted for the person's locale, and returns a finished screen.
5. The app draws it with its own components.

### Main ideas

| Idea | What it means |
| --- | --- |
| Screens are files | JSON with a layout, a query and actions, reviewed by pull request |
| Releases | dev, staging, production, with promote, percentage rollout and rollback; preview spaces for a branch |
| Federation | Each team serves its own subgraph; the graph may only grow |
| Components | Core ones from the platform; a team's own live in the apps under `src/domains/<team>/`, described by a contract |
| Missing components | The server sends a fallback; an `essential` part is never replaced |
| Failed data | The part says it is not available; if it is `essential`, the page is not shown |

## Folders

| Folder | What it holds |
| --- | --- |
| `platform-sdk` | Shared packages: screen schema, contracts, renderer, components, registry, the `garage` command, the team scaffolder |
| `graph` | Gateway, Apollo Router, subgraph registry, sign-in stand-in, feature flags |
| `screens` | Screen service and Studio |
| `web` | Next.js app |
| `mobile` | Expo app |
| `domain-vehicles` | Vehicles team: a Spring Boot service that is itself the subgraph, and its screens |
| `domain-upkeep` | Upkeep team: Node subgraph and service, screens |
| `domain-parts` | A team made with the scaffolder |
| `domain-fuel` | Fuel team: fill-ups with their own database, stations from OpenStreetMap, and a page written by hand in `web` with a map and steps |
| `stack` | Runs everything on one computer, tests across folders, documents |

## Run it

### What you need

- Docker Desktop (or Colima), with at least 8 GB of memory for Docker
- Node 24 or newer, and Git
- Java is not needed: the images build it

No Docker engine, or no administrator rights? Skip to [Run it without Docker](#run-it-without-docker): it needs Node 24 (nvm), a JDK 21 and Maven (sdkman) instead.

Check them:

```
docker info
node --version
git --version
```

### Start

```
cd stack
node scripts/stack.mjs build
node scripts/stack.mjs up
```

`build` first checks, in a few seconds, that Docker is running, that the places it downloads from can be reached and that the certificate is right (`node scripts/stack.mjs check` runs this on its own). It then publishes the shared packages to a local npm registry and builds the images. The first time takes several minutes (longer on a slow network). `up` waits until everything is healthy.

Open <http://127.0.0.1:5200> and sign in as **Dana**. Use `127.0.0.1`, not `localhost`.

| What | Address |
| --- | --- |
| Website | http://127.0.0.1:5200 |
| Studio | http://127.0.0.1:5300 |
| Phone app in a browser | http://127.0.0.1:5250 |
| Gateway | http://127.0.0.1:5400/graphql |
| Traces | http://127.0.0.1:16686 |
| GraphQL playground | http://127.0.0.1:5460 |

| Person | Is |
| --- | --- |
| Dana | Manager at Northside: sees everything there |
| Lee | Driver at Northside: no costs or license numbers |
| Priya | Manager at Harbor: sees nothing of Northside |
| Sam, Vera, Uma | Platform, vehicles team, upkeep team (Studio) |

### Run it without Docker

For a computer with no Docker engine and no administrator rights. Node comes from `nvm`, Java and Maven from `sdkman`; everything else comes from the npm and Maven registries. The Docker commands above are not affected.

```
nvm install 24 && nvm use 24
sdk list java                    # pick a version that starts with 21 and ends in -tem
sdk install java <that version>
sdk install maven
```

In `stack`:

```
node local/run.mjs check         # the tools and the download addresses
node local/run.mjs build         # install and build everything (several minutes)
node local/run.mjs up            # start it, and stay; Ctrl+C stops it all
node local/run.mjs reset         # delete the data
```

The addresses are the same as under Docker. Stop the Docker stack first if both are on one computer: they use the same ports.

What differs:

| Under Docker | Without it |
| --- | --- |
| Apollo Router | A router in Node (`local/router.mjs`) that follows the same supergraph |
| DynamoDB | Screens and schemas are kept in files; vehicles and upkeep keep their data in memory, so it is gone after a stop |
| Jaeger traces | None. Each service writes a log in `stack/.generated/local/logs` |
| Live changes (`dev`) | None: build again, then `up` |
| Staging and production screens (`--envs`) | Not started |

Every server listens on this computer only, as under Docker.

### GraphQL playground

Read the schema and try queries. `node scripts/stack.mjs up` starts it with the rest (the first time it installs the packages the page needs, in `stack/local`), and so does `node local/run.mjs up` without Docker.

Open http://127.0.0.1:5460, choose a person, and run a query. The product keeps introspection off; this page answers the schema questions itself from the registry’s public schema.

The button “What each subgraph exposes” opens a list by subgraph: the reads and changes it adds, the types it writes, and which fields it takes from another subgraph. It is read from the registry (`/registry/graph`) as Sam, read only.

### Everyday commands (in `stack`)

```
node scripts/stack.mjs up --envs         # also staging and production screen services
node scripts/stack.mjs dev               # live changes
node scripts/stack.mjs dev web --logs    # live changes, with the logs of what is watched in the same terminal
node scripts/stack.mjs refresh web       # rebuild one folder and replace its containers
node scripts/stack.mjs status
node scripts/stack.mjs logs web
node scripts/stack.mjs down              # stop; data stays
node scripts/stack.mjs reset             # stop and delete the data
```

### Tests

```
npm test                                 # API tests of the running stack
```

The environment tests need `up --envs` and `node scripts/stack.mjs install domain-vehicles`; without them they are skipped. Browser tests:

```
cd tests
npm install
npx playwright install chromium
npx playwright test
```

Component stories need Storybook built first (`node scripts/stack.mjs install web`, then `npm run build-storybook` in `web`). Story pictures are kept per operating system: on a new one they are skipped until you write them with `npx playwright test stories --update-snapshots`.

### The phone app in a simulator

```
node scripts/stack.mjs install mobile     # in stack, after build
cd ../mobile
npm run ios:local
```

It has not been tried on a simulator or a phone.

## When something goes wrong

| Problem | What to do |
| --- | --- |
| A port is in use | Stop what uses it; the ports are listed above |
| A build stops while downloading | Run `build` again |
| `SELF_SIGNED_CERT_IN_CHAIN` or other certificate errors | Your network inspects HTTPS. See below |
| The public npm registry is blocked | Point the `uplinks` address in `stack/infra/verdaccio.yaml` at your registry |
| Docker runs out of memory or disk | Give Docker more; remove unused images and build cache |
| The first pages are slow or time out | Try once more; services warm up |
| No network to the public vehicle APIs | `NHTSA_OFFLINE=1 node scripts/stack.mjs up` uses recorded answers |

### A network that inspects HTTPS

A company network may re-sign every HTTPS connection with its own root certificate, which containers do not know. On a Mac there is usually nothing to do: `build` takes the certificates installed in the System keychain and says how many it found. Otherwise, or if that is not enough, put the certificate in a PEM file and name it before building:

```
security find-certificate -a -p /Library/Keychains/System.keychain > "$HOME/corp-ca.pem"
export NODE_EXTRA_CA_CERTS="$HOME/corp-ca.pem"
node scripts/stack.mjs build
```

The certificate goes into the images and the local npm registry; nothing is committed. `GARAGE_NO_SYSTEM_CA=1` leaves the keychain alone.

## Kept as one repository

- The `.github` workflows and `CODEOWNERS` files sit inside the folders, so GitHub ignores them there. Move them to the top and give each a path filter before relying on them.
- The Studio commits its changes to a copy of the team folder under `stack/.generated/repos`.

## More

All documents are listed in [stack/docs/README.md](stack/docs/README.md). Open the `.html` ones in a browser. Good places to start:

| To | Open |
| --- | --- |
| Understand it in four minutes | The video [One page, end to end](stack/docs/videos/1-one-page.mp4), one of five |
| Get answers to common questions | `stack/docs/questions.html` |
| See a page written by hand: a map and a step-by-step form | Sign in as Dana, open **Log fuel**; how it is made: `stack/docs/create-a-native-page.html` |
| Add a page, an API, a service, a module or an app | `stack/docs/create.html` |
| Understand the graph | `stack/docs/federation.html` |
| See why it is built this way, and what large scale needs | `stack/docs/decisions.html`, `stack/docs/large-scale.html` |
| Show it to a team | `stack/docs/demo.html` and the three [slide decks](stack/docs/slides) |
| Learn the ideas from courses and talks | [Learning links](stack/docs/learning-links.md) |
