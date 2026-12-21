# The phone app

`mobile` is an Expo (React Native) app that draws the same screens as the website, from the same gateway, as the app `garage-driver`. It starts on `vehicles.mine`.

| Part | Website | Phone |
| --- | --- | --- |
| Screen rules, state, actions | `@garage/renderer` | The same package |
| Components | `components-web`, Tailwind | `components-native`, the same design tokens |
| Team components | `web/src/domains/<team>/` | `mobile/src/domains/<team>/` |
| Reaches the data | Through the website's `/api/graphql` | Directly at the gateway |

- Tabs come from the server's menu. Links like `garage://vehicles/detail?id=v1` open a screen.
- The token is kept in secure storage.
- Pull to refresh; a skeleton for slow data; a time limit, then "Try again".
- **Offline:** the last copy of each screen is kept per person and business, shown with when it was saved. An action marked `"offline": true` waits in a queue and is sent once, with the same key, when the signal is back.
- **Older apps:** the browser build takes `?renderer=1.0.0` to be served what an older app gets.

| Command (in `mobile`) | Runs it |
| --- | --- |
| <http://127.0.0.1:5250> | In a browser, from the stack |
| `npm run web:local` | In a browser, from Expo |
| `npm run ios:local`, `android:local` | In a simulator or emulator on this computer |

A real phone needs this computer's address: the gateway and sign-in listen on `127.0.0.1` only. Set `EXPO_PUBLIC_GATEWAY_URL` and `EXPO_PUBLIC_IDENTITY_URL` and publish those ports first. **Not tried:** simulators, an emulator, a real phone.
