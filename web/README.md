# web

The Next.js app that draws pages. It talks only to its own `/api/graphql` (which adds the person's token and
forwards to the gateway) and to the sign-in service.

```
npm install
npm run dev               # needs a gateway: node ../stack/scripts/stack.mjs up
npm run build
npm run image             # builds localhost:5001/garage/web:dev and pushes it
```

- The teams' own components are in `src/domains/<team>/<Name>.tsx`, owned by that team through `CODEOWNERS`; a
  team folder may import the platform's packages and its own files only (`npm run check:domains`). Add one by
  writing its contract in the sdk (`contracts/<team>/<Name>.v1.json`, with a fallback of core components), adding
  the file, and running `npm run domains:index`. The website sends the ids of every component it contains
  (`src/componentIds.ts`) as `ctx.components`, so the server sends a fallback for any it wasn't built with.
- Each team folder has a size budget: `npm run check:domains` bundles it on its own (gzipped, react and `@garage/*` left out, tests and stories left out) and compares it with `domains.budget.json`, which the platform team owns.
- See and try a team component without the whole stack: `npm run storybook` (a story sits next to each component, such as `src/domains/vehicles/VinCard.stories.tsx`, and takes its props from the contract's example).
- Vercel: see `docs/vercel.md` and `vercel.json`.
- The app writes nothing to disk and takes every address from the environment.
