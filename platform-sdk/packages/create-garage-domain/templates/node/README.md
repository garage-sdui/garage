# domain-__name__

A team repo for the Garage platform. It owns the module `__name__`: its screens, its part of the graph and its backend.

```
npm install
npm run check          # types, screens and module file
npm test               # the service, and its contract
npm run page:new       # add a screen
npm run image          # build and push this repo's image
```

To run it with everything else, put this folder next to the other repos and, from the `stack` repo,
`node scripts/stack.mjs build domain-__name__ && node scripts/stack.mjs up`. Nothing in any other repo changes:
the stack finds `deploy/compose.yml` here, and the `__name__-publish` job registers the schema, module and screens.

Read `AGENTS.md` before changing the graph.

## Components

Use the core components first. If a screen needs one that does not exist, write its contract in the sdk (`contracts/__name__/<Name>.v1.json`, with a fallback made only of core components) and its code in the web and mobile apps (`src/domains/__name__/`, which this team owns through CODEOWNERS). A screen may name it in any app: an app that was not built with it draws its fallback.
