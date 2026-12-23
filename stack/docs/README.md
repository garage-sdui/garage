# Garage: documents

Start with **getting started**, then **create something new**.

## Creating things

Open these in a browser.

| Read | When |
| --- | --- |
| [Create something new](create.html) | You are not sure what you need: a page, a field, a service, a module or a profile |
| [A new page](create-a-page.html) | From data that exists, or when a field or service has to be added first |
| [Maps, steps and sums](maps-and-steps.html) | A form in steps, a map, sums and drafts from a page file, on web and phone. The same page as the native one, to compare |
| [A native page](create-a-native-page.html) | Written by hand in the app, for what a page file cannot say. Three pages side by side show where the line is: a list, a map with steps, and a week planned by dragging |
| [An API or a service](create-a-service.html) | A new field on a team's service, or a whole new team |
| [A module](create-a-module.html) | A group of pages with its own menu links |
| [An app profile](create-an-app-profile.html) | An app or a customer that sees a different set of pages |
| [Everything else](create-other-things.html) | A component, a role's layout, a flag, a permission, a preview, an environment |

## Understanding it

| Read | When |
| --- | --- |
| [Federation](federation.html) | Subgraphs, the supergraph, the directives, and how one query is answered |
| [Decisions, with pros and cons](decisions.html) | Why it is built this way, and when to choose otherwise |
| [Taking it to large scale](large-scale.html) | What to keep, replace and add, and in what order |
| [Security](security.html) | Tokens, permissions, limits, and what is only a stand-in |
| [Testing](testing.html) | What to run for each kind of change |
| [Common questions](questions.html) | Gateway or router? Must fields be unique? What people ask first |
| [Glossary](glossary.html) | A word you do not know |

## Presenting it to a team

[A ten-minute demo](demo.html) says what to open, click and say. The decks are PowerPoint files, with speaker notes on every slide. The shapes, tables and the chart can be edited.

| Deck | For |
| --- | --- |
| [How Garage works](slides/1-how-garage-works.pptx) | Everyone. One request from end to end, federation, releases, failure |
| [Creating new things](slides/2-creating-new-things.pptx) | Developers. A page, a field, a service, a module, a profile, and an exercise |
| [Decisions and going large](slides/3-decisions-and-going-large.pptx) | People who decide. Pros and cons, what to replace, and the order to do it in |

## Videos

Short, narrated by a computer voice, with the words on screen. If the browser does not play one, download it.

| Video | Length | About |
| --- | --- | --- |
| [One page, end to end](videos/1-one-page.mp4) | 4:24 | One request, from the click through every service and back |
| [Federation, explained](videos/2-federation.mp4) | 4:22 | Subgraphs, the supergraph and the directives |
| [The life of a page](videos/3-life-of-a-page.mp4) | 3:01 | Check, publish, roll out, roll back |
| [Creating something new](videos/4-create.mp4) | 3:34 | A page, a field, a service, a module, an app profile |
| [Decisions, and going large](videos/5-decisions-and-scale.mp4) | 3:46 | Pros and cons, and what to change for many teams |

The reports, History and garage-shop examples in the videos, guides and decks are not in this repo: they show what you would make.

**Fuel is different.** The deck and the video about creating things make a small practice service called `fuel`. This repo now has a real, larger one in `domain-fuel`. To follow along, use another name, such as `tolls`, as the guide does.

## Everything else

| Read | When |
| --- | --- |
| [Getting started](getting-started.md) | The first time: run it, sign in as each person |
| [How it works (illustrated)](how-it-works.html) | Open in a browser: an animated walk through a request, versions, releases, people |
| [Trace a request](trace-a-request.html) | Open in a browser: one page load, file by file, with the code |
| [Write and publish a screen](screens-write-publish.html) | Open in a browser: adding a screen by hand, and how it is published and picked up |
| [The supergraph](supergraph.html) | Open in a browser: how the teams' schemas are joined, and where to read the result |
| [App profiles and nav links](app-profiles.html) | Open in a browser: how a menu is decided, a new link, a new module, a profile |
| [Create a new layout, end to end](new-layout-end-to-end.md) | You want a new page, from code or the Studio |
| [Architecture](architecture.md), [map](architecture.html) | How the parts fit and who owns what |
| [Technical flows](technical-flows.md) | Every flow with real requests and responses |
| [GraphQL gateway and subgraphs](graphql-gateway-and-subgraphs.md) | How the teams' graphs join into one |
| [The Docker containers](containers.md) | What each container does, ports, start order |
| [Add a screen](add-a-screen.md) | The screen file, line by line |
| [Add a module](add-a-module.md) | The module file |
| [How a team joins](joining.md) | A new team repo, and its own components |
| [Connect an API](connect-an-api.md) | Calling an outside service from a backend |
| [Versions, releases and rollout](versions-and-rollout.md) | Which version a person gets; promote, roll out, roll back, preview |
| [Profiles and flags](profiles-and-flags.md) | Which modules each app shows; flags |
| [The Studio](studio.md) | The browser editor |
| [The phone app](mobile.md) | Running it, offline, older apps |
| [Docker and debugging](docker-and-mac.md) | Common problems, networks that inspect HTTPS, seeing the calls |
| [Tracing](tracing.md) | One trace per page across every hop |
| [Learning links](learning-links.md) | Articles, docs and talks for each idea here: federated GraphQL, server-driven UI, tracing |
| [Decision trees](decision-trees.md) | Does this need a deploy? Where does it live? |
| [Working across repos](working-across-repos.md) | Releasing packages and keeping repos together |
| [Live changes and debugging](debugging.md) | `dev` and `debug` |
| [A Spring Boot subgraph](spring-subgraph.md) | The Java team's service |
| [What was checked, and what was not](verification.md) | The honest list |
