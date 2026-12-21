# mobile

The Expo (React Native) app, with a browser build for quick looks and tests.

```
npm install
npm start                 # Expo; EXPO_PUBLIC_GATEWAY_URL points at the gateway
npm run export:web        # the browser build
npm run image             # builds localhost:5001/garage/mobile-web:dev and pushes it
```

The teams' own components are in `src/domains/<team>/<Name>.tsx`, owned by that team through `CODEOWNERS`; a team
folder may import the platform's packages and its own files only (`npm run check:domains`). Add one by writing its
contract in the sdk, adding the file, and running `npm run domains:index`. The app sends the ids of every component
it contains (`registeredIds()`) as `ctx.components`, so the server sends a fallback for any it wasn't built with.

Each team folder has a size budget: `npm run check:domains` bundles it on its own (gzipped, react, react-native and `@garage/*` left out, tests and stories left out) and compares it with `domains.budget.json`, which the platform team owns. Calls go to the gateway by the hash of the query (`sendPersisted`), with the text sent once more only when the gateway has not seen it.
