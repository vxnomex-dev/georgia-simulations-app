# California Simulations — desktop app

The California Simulations CAD in its own window, with **push-to-talk that works while Roblox is focused**.

- Opens https://georgiasimulations.xyz/cad (stays signed in)
- Global push-to-talk on your radio key or Mouse 4 / Mouse 5 — no alt-tabbing
- Small on-screen indicator when you're transmitting or someone is talking
- Lives in the system tray, updates itself

**Download:** [CaliforniaSimulations-Setup.exe](https://github.com/vxnomex-dev/georgia-simulations-app/releases/latest/download/CaliforniaSimulations-Setup.exe)

Windows may show "Windows protected your PC" because the app isn't code-signed: click **More info → Run anyway**.

## Releasing
Bump `version` in package.json and push to `main`. GitHub Actions builds the installer and publishes it; installed apps update themselves.
