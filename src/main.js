// Georgia Simulations desktop app: the CAD in its own window + push-to-talk that works while Roblox is focused.
const { app, BrowserWindow, Tray, Menu, ipcMain, session, shell, screen, nativeImage, dialog } = require('electron');
const path = require('path');

const CAD = 'https://georgiasimulations.xyz';
const ALLOWED = [/^https:\/\/georgiasimulations\.xyz(\/|$)/, /^https:\/\/(www\.|ptb\.|canary\.)?discord\.com\//, /^https:\/\/(apis|authorize|www|auth)\.roblox\.com\//, /^https:\/\/georgia-cad-production\.up\.railway\.app(\/|$)/];
const allowed = (url) => ALLOWED.some(r => r.test(url));

let win = null, overlay = null, tray = null, quitting = false;
let binding = 'Mouse4', pttHeld = false;

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
app.setAppUserModelId('xyz.georgiasimulations.cad');

/* ---------------- global push-to-talk (keyboard + mouse side buttons) ---------------- */
let hook = null;
try { hook = require('uiohook-napi'); } catch (e) { console.error('uiohook failed to load', e); }
const K = hook ? hook.UiohookKey : {};
// DOM KeyboardEvent.code → uiohook keycode
function keycodeFor(code) {
  if (!hook) return null;
  const map = { ControlLeft: 'Ctrl', ControlRight: 'CtrlRight', AltLeft: 'Alt', AltRight: 'AltRight', ShiftLeft: 'Shift', ShiftRight: 'ShiftRight', MetaLeft: 'Meta', MetaRight: 'MetaRight' };
  const name = map[code] || code.replace(/^Key/, '').replace(/^Digit/, '');
  return K[name] ?? null;
}
// "MouseN" (N = DOM button + 1) → uiohook mouse button (1 left, 2 right, 3 middle, 4 back, 5 forward)
const mouseFor = (b) => ({ Mouse2: 3, Mouse3: 2, Mouse4: 4, Mouse5: 5 })[b] || null;

function ptt(state) {
  if (!win || win.isDestroyed()) return;
  if (state === pttHeld) return;
  pttHeld = state;
  // When the CAD window itself is focused the page already handles the key, so only forward when it isn't
  if (!win.isFocused()) win.webContents.send('gs:ptt', state ? 'down' : 'up');
  else if (!state) win.webContents.send('gs:ptt', 'up');
}
function startHook() {
  if (!hook) return;
  const { uIOhook } = hook;
  uIOhook.on('keydown', e => { if (e.keycode === keycodeFor(binding)) ptt(true); });
  uIOhook.on('keyup', e => { if (e.keycode === keycodeFor(binding)) ptt(false); });
  uIOhook.on('mousedown', e => { if (e.button === mouseFor(binding)) ptt(true); });
  uIOhook.on('mouseup', e => { if (e.button === mouseFor(binding)) ptt(false); });
  try { uIOhook.start(); } catch (e) { console.error('uiohook start failed', e); }
}

/* ---------------- windows ---------------- */
function createWindow() {
  const ses = session.fromPartition('persist:gs');
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission) && /^https:\/\/georgiasimulations\.xyz/.test(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, permission, origin) => ['media', 'notifications'].includes(permission) && /^https:\/\/georgiasimulations\.xyz/.test(origin || ''));

  win = new BrowserWindow({
    width: 1500, height: 900, minWidth: 1000, minHeight: 640, backgroundColor: '#111111', show: false, title: 'Georgia Simulations',
    icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { partition: 'persist:gs', preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.loadURL(CAD + '/cad');
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (allowed(url)) { win.loadURL(url); } else shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!allowed(url)) { e.preventDefault(); shell.openExternal(url); } });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); trayTip(); } });
  win.on('blur', () => { if (pttHeld) { /* keep the hold; the hook releases it */ } });
}
let tipped = false;
function trayTip() { if (tipped || !tray) return; tipped = true; try { tray.displayBalloon({ title: 'Still running', content: 'Georgia Simulations keeps running in the tray so your radio works in game. Right-click the tray icon to quit.', iconType: 'info' }); } catch { } }

function createOverlay() {
  const { width } = screen.getPrimaryDisplay().workAreaSize;
  overlay = new BrowserWindow({
    width: 360, height: 64, x: Math.round(width / 2 - 180), y: 18, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true);
  overlay.loadFile(path.join(__dirname, 'overlay.html'));
}
function showOverlay(state) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!state || state.mode === 'idle') { overlay.hideInactive ? overlay.hide() : overlay.hide(); return; }
  overlay.webContents.executeJavaScript(`window.set(${JSON.stringify(state)})`).catch(() => {});
  if (!overlay.isVisible()) overlay.showInactive();
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'tray.png')));
  tray.setToolTip('Georgia Simulations');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Georgia Simulations', click: () => { win.show(); win.focus(); } },
    { label: 'Reload', click: () => win.reload() },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked }) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', () => { win.show(); win.focus(); });
}

/* ---------------- talking to the CAD page ---------------- */
ipcMain.on('gs:binding', (_e, code) => { if (typeof code === 'string' && code.length < 32) binding = code; });
ipcMain.on('gs:radio', (_e, state) => showOverlay(state));
ipcMain.handle('gs:info', () => ({ version: app.getVersion(), hook: !!hook }));

/* ---------------- updates ---------------- */
function checkUpdates() {
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-downloaded', async (info) => {
      const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, title: 'Update ready', message: `Georgia Simulations ${info.version} is ready.`, detail: 'Restart the app to finish updating.' });
      if (r.response === 0) { quitting = true; autoUpdater.quitAndInstall(); }
    });
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60e3);
  } catch { }
}

app.whenReady().then(() => {
  createWindow(); createOverlay(); createTray(); startHook();
  if (app.isPackaged) checkUpdates();
});
app.on('before-quit', () => { quitting = true; try { hook && hook.uIOhook.stop(); } catch { } });
app.on('window-all-closed', () => {});
