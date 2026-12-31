// California Simulations desktop app: the CAD in its own window + push-to-talk that works while Roblox is focused.
const { app, BrowserWindow, Tray, Menu, ipcMain, session, shell, screen, nativeImage, dialog, globalShortcut, systemPreferences } = require('electron');
const MAC = process.platform === 'darwin';
const path = require('path');
const fs = require('fs');

const CAD = 'https://georgiasimulations.xyz';
const ALLOWED = [/^https:\/\/georgiasimulations\.xyz(\/|$)/, /^https:\/\/(www\.|ptb\.|canary\.)?discord\.com\//, /^https:\/\/(apis|authorize|www|auth)\.roblox\.com\//, /^https:\/\/georgia-cad-production\.up\.railway\.app(\/|$)/];
const allowed = (url) => ALLOWED.some(r => r.test(url));

let win = null, overlay = null, tray = null, quitting = false, lastRadio = null;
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
// macOS only lets an app see keys/mouse buttons pressed in other apps (Roblox) with Accessibility permission
let hookStarted = false, axAsked = false;
function startHook() {
  if (!hook || hookStarted) return;
  if (MAC && !systemPreferences.isTrustedAccessibilityClient(false)) {
    if (!axAsked) {
      axAsked = true;
      dialog.showMessageBox(win, { type: 'info', buttons: ['Open System Settings', 'Later'], defaultId: 0, title: 'Push-to-talk in game',
        message: 'Allow California Simulations to see your push-to-talk key',
        detail: 'So your radio key works while Roblox is in front, macOS needs you to turn on California Simulations under System Settings → Privacy & Security → Accessibility. Push-to-talk inside this window works without it.' })
        .then(r => { if (r.response === 0) systemPreferences.isTrustedAccessibilityClient(true); }).catch(() => {});
    }
    setTimeout(startHook, 3000); // starts by itself once permission is on
    return;
  }
  hookStarted = true;
  const { uIOhook } = hook;
  uIOhook.on('keydown', e => { if (e.keycode === keycodeFor(binding)) ptt(true); });
  uIOhook.on('keyup', e => { if (e.keycode === keycodeFor(binding)) ptt(false); });
  uIOhook.on('mousedown', e => { if (e.button === mouseFor(binding)) ptt(true); });
  uIOhook.on('mouseup', e => { if (e.button === 1 && rs) resizeStop(); if (e.button === mouseFor(binding)) ptt(false); });
  try { uIOhook.start(); } catch (e) { console.error('uiohook start failed', e); }
}

/* ---------------- windows ---------------- */
const OURS = /^https:\/\/([a-z0-9-]+\.)?(georgiasimulations\.xyz|[a-z0-9-]+\.up\.railway\.app)(\/|$|:)/i;
function createWindow() {
  const ses = session.fromPartition('persist:gs');
  ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(['media', 'notifications', 'clipboard-sanitized-write', 'fullscreen'].includes(permission) && OURS.test(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, permission, origin) => ['media', 'notifications'].includes(permission) && OURS.test(origin || ''));

  win = new BrowserWindow({
    width: 1500, height: 900, minWidth: 1000, minHeight: 640, backgroundColor: '#111111', show: false, title: 'California Simulations',
    icon: path.join(__dirname, 'icon.png'), autoHideMenuBar: true,
    webPreferences: { partition: 'persist:gs', preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  win.loadURL(CAD + '/cad');
  // Zoom: always start at 100% (a stray Ctrl+wheel used to stick), and handle the zoom keys ourselves
  const zoom = (z) => win.webContents.setZoomFactor(Math.min(2, Math.max(0.5, Math.round(z * 10) / 10)));
  win.webContents.on('did-finish-load', () => zoom(1));
  win.webContents.setVisualZoomLevelLimits(1, 1).catch(() => {});
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown' || !(i.control || i.meta) || i.alt) return;
    const f = win.webContents.getZoomFactor();
    if (i.key === '0' || i.code === 'Numpad0') { e.preventDefault(); zoom(1); }
    else if (i.key === '=' || i.key === '+' || i.code === 'NumpadAdd') { e.preventDefault(); zoom(f + 0.1); }
    else if (i.key === '-' || i.code === 'NumpadSubtract') { e.preventDefault(); zoom(f - 0.1); }
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (allowed(url)) { win.loadURL(url); } else shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!allowed(url)) { e.preventDefault(); shell.openExternal(url); } });
  win.on('close', (e) => { if (!quitting) { e.preventDefault(); win.hide(); trayTip(); } });
  win.on('blur', () => { if (pttHeld) { /* keep the hold; the hook releases it */ } });
}
let tipped = false;
function trayTip() { if (tipped || !tray || MAC) return; tipped = true; try { tray.displayBalloon({ title: 'Still running', content: 'California Simulations keeps running in the tray so your radio works in game. Right-click the tray icon to quit.', iconType: 'info' }); } catch { } }

function createOverlay() {
  const { width } = screen.getPrimaryDisplay().workAreaSize;
  overlay = new BrowserWindow({
    width: 360, height: 64, x: Math.round(width / 2 - 180), y: 18, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  if (MAC) overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.setIgnoreMouseEvents(true);
  overlay.loadFile(path.join(__dirname, 'overlay.html'));
}
let radioCar = false;
function radioCarSwitch(on) {
  const w = OVW.radio; if (!w || w.isDestroyed() || on === radioCar) return; radioCar = on;
  const s = OVS.radio.scale, b = w.getBounds(), W = on ? 330 : RADIO_W, H = on ? 113 : RADIO_H;
  const nh = Math.round(H * s); w.setResizable(true); w.setBounds({ x: b.x, y: b.y + b.height - nh, width: Math.round(W * s), height: nh }); w.setResizable(false);
}
function showOverlay(state) {
  lastRadio = state;
  radioCarSwitch(!!(state && state.car));
  if (OVW.radio && !OVW.radio.isDestroyed()) OVW.radio.webContents.send('ov:state', state);
  if (!overlay || overlay.isDestroyed()) return;
  // the small TX/RX pill is only used when the handheld radio overlay is off
  if (!state || state.mode === 'idle' || OVS.radio.on) { overlay.hide(); return; }
  overlay.webContents.executeJavaScript(`window.set(${JSON.stringify(state)})`).catch(() => {});
  if (!overlay.isVisible()) overlay.showInactive();
}

/* ---------------- notifications: toasts at the top right while you play ---------------- */
let ntWin = null;
function notifyWindow() {
  if (ntWin && !ntWin.isDestroyed()) return ntWin;
  const a = screen.getPrimaryDisplay().workArea;
  ntWin = new BrowserWindow({ width: 380, height: 440, x: a.x + a.width - 384, y: a.y + 6, frame: false, transparent: true, resizable: false, movable: false, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'ntpreload.js'), contextIsolation: true, sandbox: true } });
  ntWin.setAlwaysOnTop(true, 'screen-saver'); ntWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  ntWin.setIgnoreMouseEvents(true, { forward: true });
  ntWin.loadFile(path.join(__dirname, 'notify.html'));
  ntWin.on('closed', () => { ntWin = null; });
  return ntWin;
}
function notify(n) {
  if (win && win.isFocused()) return; // the CAD window shows its own banner
  if (phoneWin && !phoneWin.isDestroyed() && phoneWin.isVisible() && phoneWin.isFocused()) return;
  const w = notifyWindow();
  const go = () => { w.webContents.send('nt:add', n); if (!w.isVisible()) w.showInactive(); };
  if (w.webContents.isLoading()) w.webContents.once('did-finish-load', go); else go();
}
ipcMain.on('gs:notify', (_e, n) => notify(n));
ipcMain.on('nt:hover', (_e, on) => { if (ntWin && !ntWin.isDestroyed()) ntWin.setIgnoreMouseEvents(!on, { forward: true }); });
ipcMain.on('nt:empty', () => { if (ntWin && !ntWin.isDestroyed()) { ntWin.hide(); ntWin.setIgnoreMouseEvents(true, { forward: true }); } });
ipcMain.on('nt:open', () => phoneToggle(true));

/* ---------------- the phone overlay: the civilian phone over the game (Ctrl+Shift+F7) ---------------- */
let phoneWin = null;
function phoneToggle(on) {
  const visible = phoneWin && !phoneWin.isDestroyed() && phoneWin.isVisible();
  if (on === undefined) on = !visible;
  if (!on) { if (phoneWin && !phoneWin.isDestroyed()) phoneWin.hide(); OVS.phone = { ...(OVS.phone || {}), on: false }; ovSave(); ovBroadcast(); return; }
  if (!phoneWin || phoneWin.isDestroyed()) {
    const a = screen.getPrimaryDisplay().workArea, saved = OVS.phone && OVS.phone.bounds && onScreen(OVS.phone.bounds);
    const h = Math.min(820, a.height - 40), w = Math.round(h * 0.5);
    phoneWin = new BrowserWindow({ ...(saved || { x: a.x + a.width - w - 30, y: a.y + a.height - h - 20 }), width: w, height: h, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, title: 'California Simulations · Phone',
      webPreferences: { partition: 'persist:gs', contextIsolation: true, sandbox: true, backgroundThrottling: false } });
    phoneWin.setAlwaysOnTop(true, 'screen-saver'); phoneWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    phoneWin.loadURL(CAD + '/cad?frame=1&phone=1#/phone');
    phoneWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
    phoneWin.webContents.on('will-navigate', (e, url) => { if (!allowed(url)) { e.preventDefault(); shell.openExternal(url); } });
    phoneWin.on('moved', () => { OVS.phone = { ...(OVS.phone || {}), bounds: phoneWin.getBounds() }; ovSave(); });
    phoneWin.on('closed', () => { phoneWin = null; });
    phoneWin.once('ready-to-show', () => { phoneWin.show(); phoneWin.focus(); });
  } else { phoneWin.show(); phoneWin.focus(); }
  OVS.phone = { ...(OVS.phone || {}), on: true }; ovSave(); ovBroadcast();
}
ipcMain.on('gs:phone', (_e, on) => phoneToggle(typeof on === 'boolean' ? on : undefined));

/* ---------------- streamer overlays: the CAD on a laptop + a handheld radio ----------------
   Both are transparent, always-on-top windows. "Move & resize" (edit) mode makes them draggable and usable;
   otherwise they're click-through so they never get in the way of the game. Positions are remembered. */
const RADIO_W = 236, RADIO_H = 463, OV_VERSION = 3;
const OVW = { cad: null, radio: null };
const ovFile = () => path.join(app.getPath('userData'), 'overlays.json');
function ovDefaults() {
  const wa = screen.getPrimaryDisplay().workArea;
  return {
    v: OV_VERSION, edit: false,
    cad: { on: false, opacity: 1, hash: '', bounds: { width: 640, height: 655, x: wa.x + wa.width - 660, y: wa.y + wa.height - 675 } },
    radio: { on: false, opacity: 1, scale: 0.62, bounds: { x: wa.x + 30, y: wa.y + wa.height - Math.round(RADIO_H * 0.62) } },
  };
}
function ovLoad() {
  const d = ovDefaults();
  try {
    const j = JSON.parse(fs.readFileSync(ovFile(), 'utf8'));
    const cad = { ...d.cad, ...j.cad, on: !!(j.cad && j.cad.on) }, radio = { ...d.radio, ...j.radio, on: !!(j.radio && j.radio.on) };
    if (j.v !== OV_VERSION) { cad.bounds = d.cad.bounds; radio.bounds = d.radio.bounds; radio.scale = d.radio.scale; } // 1.1.0 started them too big
    return { ...d, edit: false, cad, radio, phone: { on: false, bounds: j.phone && j.phone.bounds } };
  }
  catch { return d; }
}
let OVS = { edit: false, cad: { on: false }, radio: { on: false } };
let ovAllowed = false; // set by the CAD page: overlays are for the police panel only
let ovSaveT = null;
const ovSave = () => { clearTimeout(ovSaveT); ovSaveT = setTimeout(() => fs.writeFile(ovFile(), JSON.stringify({ ...OVS, v: OV_VERSION }), () => {}), 400); };
// the laptop is interactive (click and type on it) unless the person made it display-only
const ovUse = () => OVS.cad.interactive !== false;
const ovPublic = () => ({ allowed: ovAllowed, edit: OVS.edit, cad: { on: OVS.cad.on, opacity: OVS.cad.opacity, interactive: ovUse() }, radio: { on: OVS.radio.on, opacity: OVS.radio.opacity, scale: OVS.radio.scale }, phone: { on: !!(phoneWin && !phoneWin.isDestroyed() && phoneWin.isVisible()) } });
function ovBroadcast() {
  if (win && !win.isDestroyed()) win.webContents.send('gs:overlays', ovPublic());
  buildTrayMenu();
}
/** Keep a window on a screen that still exists (monitors get unplugged). */
function onScreen(b, w, h) {
  const ok = screen.getAllDisplays().some(d => { const a = d.workArea; return b.x + 60 > a.x && b.y + 30 > a.y && b.x < a.x + a.width - 60 && b.y < a.y + a.height - 30; });
  return ok ? b : null;
}
function ovMode(kind) {
  const w = OVW[kind]; if (!w || w.isDestroyed()) return;
  const live = !!OVS.edit || (kind === 'cad' && ovUse());
  w.setIgnoreMouseEvents(!live);
  w.setFocusable(live);
  w.setOpacity(Math.min(1, Math.max(0.3, OVS[kind].opacity || 1)));
  w.webContents.send('ov:mode', { edit: OVS.edit, interactive: kind === 'cad' && ovUse(), opacity: OVS[kind].opacity, scale: OVS[kind].scale, hash: OVS.cad.hash });
}
// The laptop's CAD runs in its own session (with the sign-in copied over). Zoom in Chromium is per site *and* session,
// so scaling the laptop's screen can no longer zoom the main CAD window.
const OV_PARTITION = 'persist:gs-overlay';
async function syncOverlaySignIn() {
  try {
    const src = session.fromPartition('persist:gs'), dst = session.fromPartition(OV_PARTITION);
    for (const c of await src.cookies.get({ domain: 'georgiasimulations.xyz' })) {
      await dst.cookies.set({ url: `https://${c.domain.replace(/^\./, '')}${c.path || '/'}`, name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
        ...(c.sameSite && c.sameSite !== 'unspecified' ? { sameSite: c.sameSite } : {}), ...(c.expirationDate ? { expirationDate: c.expirationDate } : {}) }).catch(() => {});
    }
  } catch (e) { console.error('overlay sign-in copy failed', e); }
}
function ovCreate(kind) {
  if (!ovAllowed) return null;
  if (OVW[kind] && !OVW[kind].isDestroyed()) return OVW[kind];
  const d = ovDefaults();
  let b;
  if (kind === 'cad') b = onScreen(OVS.cad.bounds) || d.cad.bounds;
  else { const s = OVS.radio.scale; const pos = onScreen(OVS.radio.bounds) || d.radio.bounds; b = { x: pos.x, y: pos.y, width: Math.round(RADIO_W * s), height: Math.round(RADIO_H * s) }; }
  const w = new BrowserWindow({
    ...b, frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false, focusable: false, title: kind === 'cad' ? 'California Simulations · CAD overlay' : 'California Simulations · Radio overlay',
    webPreferences: { preload: path.join(__dirname, 'ovpreload.js'), contextIsolation: true, sandbox: true, webviewTag: kind === 'cad', backgroundThrottling: false },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  if (kind === 'cad') {
    // the laptop's screen is a <webview> showing the CAD in display mode, signed in with the same session
    w.webContents.on('will-attach-webview', (e, wp, params) => {
      delete wp.preload; wp.nodeIntegration = false; wp.contextIsolation = true; wp.sandbox = true;
      if (!/^https:\/\/georgiasimulations\.xyz\//.test(params.src || '') || params.partition !== OV_PARTITION) e.preventDefault();
    });
  }
  if (kind === 'cad') syncOverlaySignIn().finally(() => { if (!w.isDestroyed()) w.loadFile(path.join(__dirname, 'mdt.html')); });
  else w.loadFile(path.join(__dirname, 'radio.html'));
  w.once('ready-to-show', () => { ovMode(kind); w.showInactive(); if (kind === 'radio' && lastRadio) w.webContents.send('ov:state', lastRadio); });
  const remember = () => { if (w.isDestroyed()) return; const nb = w.getBounds(); if (kind === 'cad') OVS.cad.bounds = nb; else OVS.radio.bounds = { x: nb.x, y: nb.y }; ovSave(); };
  w.on('moved', remember); w.on('resized', remember);
  w.on('closed', () => { OVW[kind] = null; });
  OVW[kind] = w;
  return w;
}
function ovToggle(kind, on = !OVS[kind].on) {
  if (on && !ovAllowed) { try { tray && tray.displayBalloon({ title: 'Overlays', content: 'Overlays are part of the police panel. Sign in with a police role to use them.', iconType: 'info' }); } catch { } return; }
  OVS[kind].on = on;
  if (on) ovCreate(kind); else if (OVW[kind] && !OVW[kind].isDestroyed()) OVW[kind].close();
  if (kind === 'radio' && overlay && !overlay.isDestroyed() && on) overlay.hide();
  ovSave(); ovBroadcast();
}
function ovEdit(on = !OVS.edit) {
  OVS.edit = on; ovMode('cad'); ovMode('radio');
  const target = OVW.cad && !OVW.cad.isDestroyed() ? OVW.cad : OVW.radio;
  if (on && target && !target.isDestroyed()) target.focus();
  ovBroadcast();
}
function ovSet(patch = {}) {
  if (typeof patch.allowed === 'boolean' && patch.allowed !== ovAllowed) {
    ovAllowed = patch.allowed;
    for (const k of ['cad', 'radio']) {
      if (!ovAllowed && OVW[k] && !OVW[k].isDestroyed()) OVW[k].close(); // keep the preference, just hide
      if (ovAllowed && OVS[k].on) ovCreate(k);
    }
  }
  if (patch.reset) { const d = ovDefaults(); OVS.cad.bounds = d.cad.bounds; OVS.radio.bounds = d.radio.bounds; OVS.radio.scale = d.radio.scale;
    for (const k of ['cad', 'radio']) if (OVW[k] && !OVW[k].isDestroyed()) { OVW[k].close(); OVW[k] = null; if (OVS[k].on) setTimeout(() => ovCreate(k), 150); } }
  if (typeof patch.edit === 'boolean') ovEdit(patch.edit);
  for (const k of ['cad', 'radio']) {
    const p = patch[k]; if (!p) continue;
    if (k === 'cad' && typeof p.interactive === 'boolean') { OVS.cad.interactive = p.interactive; ovMode('cad'); }
    if (typeof p.opacity === 'number') { OVS[k].opacity = Math.min(1, Math.max(0.3, p.opacity)); ovMode(k); }
    if (k === 'radio' && typeof p.scale === 'number') { OVS.radio.scale = Math.min(1.8, Math.max(0.5, p.scale)); const w = OVW.radio; if (w && !w.isDestroyed()) { w.setResizable(true); w.setSize(Math.round(RADIO_W * OVS.radio.scale), Math.round(RADIO_H * OVS.radio.scale)); w.setResizable(false); ovMode('radio'); } }
    if (typeof p.on === 'boolean' && p.on !== OVS[k].on) ovToggle(k, p.on);
  }
  ovSave(); ovBroadcast();
}
ipcMain.handle('gs:ov:get', () => ovPublic());
ipcMain.on('gs:ov:set', (_e, patch) => ovSet(patch && typeof patch === 'object' ? patch : {}));
// Resizing is driven from here: the page says "start", then we follow the cursor until the mouse is released.
// (The laptop's screen is a webview, which swallows mouse events, so tracking them in the page was unreliable.)
let rs = null;
function resizeTick() {
  if (!rs) return;
  const w = rs.win; if (!w || w.isDestroyed()) return resizeStop();
  const pt = screen.getCursorScreenPoint(), dx = pt.x - rs.cx, dy = pt.y - rs.cy;
  if (rs.kind === 'cad') w.setBounds({ x: rs.b.x, y: rs.b.y, width: Math.max(480, Math.min(2600, rs.b.width + dx)), height: Math.max(350, Math.min(1600, rs.b.height + dy)) });
  else { const sc = Math.min(1.8, Math.max(0.4, (rs.b.height + dy) / RADIO_H)); if (Math.abs(sc - OVS.radio.scale) > 0.004) { OVS.radio.scale = sc; w.setBounds({ x: rs.b.x, y: rs.b.y, width: Math.round(RADIO_W * sc), height: Math.round(RADIO_H * sc) }); ovMode('radio'); } }
  if (Date.now() - rs.at > 60e3) resizeStop();
}
function resizeStop() {
  if (!rs) return;
  clearInterval(rs.timer);
  const { win: w, kind } = rs; rs = null;
  if (w && !w.isDestroyed()) { w.setResizable(false); const b = w.getBounds(); if (kind === 'cad') OVS.cad.bounds = b; else OVS.radio.bounds = { x: b.x, y: b.y }; w.webContents.send('ov:resized'); }
  ovSave(); ovBroadcast();
}
ipcMain.on('ov:resize-start', (e) => {
  const bw = BrowserWindow.fromWebContents(e.sender); if (!bw || !OVS.edit) return;
  const kind = bw === OVW.cad ? 'cad' : bw === OVW.radio ? 'radio' : null; if (!kind) return;
  resizeStop();
  const pt = screen.getCursorScreenPoint();
  bw.setResizable(true); // setSize is ignored on non-resizable windows on some Windows setups
  rs = { win: bw, kind, b: bw.getBounds(), cx: pt.x, cy: pt.y, at: Date.now(), timer: setInterval(resizeTick, 16) };
});
ipcMain.on('ov:resize-end', () => resizeStop());
ipcMain.on('ov:resize', (e, { w, h }) => {
  const bw = BrowserWindow.fromWebContents(e.sender); if (!bw || !OVS.edit) return;
  if (bw === OVW.cad) { bw.setSize(Math.max(560, Math.min(2600, w)), Math.max(420, Math.min(1600, h))); }
  else if (bw === OVW.radio) { OVS.radio.scale = Math.min(1.8, Math.max(0.5, h / RADIO_H)); bw.setResizable(true); bw.setSize(Math.round(RADIO_W * OVS.radio.scale), Math.round(RADIO_H * OVS.radio.scale)); bw.setResizable(false); ovMode('radio'); ovBroadcast(); }
  ovSave();
});
ipcMain.on('ov:done', () => ovEdit(false));
ipcMain.on('ov:hide', (e) => { const bw = BrowserWindow.fromWebContents(e.sender); for (const k of ['cad', 'radio']) if (bw === OVW[k]) ovToggle(k, false); });
ipcMain.on('ov:hash', (e, hash) => { if (BrowserWindow.fromWebContents(e.sender) === OVW.cad && /^#\/[\w/-]*$/.test(hash)) { OVS.cad.hash = hash; ovSave(); } });
ipcMain.on('ov:ready', (e) => { const bw = BrowserWindow.fromWebContents(e.sender); for (const k of ['cad', 'radio']) if (bw === OVW[k]) ovMode(k); });

const KEYS = { phone: 'CommandOrControl+Shift+F7', cad: 'CommandOrControl+Shift+F8', radio: 'CommandOrControl+Shift+F9', edit: 'CommandOrControl+Shift+F10', use: 'CommandOrControl+Shift+F11' };
function ovUseToggle() { OVS.cad.interactive = !ovUse(); ovMode('cad'); ovSave(); ovBroadcast(); }
function registerKeys() {
  try {
    globalShortcut.register(KEYS.cad, () => ovToggle('cad'));
    globalShortcut.register(KEYS.radio, () => ovToggle('radio'));
    globalShortcut.register(KEYS.edit, () => ovEdit());
    globalShortcut.register(KEYS.use, () => ovUseToggle());
    globalShortcut.register(KEYS.phone, () => phoneToggle());
  } catch (e) { console.error('shortcuts failed', e); }
}

function createTray() {
  const img = nativeImage.createFromPath(path.join(__dirname, 'tray.png'));
  tray = new Tray(MAC ? img.resize({ width: 18, height: 18 }) : img);
  tray.setToolTip('California Simulations');
  buildTrayMenu();
  tray.on('click', () => { win.show(); win.focus(); });
}
function buildTrayMenu() {
  if (!tray || tray.isDestroyed()) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open California Simulations', click: () => { win.show(); win.focus(); } },
    { label: 'Reload', click: () => win.reload() },
    { label: 'Reset zoom (100%)', click: () => { win.webContents.setZoomFactor(1); win.show(); } },
    { type: 'separator' },
    { label: 'Phone (civilian)', accelerator: KEYS.phone, click: () => phoneToggle() },
    { label: 'Streamer overlays', submenu: [
      { label: 'CAD on a laptop', type: 'checkbox', checked: !!OVS.cad.on, accelerator: KEYS.cad, click: () => ovToggle('cad') },
      { label: 'Use the laptop (click & type)', type: 'checkbox', checked: ovUse(), accelerator: KEYS.use, click: () => ovUseToggle() },
      { label: 'Handheld radio', type: 'checkbox', checked: !!OVS.radio.on, accelerator: KEYS.radio, click: () => ovToggle('radio') },
      { label: 'Move & resize', type: 'checkbox', checked: !!OVS.edit, accelerator: KEYS.edit, click: () => ovEdit() },
      { type: 'separator' },
      { label: 'Reset positions', click: () => ovSet({ reset: true }) },
    ] },
    { type: 'separator' },
    { label: MAC ? 'Open at login' : 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin, click: (m) => app.setLoginItemSettings({ openAtLogin: m.checked }) },
    { label: `Version ${app.getVersion()}`, enabled: false },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

/* ---------------- talking to the CAD page ---------------- */
ipcMain.on('gs:binding', (_e, code) => { if (typeof code === 'string' && code.length < 32) binding = code; });
ipcMain.on('gs:radio', (_e, state) => showOverlay(state));
ipcMain.handle('gs:info', () => ({ version: app.getVersion(), hook: !!hook }));

/* ---------------- updates ---------------- */
function checkUpdates() {
  try {
    const { autoUpdater } = require('electron-updater');
    if (MAC) {
      autoUpdater.autoDownload = false;
      let told = '';
      autoUpdater.on('update-available', async (info) => {
        if (told === info.version) return; told = info.version;
        const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['Download', 'Later'], defaultId: 0, title: 'Update available', message: `California Simulations ${info.version} is out.`, detail: 'Download it, then drag the new version into Applications to replace this one.' });
        if (r.response === 0) shell.openExternal(`https://github.com/vxnomex-dev/georgia-simulations-app/releases/latest/download/CaliforniaSimulations-${process.arch === 'arm64' ? 'arm64' : 'x64'}.dmg`);
      });
      autoUpdater.checkForUpdates().catch(() => {});
      setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60e3);
      return;
    }
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-downloaded', async (info) => {
      const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['Restart now', 'Later'], defaultId: 0, title: 'Update ready', message: `California Simulations ${info.version} is ready.`, detail: 'Restart the app to finish updating.' });
      if (r.response === 0) { quitting = true; autoUpdater.quitAndInstall(); }
    });
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 60 * 60e3);
  } catch { }
}

// radio and dispatch audio must play without a click first (otherwise the page's sound stays muted until you click)
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.whenReady().then(() => {
  OVS = ovLoad();
  if (MAC) systemPreferences.askForMediaAccess('microphone').then(ok => {
    if (!ok && systemPreferences.getMediaAccessStatus('microphone') === 'denied') dialog.showMessageBox({ type: 'warning', message: 'Microphone is off for California Simulations', detail: 'Open System Settings → Privacy & Security → Microphone and turn on California Simulations, then restart the app. Without it the radio can\'t hear you.' }).catch(() => {});
  }).catch(() => {});
  createWindow(); createOverlay(); createTray(); startHook(); registerKeys();
  // overlays that were on last time come back once the CAD page confirms police access (gs:ov:set { allowed })
  // the laptop overlay's webview: same rules as the main window (no popups, only our sites)
  app.on('web-contents-created', (_e, wc) => {
    if (wc.getType() !== 'webview') return;
    wc.setWindowOpenHandler(({ url }) => { if (!allowed(url)) shell.openExternal(url); return { action: 'deny' }; });
    wc.on('will-navigate', (ev, url) => { if (!allowed(url)) { ev.preventDefault(); shell.openExternal(url); } });
  });
  if (app.isPackaged) checkUpdates();
});
app.on('before-quit', () => { quitting = true; try { hook && hook.uIOhook.stop(); } catch { } try { globalShortcut.unregisterAll(); } catch { } });
app.on('window-all-closed', () => {});
// macOS: clicking the Dock icon brings the window back
app.on('activate', () => { if (win) { win.show(); win.focus(); } });
