This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building the Android app: always on onyx

Every Android APK is built on the `onyx` server. Never run `eas build` (cloud or `--local`) and never build an APK on the Mac.

From the repo root:

```bash
rsync -a --delete --exclude node_modules --exclude /.expo --exclude /dist --exclude /android --exclude /ios mobile/ onyx:apk/repo/mobile/ \
  && rsync -a --delete src/ onyx:apk/repo/src/ \
  && rsync -a .gitignore onyx:apk/repo/ \
  && ssh onyx apk/build
```

- Keep the leading `/` on the `android`/`ios` excludes: unanchored, they drop `modules/*/android` and the build breaks.
- `apk/build` takes ~3 min (~9 min after a native change). Run it in the background.
- The phone downloads it over Tailscale from https://onyx.taildb83e9.ts.net/apk/latest.apk. APKs never go to the Mac.
- It is signed with the EAS key and uses the `preview` update channel, so it installs over the current app and keeps getting OTA updates.

EAS is still used for over-the-air updates (`npx eas-cli@latest update`). Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a new APK built on onyx (see above).
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md
