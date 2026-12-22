# Working across repos

Splitting a product into repos makes each one simpler and makes changes that cross them slower. This page
says how the pieces are released, what to expect, and what keeps them from drifting.

## Releases

| Thing | How it is released | Who consumes it |
|---|---|---|
| `platform-sdk` packages | `pnpm changeset` in the change; `pnpm version` writes versions and changelogs; `pnpm release` builds and publishes to the npm registry | every other repo, by a version range in its package.json |
| Domain components | code in `src/domains/<team>/` of `web` and `mobile` (a pull request there, owned by the team); the contract in `platform-sdk/contracts/<team>/` | the apps; the screen service and Studio read the contract |
| `graph`, `screens`, domains | `npm run image` builds and pushes an image; the deploy pipeline runs it | the environment |
| `web` | a Vercel deploy of the repo | people |
| `mobile` | an EAS build, then the app stores; the browser build is an image | people |

Versions are semver. Packages below 1.0 may change their minor version with something visible (a new
command, a new component); a patch never does. Repos that install a package use a caret range (`^0.2.1`).

## Keeping the repos together

- **A dependency bot** (Renovate or Dependabot) opens a pull request in each repo when `platform-sdk` releases, so the
  SDK version does not drift. Group the `@garage/*` packages into one pull request per repo.
- **Contracts, not code, between repos**: the graph, each team's OpenAPI file (Node teams), events. The
  `garage lint` check fails a team repo that imports another team's code or a platform package it is not allowed.
- **A schema check in every domain repo's CI** (`npx garage check --remote`). A team learns that a change would
  break the graph, or a live screen, before it merges, and without asking anyone.
- **The renderer supports the current version and the one before it** (`SUPPORTED_RENDERERS`, with a test).
  Web, mobile and the screens release on their own, so an app one release behind keeps working: the registry
  gives it the newest screen version it can draw, and a component it does not have shows its fallback.

## The slow case, with numbers from the first run

A new component used by a page crosses four repos:

1. `platform-sdk`: add the component, add a changeset, release (`pnpm release`, about a minute).
2. `web` and `mobile`: bump `@garage/components-web` / `components-native` (the bot's pull request), build.
3. A domain repo (or the Studio): publish a screen that uses it, with a fallback for older apps.
4. The apps ship (Vercel deploy: minutes; the phone app: a store review).

A team's own component is smaller: a contract in `platform-sdk/contracts/<team>/` (no release needed to publish a screen that
uses it, once the contracts package is released), and the code in `web` and `mobile` under `src/domains/<team>/`, a
pull request in repos where the team owns that folder. Nothing waits for another team to review it.

The screen can go out before the apps do. It shows the fallback until the app has the component. That is
why every component has a `since` version and a `fallback`.

## Running one repo against the rest

```
node scripts/stack.mjs up                    # everything, from images
node scripts/stack.mjs refresh graph         # after a change in one repo
```

`refresh` publishes the repo's packages if it has any, rebuilds its images, and replaces only its containers.
A repo you are not changing is never rebuilt.

## Vercel and the gateway

Every page makes two trips through the gateway (the screen, then the data). Put the Vercel region next to the
gateway's region (`web/vercel.json` sets one) and give the gateway a private route from Vercel if it should not be public.
See `web/docs/vercel.md`.
