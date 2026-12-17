# Project rules

## Android builds: always on onyx

- Every Android APK is built on the `onyx` server with `ssh onyx apk/build`, after syncing the code there.
- Never run `eas build` (cloud or `--local`) and never build an APK on the Mac.
- The exact sync command and details are in `mobile/AGENTS.md` under "Building the Android app: always on onyx".
- The phone gets the APK from https://onyx.taildb83e9.ts.net/apk/latest.apk over Tailscale.
