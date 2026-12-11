# Handoff: Manubrium TV

Where things stand, so work can continue on another machine. Last updated 2026-12-09.

## What it is

A lightweight Jellyfin client for LG webOS TVs (webOS 22+, tuned on a 2024 entry-level LG running
webOS 25). Preact + Vite, packaged as a `.ipk` and sideloaded with LG Developer Mode.
App id `com.manubrium.tv`, version 0.1.0. Its sibling is the desktop app (`manubrium`, a separate
repo). They share no code.

## Get set up on a new machine

The deploy script expects this folder layout, side by side:

```
<parent>/
  manubrium-tv/    this repo
  webos-tools/     LG webOS CLI (not a git repo)
```

1. Install Node.js 22 and git. Clone the private `manubrium-tv` repo from your GitHub account
   into `<parent>`.
2. Set the repo-local identity before the first commit:
   ```
   git config user.name "Vijay"
   git config user.email "vijay@example.invalid"
   ```
3. Recreate the CLI folder next to it:
   ```
   mkdir webos-tools
   cd webos-tools
   npm init -y
   npm install @webos-tools/cli
   ```
4. In `manubrium-tv`, run `npm install`.
5. **Copy the git-ignored files over by hand.** They aren't in the repo:
   - `.devmode-token`: the TV's Developer Mode session token. Needed for self-renewal in TV builds.
     If it's lost, read it again from the TV (see below).
   - `.local-config.json`: `{ "defaultServer": "https://jellyfin.example.com" }`, which pre-fills
     the sign-in screen. Optional.
6. Pair the new machine with the TV. The SSH key and device entry live in your user profile, not
   the repo. With the TV in Developer Mode and **Key Server** on:
   ```
   ares-setup-device -a lgtv -i "{'host':'<TV IP>','port':'9922','username':'prisoner','default':true}"
   ares-novacom --device lgtv --getkey        # enter the passphrase shown on the TV
   ares-setup-device -m lgtv -i "{'privatekey':'lgtv_webos','passphrase':'<passphrase>'}"
   ares-novacom --device lgtv --run "cat /var/luna/preferences/devmode_enabled"   # → .devmode-token
   ```
   The `ares-*` commands are in `webos-tools/node_modules/.bin`. Set `TV_DEVICE` if the device
   isn't named `lgtv`.

## Develop / deploy

```
npm run dev        # browser preview, http://localhost:5190 (arrows = remote, Esc/Backspace = Back)
npm run tv         # build, package to ipk/, install and launch on the TV
npm run tv:launch  # just relaunch
```

- The `.devmode-token` is baked in only by `npm run build` / `npm run tv`, never by the dev server.
- The build is one classic deferred IIFE script targeting chrome87, because webOS loads apps from
  `file://` and can block module scripts (`vite.config.js`).

## Current state (v0.1.0)

- One commit (`b132322`, "Initial public-ready import"). The working tree is clean and in sync
  with `origin/main`. There are no TODO/FIXME markers.
- The last package in `ipk/` dates from 2026-11-29, older than the latest `dist/` build
  (2026-12-03). Run `npm run tv` to be sure the TV has the newest code.
- Developer Mode lasts ~1000 h and LG deletes sideloaded apps when it runs out. The app renews it
  itself (`src/lib/devmode.js`): on open at most every 12 h, and every 6 h while open. It can be
  turned off in Settings. If the token goes stale, the app says so: reinstall from the PC with a
  fresh token.
- There's no GitHub release for the TV app yet.

## Code map

| Area | Files |
| --- | --- |
| Shell | `src/App.jsx`: screen stack (screens below stay mounted for instant Back), exit prompt, account switcher (blue button) |
| Remote keys | `src/lib/keys.js`: key codes → names, with a handler stack where the top screen gets keys first. `src/lib/nav.js`: navigation stack |
| Jellyfin API | `src/api/client.js`, `playback.js`, `profile.js` (device profile for the TV's decoders) |
| Screens | `src/screens/`: Login (Quick Connect / password), Home, Library, Details, Player (largest), Settings |
| Settings | `src/lib/settings.js` (localStorage `mtv.settings`), `src/lib/lang.js` (shared with desktop) |
| Deploy | `scripts/deploy.mjs` (ares-package / install / launch), `public/appinfo.json` |

## Repo rules

The repo is private but treated as public. Never commit `.devmode-token`, `.local-config.json`,
the TV's IP, names, emails or local paths. Commit as `Vijay <vijay@example.invalid>`.
No AI credit anywhere.
