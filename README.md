# Onyx Hive

Onyx Hive is a macOS control panel for running and managing Claude Code agents. Each chat runs a headless Claude session in a project folder or worktree, with a built-in terminal, changes panel and task board beside it.

## Install

Download the latest `.dmg` from the [Releases](https://github.com/onyxterminal/onyxterm/releases) page. It is a universal build for Apple Silicon and Intel Macs.

Releases are not notarized yet. On first launch macOS blocks the app; open **System Settings > Privacy & Security** and choose **Open Anyway**, or run:

```sh
xattr -dr com.apple.quarantine "/Applications/Onyx Hive.app"
```

## Server (onyxhive)

`onyxhive` runs the hive headless on a Linux or macOS machine so the phone app can drive it over [Tailscale](https://tailscale.com). It only listens on the machine's Tailscale address. Your own Tailscale devices connect without a token: the hive asks Tailscale who is connecting and lets in devices signed in as the machine's owner. Anything else needs the remote token.

```sh
cargo install --path crates/onyxhive
onyxhive workspace add Work
onyxhive project add Work ~/code/my-repo
onyxhive serve
```

A tagged machine (one added with an auth key, like most servers) has no owner, so Tailscale sign-in stays off until you name the logins to let in, with `--allow-login you@example.com` (repeatable) or `ONYXHIVE_ALLOW_LOGIN=you@example.com,other@example.com`. `serve` prints the machine name and who can sign in.

To keep it running on Linux, install the systemd user unit, and fill in `ONYXHIVE_ALLOW_LOGIN=` in it if the machine is tagged:

```sh
mkdir -p ~/.config/systemd/user
cp crates/onyxhive/onyxhive.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now onyxhive
sudo loginctl enable-linger "$USER"
```

The phone can restart a hive from its machine page. `onyxhive serve` then stops its agents and exits with status 75, which the unit's `Restart=on-failure` brings back after `RestartSec`. A hive run by hand just stops. The Mac app relaunches itself.

Data lives in `~/.local/share/onyx-hive` on Linux (`--data-dir` to change it). `onyxhive workspace list` shows workspaces and projects, `onyxhive token` prints the token and `onyxhive token --rotate` replaces it, which signs out every phone that uses the token within 30 seconds, even while `serve` is running. Phones signed in through Tailscale stay connected. `serve` takes `--bind ADDR`, `--port N` (default 7878) and `--allow-login LOGIN`.

To get phone notifications when a chat needs you, finishes or fails, point the hive at an [ntfy](https://ntfy.sh) topic and subscribe to it in the ntfy phone app. Tapping a notification opens that chat in the Onyx Hive app. Set the topic URL with `--ntfy-url` or `ONYXHIVE_NTFY_URL`, and the access token in `ONYXHIVE_NTFY_TOKEN`. The systemd unit reads both from `~/.config/onyxhive/env`, so the token stays out of the unit file:

```sh
mkdir -p ~/.config/onyxhive
printf 'ONYXHIVE_NTFY_URL=%s\nONYXHIVE_NTFY_TOKEN=%s\n' 'https://ntfy.example/hive' 'tk_...' > ~/.config/onyxhive/env
chmod 600 ~/.config/onyxhive/env
systemctl --user restart onyxhive
```

On the Mac app, the same settings live under **Settings > Phone notifications**.

## Phone app

The Expo app in `mobile/` pairs with a hive by its machine name. Type the name, done:

- On a Mac, open **Settings > Remote access** in Onyx Hive, turn it on, and type the machine name it shows (like `my-macbook`) in the phone app.
- On a server, type the machine name `onyxhive serve` prints.

After the first hive answers, the phone asks it for the tailnet's machines and adds every other hive it finds on its own; machines without a hive sit under **Other machines**.

The phone must be on the same tailnet and signed in to Tailscale as an allowed login. Leave the token empty for that. The hive keeps checking while the phone is connected and signs it out within about 90 seconds if its login is no longer allowed or the device gets tagged. Connections from the hive machine itself always need the token. A device outside your account needs a token, under **Advanced** in the hive form, from **Settings > Remote access** or `onyxhive token`; rotating it disconnects every phone that uses it until it is paired again.

## Development

Requires Node.js, Rust and Xcode command line tools.

```sh
npm install
npm run tauri dev
```

## Release

Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, then push a matching tag:

```sh
git tag v0.11.1
git push origin v0.11.1
```

The `Release` workflow builds the universal `.dmg` and `.app.tar.gz` and publishes them on the GitHub release `Onyx Hive v0.11.1`.

## License notices

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
