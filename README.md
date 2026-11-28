# Georgia Simulations — desktop app

The Georgia Simulations CAD in its own window, with **push-to-talk that works while Roblox is focused**.

- Opens https://georgiasimulations.xyz/cad (stays signed in)
- Global push-to-talk on your radio key or Mouse 4 / Mouse 5 — no alt-tabbing
- Small on-screen indicator when you're transmitting or someone is talking
- Lives in the system tray, updates itself

**Download:** [GeorgiaSimulations-Setup.exe](https://github.com/vxnomex-dev/georgia-simulations-app/releases/latest/download/GeorgiaSimulations-Setup.exe)

Windows may show "Windows protected your PC" because the app isn't code-signed: click **More info → Run anyway**.

## Releasing
Bump `version` in package.json, then push a tag (`git tag v1.0.1 && git push --tags`). GitHub Actions builds the installer and publishes it; installed apps update themselves.
