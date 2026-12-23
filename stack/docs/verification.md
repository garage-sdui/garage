# What was checked, and what was not

Checked on one Windows computer with Docker Desktop, on 18 December 2026, and again after a full code review the same day (below). The stack was started with its data deleted first; the tests were run on it, the failures below were fixed, and the full API and browser suites were run again on the final state.

## Passed

| Where | What | Result |
|---|---|---|
| `platform-sdk` | build, unit tests, "every package is ready to publish" | 92 tests: sample 3, tokens 2, kit 13, schema 21, cli 11, renderer 6, registry 30, scaffolder 6 |
| `graph` | build and tests | 33 tests: gateway 15, subgraph registry 16, identity 2 |
| `screens` | build and tests; the Studio builds inside the image | 15 tests: screen service 12, Studio 3 |
| `domain-vehicles` | Java build and tests (run inside the image build), and the store against DynamoDB Local | 30 tests: rules 19, graph over HTTP 8, federation 3; plus 3 against DynamoDB Local (`DYNAMO_TEST_ENDPOINT`) |
| `domain-upkeep` | service tests against its own DynamoDB | 16 tests |
| `domain-parts` | made by the scaffolder; check and tests | 6 tests, and the scaffolded repo is what the stack ran |
| Scaffolder, Spring flavour | scaffolded into a scratch folder and built in Docker (the tests run in the build) | passed |
| `web`, `mobile` | `tsc`, `next build` and `expo export`, inside the image builds | passed |
| `stack` API tests | 60 tests through the real gateway: 30 (the original platform suite), 13 (gateway: limits, token handling, one subgraph down, a subgraph back at another address…), 17 (the new architecture) | all passed |
| `stack` browser tests | 24 in Edge: pages, flows, accessibility (axe, WCAG 2.2 AA), a phone-sized page, the phone app in a browser, and the page of the team that joined later | all passed |
| `stack dev` and `debug` | every service started from source; a saved change reached the gateway, a team service and the web page in about 3 s; a changed screen was published again; each debugger port answered (Node inspector, Java JDWP); in debug mode the API suite passed, and the browser suite once its longest test was given more time for `next dev` | passed |

The 17 architecture tests are the ones that exist because of the split:

- the registry composes the graph and the gateway and screen service read the same one;
- a check writes nothing; a schema that does not join, removes a field, uses `@override` or touches another team's part is refused;
- a new screen is checked against the graph as a team's new schema would make it, so one change can add a field and use it;
- a schema that would break a screen that can still be shown is refused, and the screen's version is named; once nothing shows it, it is accepted;
- the screen service answers the registry's question only for the platform team;
- the Spring service answers `_service` and `_entities`, takes only its own token (a person's token and another subgraph's are 401), takes the business from the token, and answers a missing permission with a code;
- a team made by the scaffolder is in the graph, shows each business its own items, and cannot touch another team's subgraph or screens.

## Code review, 18 December 2026

Two reviews of every repo, side by side: one against the repos' own rules (AGENTS.md, the docs) and common code
smells, one against the plan. What they found, and what was done:

Fixed, with a test where one could be written:

- **The gateway's query-size check could be made exponentially slow** by fragments that each spread the next one
  twice. It now stops as soon as a query passes the field limit (test: 30 doubling fragments, refused in under a second).
- **Tokens kept past their end.** The gateway kept a person's checked token for 30 s and a team's narrowed token for
  60 s whatever their expiry; now never past it (test).
- **Retiring a vehicle left its driver stuck** to it: the driver could not be given another vehicle, and the retired
  one could not be released. Retiring now takes the driver out in the same database write (tests, also against DynamoDB Local).
- **Managers and drivers searched vehicles differently**, and the driver's search lived in the graph class against
  the team's own rule. One rule, in the vehicle, used by both. `costPerMile` is shown to managers, as its comment said.
- **The upkeep and parts services trusted the subgraph completely**, against their AGENTS.md ("check permissions in
  the graph and again in the service"). The subgraphs now pass the person's permissions; the services check them,
  and someone who does not manage upkeep sees only their own requests whatever the query asks (tests). The
  vehicle's list of requests applied no such rule at all; it does now.
- **Three bookings a day could be beaten** by bookings at the same moment. A count per day is now kept in the same
  transaction as the booking (test: eight at once, three accepted). Request ids are longer and never overwrite
  another, and idempotency keys now expire (TTL is turned on).
- **The parts subgraph put a value from the person into a URL unescaped**, and the service did not bound the page
  size. Fixed in parts and in the scaffolder's template, so new teams start right (tests).
- **`garage publish` could leave half of the screens published.** It now checks the schema before writing anything,
  writes the schema and module files (they only add), then checks every screen and writes all of them or none.
  It cannot check the screens before the schema: on a fresh stack two teams' screens use each other's fields, and
  neither could ever publish (seen once, and fixed).
- **`garage check --remote` checked screens against today's graph**, so a change that adds a field and uses it
  failed. It now checks against the graph as the change would make it, with the repo's own module files and
  components (stack test).
- **CI could not have worked on GitHub:** it wrote the registry address to `~/.npmrc`, which the repo's own
  `.npmrc` overrides, and the scaffolded repos had no such step at all. The release job would also have published
  to `localhost` (`publishConfig`) and lacked the permissions to open its pull request. Fixed; jobs that need the
  company registry are skipped until the organisation sets `NPM_REGISTRY_URL`. Still not run on GitHub.
- `dev [repo…]` runs only the repos named from source; each repo has `npm run docker:dev` and `docker:debug`.
- Code owners in every repo and in the scaffolder's templates; memory limits on every service.
- Smaller ones: the scaffolder misread `--graph-port 5800 fuel`; the stack's help left out a line; a permission
  with a quote could break the stack's generated file; a trace span could be ended twice; a screen saved through
  one address was stored under the key in its body; a repeated refusal object, an alias, a misnamed parameter.
- The npm registry ran out of memory under several builds at once and restarted mid-build; it has more now.

Looked at and left, on purpose:

- `ownOrigin` and `safeNext` are the same in web and the Studio: moving them to the sdk is a package change for
  two small functions; worth it when a third app needs them.
- The flag service checks a team's namespace itself instead of using `mayPublish`: using it would add a package to
  the flag service for one line.
- Jaeger is always on (256 MB), not behind `--trace`: traces are part of what this shows.
- The first commits of `domain-upkeep`, `domain-vehicles` and `stack` do not name the Garage commit they started from.
- The registry's address is still a local one in every `.npmrc`; CI shows the swap to a company registry. Build
  times are given as rough figures, not measured.

## Found and fixed on the way

- `npm ci` read the registry address recorded in the lock file (`localhost`), which does not exist inside a build. The images set `registry=` and `replace-registry-host=always`.
- The registry's uplink was marked offline after two network failures and then refused every package for five minutes. It now tolerates failures (`max_fails`).
- The screen service read a cached copy of the graph for three seconds, so a screen that used a field published a moment before was refused. It now asks for the graph's version on every use.
- A test left a screen's newest version pointing at a field it had removed, and the Studio opens the newest. The test now puts the real screen back as the newest version.
- The disk filled while building (the Docker disk file grows and is not compacted without administrator rights), the engine stopped, and Windows wrote about 10 GB of crash dumps. Cleaned: build cache, npm and pnpm caches, the installed packages of the new repos. The dumps were left (see below).

## Not done, or not checked

- **Nothing was deployed**: not to Vercel, not to a cloud. `web/docs/vercel.md` is a plan; the build was checked.
- **Not tried on a Mac.** On GitHub (Linux), CI has run for every repo: the sdk's check (build, 92 tests, ready to
  publish) and the vehicles Java tests (33, with DynamoDB Local) passed; the jobs that need the company npm
  registry are skipped until the organisation sets `NPM_REGISTRY_URL` and `NPM_TOKEN`, so they have not run.
- **The whole-product workflow** (`e2e.yml`) is started by hand and has not run on GitHub.
- **The phone app was checked in a browser only**, not in a simulator or on a device.
- **The Java rebuild on save** (`dev domain-vehicles`) is set up but was not run: it builds the image again, and the disk was too full at the time. The VS Code debugger settings in `debugging.md` were not tried in VS Code.
- **Vehicles' Spring federation is hand-written** and covers `@key` entities; see `spring-subgraph.md` for what it does not cover.
- **The first build takes several minutes** and needs the network: Maven and npm packages are downloaded. The npm registry caches what it fetches.
- **Two things a team cannot do alone** are real steps, not hidden ones: permissions (identity) and turning a module on in an app (platform). See `joining.md`.
- **The Docker disk file was not compacted** (needs an administrator window). It stays large until it is. The disk filled a second time during the review's builds and Docker stopped again; the WSL crash dumps (about 10 GB) were deleted with the owner's approval, which gave the builds room.
- **The original Garage repos were not changed.** `garage-platform`, `garage-vehicles` and `garage-upkeep` keep working as before (their installed packages were deleted to free space: `pnpm install` / `npm install` brings them back), and their Docker data was removed with the stack that used it.

# Part 2 (19 December 2026): contracts, environments, previews, team components in the apps

Checked on the same computer after a full reset: every image built from the repos' files, the stack started with `up --envs` (24 containers, staging and production included), then the suites run. A fresh reviewer read the whole change; its findings were fixed with a failing test first, and the suites were run again.

| Where | What | Result |
|---|---|---|
| `platform-sdk` | build and unit tests | contracts 10, screen-schema 35, cli 23, registry 56 (and the same files against DynamoDB Local when `DYNAMODB_ENDPOINT` is set: 69 before the review fixes), renderer 7, components-web 3, kit 13, sample 3, tokens 2, scaffolder |
| `screens` | build and tests | screen service 39, Studio 15 |
| `web` | `tsc`, `next build`, Storybook build, tests | 16 (the component list, the preview space name, the import rule and the index of team components) |
| `mobile` | `tsc` and the script tests | 11 |
| `domain-*` | `garage check` against the contracts | passed |
| `stack` API tests | 73 through the real gateway, among them: the component list an app sends and an older app that sends none, a screen naming a component with no contract, a report from a screen logged with the team that owns it, and the environments | all passed |
| `stack` environments | `garage diff`, `promote`, `rollback` and `rollout` against dev, staging and production, with the real command line: the same hash on promotion, a rollout widened and stopped, production refusing to make, save or delete a screen, no preview spaces in production, and a team unable to close another's space | all passed, repeatable |
| `stack` browser tests | 31 in Edge, among them: a team component drawn in the website, a preview space (banner, other screens untouched, leaving it, a space that is not there), the component stories (with axe), and the Studio opening a pull request as a branch in a clone, a release making it live and a rollback | all passed |

## Not checked

- **The GitHub workflows** (`ci`, `release`, `promote`, `preview` in every repo) are written and parse as YAML, but nothing here can run them: they need a company npm registry and the addresses of the environments.
- **A real pull request from Studio.** Locally it commits on a branch in a clone (`stack/.generated/repos`); the GitHub path is tested with a recorded exchange, not against GitHub.
- **Mobile previews and mobile error reports** were checked by `tsc` only; the phone app's web build ran in the browser tests, not a phone.
- **The split of a rollout across people** is covered by the registry's share tests, not end to end.
- **Teams on GitHub** (`@garage-sdui/vehicles` and so on, which `CODEOWNERS` names) do not exist yet.
- **Known and left:** the website shows a preview banner in production although production ignores the space; the older `garage publish` (without `--env`) does not record where a version came from; deleting old versions is left open on purpose.

# Part 3 (19 December 2026): essential elements, size budgets, story pictures, persisted queries

Checked after the images of `graph`, `screens`, `web` and `mobile` were built again and replaced on the running stack. Each change was written test first and the test watched failing.

| Where | What | Result |
|---|---|---|
| `platform-sdk` | `essential` on a screen element, `missingEssential`, the renderer an essential element needs; the client side of persisted queries (a SHA-256 that matches Node's for short, long and non-ASCII text); `pickVersion` with `accepts` | screen-schema 47, registry 58 |
| `screens` | a screen with an essential element is not served to an app without the component; a role's variant gives way to the default layout; a rolling version gives way to the live one; the live one to the newest older one that fits | screen service 46, Studio 15 |
| `graph` | persisted queries at the edge, with a stand-in router: not found, then filed, then by hash; a wrong hash refused; a query that does not parse or is too deep is not kept; a GET by hash reaches the router as a POST of the plain query | gateway 29 |
| `web`, `mobile` | the size of each team folder against `domains.budget.json` (a real esbuild bundle per folder, tests and stories left out, react and `@garage/*` left out); a story may import Storybook | web 29, mobile 24, `npm run check:domains` passes in both |
| `stack` API tests | a query by its hash through the real gateway; an essential element in a preview space, the three answers (fallback, update required, drawn) | 75 passed |
| `stack` browser tests | the website sends a form's call by its hash and, the second time, without the text; a picture of every story | 35 passed in Edge |

**Found on the way:** `npm run check:domains` in `web` failed on the Storybook import in `VinCard.stories.tsx` (the import rule did not know stories); CI would have gone red. A story may now import Storybook; nothing else may. A review of my own change found that an essential element in a version being rolled out would have shown "update required" to an app that could have been given the live version; `pickVersion` now takes an `accepts` test, and the screen service passes one.

**Slow starts.** Straight after images are replaced, or after the gateway tests stop and start a team's service, the first calls are slow. Three runs showed it: some API tests failed on the first run and passed on a rerun, the first browser test missed its 5-second wait once, and the Studio pull-request test (which waits on git in a clone) did too; that wait is now 20 seconds. Each passed alone and in the complete runs recorded above.

**Not checked, or known:**
- **Story pictures are for this operating system** (`win32`, Edge). On Linux the first run writes its own and fails once; run `npx playwright test stories --update-snapshots` there and commit the pictures.
- **Persisted queries are a payload saving, not a safelist.** Any query that passes the edge's checks can be filed. A safelist (only queries built into the apps) needs a manifest step in the app builds and, in Apollo Router, a paid plan; the edge could do it later.
- **The phone app sends by hash** but was checked by `tsc` and its web build, not on a phone. The website's server-side calls to the gateway (same network) still send the text.
- **The size budget measures source bundled on its own**, not what the app's bundler ends up shipping after sharing code between teams. It catches growth; it is not a byte count of the page.
- **`essential` is set by writing it in a screen file.** Studio's editor does not show a toggle for it.

# Part 4 (21 December 2026): finished values, and `essential` for data that failed

| Where | What | Result |
|---|---|---|
| `platform-sdk` | `finishLayout`: values put into props and formatted per locale, hidden parts left out, form starting values, only the fields a table or list shows, failed data named per element and for essential ones; views and renderer draw what they are sent | screen-schema 69, renderer 8 |
| `screens` | a stand-in gateway: finished values, locale, a part that failed, an essential part that failed (unavailable, forbidden, or a failure with no path); the publish check refuses `essential` on an element with children | screen service 49, Studio 15 |
| `web`, `mobile` | `tsc`, tests, size budget | web 29, mobile 24 |
| `stack` | API tests read values from the layout and check no raw data is sent; with Upkeep stopped, a page whose recalls are essential is not shown | 75 passed |
| `stack` | browser tests | 35 passed in Edge |

**What changed for apps:** `screen.data` is deprecated and always empty (the graph only grows, so the field stays). `problems` is still sent, but apps no longer ask for it.

**Known:**
- A value that depends on the person's typing is still looked up and formatted by the app.
- A table or list cell that is needed both as it is and formatted (the same field opens the row and is shown with a format) keeps its format for the app.
- A page saved on a phone before this change has no values in it and shows dashes until it loads again.
- Changing a filter still asks for the whole screen again, now with the values inside the layout.

# Part 5 (22 December 2026): ready for a fresh computer

Code kept for earlier versions of this project was removed: the older apps' component fields (every app now sends its component list), the empty `screen.data` field, the team-published component lists, seeding screens from files, and the second `garage publish` path (`--live`, `--rollout`). Fallbacks, `essential` and rollouts stay.

Found by looking at what a new computer would do, and fixed:

- **Team repos pinned platform versions that a new npm registry would not have**, so their images would not build. `scripts/check-versions.mjs` now stops `build` when a pin is out of step, and the scaffolder templates are tested for the same.
- **A lockfile's checksum of a platform package was that of the computer that wrote it.** `build` and `install` now use this computer's registry for them, then restore the lockfiles. Reproduced in a container before the fix.
- **As one repository, the Studio had no copy of a team folder to commit in.** It makes one.

**Checked from nothing** (Windows, one repository assembled by `make-monorepo.mjs`, an empty npm registry and empty data, images built with no cache, the platform checksums in the lockfiles deliberately wrong): `build` passed in 10 minutes, all 24 containers became ready, API tests 88 of 88, browser tests 35 of 35. The first API run was 86 of 88: one test still called the removed file-seeding route, and the environments test blocked while the command line ran and then reused a closed connection. Both tests were fixed and the suite rerun.

**Not checked:** a Mac, Apple silicon, a network that inspects HTTPS (the builds take no extra certificate), a company npm registry.

# Part 6 (22 December 2026): a network that inspects HTTPS

The first build on a company Mac stopped with `SELF_SIGNED_CERT_IN_CHAIN`. Reproduced here with a small proxy that re-signs HTTPS for the three places the builds download from, then fixed. From nothing through that proxy (fresh clone, empty npm registry, no build cache, only `NODE_EXTRA_CA_CERTS` set): build passed, 24 containers ready, API tests 112 of 112. The start-up check refused without the certificate and passed with it.

**Not checked here:** the export from a Mac's System keychain (tested with a stand-in), Apple silicon, a proxy that needs `HTTP_PROXY` settings.

# Part 7 (22 December 2026): sign-in, secrets, starter names, and fewer calls in upkeep

Checked on the same Windows computer, on a copy of the repository running under Docker with data from before the change. Each test was written first and seen failing.

| Fixed or changed | How it was checked |
|---|---|
| **After a restart of sign-in, new sign-ins were refused for up to 20 minutes.** Each signing key now has its own name, and the subgraph registry asks for a new token when its old one is refused | Unit tests; sign-in restarted on a running stack, and a new sign-in was accepted at once. People who were signed in sign in again |
| **A new service could not be published** until its starter type was renamed, because parts has `Item`. The scaffolder now names it after the service (`FuelItem`) | Scaffolder tests; a new Node service added to a running stack was published the first time; a new Java service built, and its tests passed |
| **Services fell back to secrets written in this public repository.** They now stop at startup when one is missing | A test in each service. The `garage` command and `screens/scripts/seed.mjs` still try the local team password when none is set |
| **A high-severity advisory** in `@graphql-tools/utils`, used by the tools that run without Docker | `npm audit`: none high, 21 moderate. The fixed version is set by an override, because Apollo Server asks for an older one to support Node 20 |
| **Upkeep read every request of a business to show one vehicle's.** The table has an index by vehicle. It is added at the next start, and the database fills it | A test counts what is read: 2 requests, where it was 30. A table made before the index, with data in it, was upgraded in a test and on the running stack |
| **Upkeep's subgraph called its service twice for every vehicle in a list.** It now makes two calls for the whole list, up to 50 vehicles | Unit tests; counted in the service's log for a list of 3 vehicles: 2 calls, where it was 6, with the same answers |

| Where | Result |
|---|---|
| `domain-upkeep` | 24 service tests on DynamoDB Local; 30 with the store in memory, graph tests included |
| `stack` API, architecture, gateway, version and checksum tests | 76 passed |
| `stack` browser tests | 29 of 33 passed, in Edge. 3 need Storybook, which was not built. The last one lists live pages that nobody opened, and named three practice pages of that copy. The test that opens every page as Dana needed a longer limit than its 60 s |

**Known:**
- The index follows the table by a moment on real DynamoDB. A request made just now can be missing from a vehicle's page once.
- The Upkeep page and its counts still read every request of the business, because they show all of them.
- On a large table, the first start after this change waits until the index is filled.

**Not checked:** a Mac; the stack without Docker from start to finish (its own 23 tests passed); the environment tests (`up --envs`); the vehicles team's Java tests, whose code did not change.

# Part 8 (22 December 2026): the fuel team, a page written by hand, and `sdk` renamed to `platform-sdk`

Checked on the same Windows computer, on a copy of the repository running under Docker from empty data.

| Added or changed | How it was checked |
|---|---|
| **`domain-fuel`**: fill-ups, drafts, totals, and stations from OpenStreetMap | 44 service and graph tests, on DynamoDB Local and with the store in memory. The tests use a stand-in for OpenStreetMap |
| **`/fuel/log` on the website**: a map and four steps, [written by hand](create-a-native-page.html) | 18 tests of its rules; 5 browser tests in Edge, each step looked at by an accessibility checker. It found a list a screen reader could not follow, now fixed |
| **The queries of native pages against the graph** (`native-pages.test.mjs`) | 7 tests, on the running stack |
| **The stack's first start failed with a fourth database**: upkeep and fuel wait for theirs, and were called unhealthy after about 22 seconds. They needed 31. Both now have 90 | Seen on a cold start, then not again |
| **The folder `sdk` is now `platform-sdk`** | Installed, built and its tests run from the new folder in a clean copy: all passed. The web, screens and fuel images were built with it. The old separate repository is still called `sdk`, so `clone-all.mjs` puts it in the new folder |

| Where | Result |
|---|---|
| `stack` API, architecture, gateway and native page tests | 73 passed |
| `stack` browser tests | 35 passed, in Edge, with a limit of 120 s for each. The Storybook pictures were not run |
| `stack` tests that need no stack, and `stack/local` | 49 and 23 passed |
| `web` | 47 passed |

**Known:**
- **The live station search was not seen working from the running stack.** The free service was full or slow each time, so the recorded stations were used, and the page said so. It did answer when asked directly, and the tests use a stand-in for it.
- Nothing stops a team from removing a field that only a native page uses. The new test finds it afterwards.
- A stack that ran before this change keeps its app profiles, so **Fuel** has to be added to them once.
- Two fill-ups of one vehicle sent at the same moment are not checked against each other.

**Not checked:** a Mac; the stack without Docker from start to finish; a phone or simulator (the phone app was run in a browser).

# Maps, steps and sums in a page file, and publishing from the Studio (23 December 2026)

| Added or changed | How it was checked |
|---|---|
| **`fuel.log-steps`**: the Log fuel page again, as [a page file](maps-and-steps.html), on the website and the phone app | 6 browser tests in Edge: the map and its list, where the person is, steps, sums, a correction from the service, drafts shared with the native page, saving, an app too old for steps. The website's steps were looked at by an accessibility checker |
| **`Steps`, `Step`, `Review`, `MapPicker`, `Calculated`, `PickedText`** (renderer 1.2.0) | 5 component tests in jsdom, 10 of the shared rules, 7 of the page checks |
| **Lookups**: a page's named questions, asked while it is open | 5 server tests: only the stored query runs, and only for someone who may open the page |
| **The phone's number box kept no decimal point** ("12.4" became 124) | Typed key by key in a browser test |
| **The platform's own schema was refused by any stack older than the change that made `components` required.** It is optional again, and an app that sends no list gets the core components | A server test, and seen on a stack with old data: refused before, accepted after |
| **Publishing an edit from the Studio**, with pull requests behind `STUDIO_DIRECT_PUBLISH=false` | 6 server tests, 1 API test, 2 browser tests, and the pull request test with the setting off |

**Not checked:** a phone or simulator. The phone app's code bundles for iPhone and Android, with the phone's own map in it, and was run in a browser only. A Mac, and the stack without Docker. The live station search did not answer; the saved stations were used.

# A native page that shows where page files stop: the workshop (23 December 2026)

| Added or changed | How it was checked |
|---|---|
| **`/upkeep/schedule` on the website**: a week planned by [dragging](create-a-native-page.html) | 11 tests of its rules; 6 browser tests in Edge: dragging, pushing along, stretching, undo, a clash while dragging, the keys alone, two people saving one week, who may open it. An accessibility checker looked at it |
| **`upkeep.schedule`**: a list and a plain form, for the phone app | 1 of those browser tests plans a job with it |
| **Upkeep saves a week in one step**, with a version | 4 tests of the rules and 7 of the service, on DynamoDB Local and in memory. Three saves at once: one is kept, two are told |
| **Seven more made-up requests**, so there is something to plan | Added once, also to a database that is not new |

The whole browser suite then: 48 passed, 4 skipped (three need Storybook, one needs `STUDIO_DIRECT_PUBLISH=false`).

**Known:** a job cannot run over a weekend into the next week. A week in the past can still be changed. **Not checked:** dragging with a finger on a real touch screen; a Mac; the stack without Docker.
