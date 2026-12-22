# create-garage-domain

## 0.4.3

### Patch Changes

- What a new domain adds to the graph is named after the domain (`FuelItem`, `fuelItems`), so a second new team can publish without renaming anything.
- The Node subgraph and service have no default for INTERNAL_SECRET: they refuse to start without it. `deploy/compose.yml` still sets one for the local stack.

## 0.4.2

### Patch Changes

- The templates ask for the current platform packages, so a new repo installs from a fresh registry.

## 0.4.1

### Patch Changes

- A module file names the repository its screens are in (`repo`, and `screensDir` if it is not `screens`), so Studio knows where to open a pull request. `garage rollout <screen> --env <env> --percent N` sends what is rolling out to more people (100 is everyone), and `--stop` stops it.

## 0.4.0

### Minor Changes

- Team components live in the web and mobile apps now (`src/domains/<team>/`), described by a contract in `platform-sdk/contracts/<team>/`. `garage-team-components` and the `components` setting of `garage.config.json` are gone, and a new domain repo has no `components/` folder; its README says where a component goes.

## 0.3.0

### Minor Changes

- 3f6bf7c: A new domain repo gets deploy/compose.dev.yml, so the stack's `dev` and `debug` commands run it with live changes and a debugger on its own port plus 4000.
- New domain repos check permissions again in the service, build the service URL with URLSearchParams and keep the page size between 1 and 50, have code owners, memory limits and docker:dev / docker:debug scripts, and a CI step that points npm at the company registry. The repo name is read correctly after --graph-port or --service-port.

## 0.2.1

### Patch Changes

- A new domain repo says what each kind of person may do in its area in deploy/permissions.json; the stack passes it on to the identity stand-in.

## 0.2.0

### Minor Changes

- New: `npm create garage-domain <name> [--spring]` makes a domain repo (Node subgraph, or a Java service that is itself the subgraph) that the stack finds and runs with no change anywhere else.
