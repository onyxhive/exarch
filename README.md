# Onyx Hive

Onyx Hive is a macOS control panel for running and managing Claude Code agents. Each chat runs a headless Claude session in a project folder or worktree, with a built-in terminal, changes panel and task board beside it.

## Install

Download the latest `.dmg` from the [Releases](https://github.com/onyxterminal/onyxterm/releases) page. It is a universal build for Apple Silicon and Intel Macs.

Releases are not notarized yet. On first launch macOS blocks the app; open **System Settings > Privacy & Security** and choose **Open Anyway**, or run:

```sh
xattr -dr com.apple.quarantine "/Applications/Onyx Hive.app"
```

## Server (onyxhive)

`onyxhive` runs the hive headless on a Linux or macOS machine so the phone app can drive it over [Tailscale](https://tailscale.com). It only listens on the machine's Tailscale address, and every connection needs the remote token.

```sh
cargo install --path crates/onyxhive
onyxhive workspace add Work
onyxhive project add Work ~/code/my-repo
onyxhive serve
```

To keep it running on Linux, install the systemd user unit:

```sh
mkdir -p ~/.config/systemd/user
cp crates/onyxhive/onyxhive.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now onyxhive
sudo loginctl enable-linger "$USER"
```

Data lives in `~/.local/share/onyx-hive` on Linux (`--data-dir` to change it). `onyxhive workspace list` shows workspaces and projects, `onyxhive token` prints the token and `onyxhive token --rotate` replaces it, which signs out every paired phone within 30 seconds, even while `serve` is running. `serve` takes `--bind ADDR` and `--port N` (default 7878).

## Phone app

The Expo app in `mobile/` pairs with a hive by address and token:

- On a Mac, open **Settings > Remote access** in Onyx Hive, turn it on, and copy the address and token.
- On a server, use the address `onyxhive serve` prints and the output of `onyxhive token`.

The phone must be on the same tailnet. Rotating the token disconnects every phone until it is paired again.

## Development

Requires Node.js, Rust and Xcode command line tools.

```sh
npm install
npm run tauri dev
```

## Release

Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, then push a matching tag:

```sh
git tag v0.11.0
git push origin v0.11.0
```

The `Release` workflow builds the universal `.dmg` and `.app.tar.gz` and publishes them on the GitHub release `Onyx Hive v0.11.0`.

## License notices

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
