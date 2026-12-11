# Manubrium TV

A lightweight Jellyfin client for LG webOS TVs (webOS 22+; tuned on an entry-level 2024 LG TV running webOS 25).
Preact + Vite, packaged as a webOS `.ipk` and sideloaded with LG Developer Mode.

## Features

- Direct play through the TV's hardware decoder (HEVC, AV1, VP9, HDR10/HLG, AC3/EAC3, MKV), transcode fallback
- Home: Continue Watching, Next Up, Recently Added — refreshed live after playback
- Libraries, show/season/episode pages, trickplay seek previews, Skip Intro, Up Next autoplay
- Audio/subtitle language preferences, applied automatically when playback starts
- Multiple accounts with a "Who's watching?" switcher (profile button or the remote's blue button)
- Sign-in with Quick Connect or password
- Self-renewing Developer Mode (optional, in Settings) so the TV never removes the app

## Setup (once)

1. On the TV: install **Developer Mode** from the LG Content Store, sign in with a free LG developer
   account, turn Dev Mode on, then turn **Key Server** on.
2. On the PC (same network as the TV), with the webOS CLI from `../webos-tools`:
   ```
   ares-setup-device -a lgtv -i "{'host':'<TV IP>','port':'9922','username':'prisoner','default':true}"
   ares-novacom --device lgtv --getkey        # enter the passphrase shown on the TV
   ares-setup-device -m lgtv -i "{'privatekey':'lgtv_webos','passphrase':'<passphrase>'}"
   ```
3. For self-renewal, save the TV's Developer Mode token to `.devmode-token` (git-ignored, never committed):
   ```
   ares-novacom --device lgtv --run "cat /var/luna/preferences/devmode_enabled"
   ```

## Personal defaults (optional)

Create `.local-config.json` (git-ignored) to pre-fill your server on the sign-in screen:

```json
{ "defaultServer": "https://jellyfin.example.com" }
```

## Develop / deploy

```
npm install
npm run dev     # browser preview at http://localhost:5190 (arrows = remote, Esc/Backspace = Back)
npm run tv      # build, package, install and launch on the TV
```

The token in `.devmode-token` is only baked into TV builds (`npm run build`), never into the dev server.

## License

[GPL-3.0](LICENSE)
