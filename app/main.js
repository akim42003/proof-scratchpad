// Desktop app: runs server.js and shows it in its own window, with its own storage, separate from
// your browser. The server runs as its own process group, so quitting also stops anything it
// started (claude, Lean compiles, MCP servers).
'use strict';
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'), net = require('net'), os = require('os'), path = require('path');

const ROOT = path.join(__dirname, '..');
// A packaged app is built with app/paths.json naming the repo's projects/, lean/ and mcp.json,
// so it works on the same folders as `node server.js`. Run from the repo, those are the defaults.
let PATHS = {};
try { PATHS = JSON.parse(fs.readFileSync(path.join(__dirname, 'paths.json'), 'utf8')); } catch (e) {}
const PREFERRED_PORT = 8766;   // not 8765, so `node server.js` can run beside the app
let server = null, port = 0, win = null, quitting = false;

// Apps opened from the Dock get a bare PATH, without the folders claude, lake, uv and npx live in.
// Ask the login shell for the real one.
function shellPath() {
  try {
    const out = execFileSync(process.env.SHELL || '/bin/zsh', ['-ilc', 'printf "__PATH__%s__PATH__" "$PATH"'], {encoding: 'utf8', timeout: 8000});
    const m = out.match(/__PATH__(.*)__PATH__/);
    if (m && m[1]) return m[1];
  } catch (e) {}
  const home = os.homedir();
  return [path.join(home, '.local/bin'), path.join(home, '.elan/bin'), '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].join(':');
}
function freePort(want) {
  return new Promise(resolve => {
    const s = net.createServer();
    s.once('error', () => { const t = net.createServer(); t.listen(0, '127.0.0.1', () => { const p = t.address().port; t.close(() => resolve(p)); }); });
    s.listen(want, '127.0.0.1', () => s.close(() => resolve(want)));
  });
}
const logFile = () => path.join(app.getPath('userData'), 'server.log');

async function startServer() {
  port = await freePort(PREFERRED_PORT);
  const env = Object.assign({}, process.env, {PATH: shellPath(), PORT: String(port), ELECTRON_RUN_AS_NODE: '1'});
  if (PATHS.projects) env.PROJECTS_DIR = PATHS.projects;
  if (PATHS.lean) env.LEAN_DIR = PATHS.lean;
  if (PATHS.mcp) env.MCP_CONFIG = PATHS.mcp;
  const log = fs.openSync(logFile(), 'a');
  // Electron's binary doubles as Node with ELECTRON_RUN_AS_NODE, so no separate Node is needed.
  server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {cwd: PATHS.root || ROOT, env, detached: true, stdio: ['ignore', log, log]});
  server.on('exit', code => {
    server = null;
    if (!quitting) dialog.showErrorBox('Proof Scratchpad', `The server stopped (code ${code}). Details are in ${logFile()}.`);
  });
  const origin = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) {
    try { const r = await fetch(origin + '/api/health'); if (r.ok) return origin; } catch (e) {}
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(`The server did not start. Details are in ${logFile()}.`);
}
function stopServer() {
  if (!server) return;
  try { process.kill(-server.pid, 'SIGTERM'); } catch (e) { try { server.kill(); } catch (e2) {} }
  server = null;
}

function createWindow(origin) {
  win = new BrowserWindow({
    width: 1200, height: 900, minWidth: 420, minHeight: 400, title: 'Proof Scratchpad',
    backgroundColor: '#eef1f5',
    webPreferences: {contextIsolation: true, nodeIntegration: false, sandbox: true},
  });
  // Links to anything but this server open in the default browser.
  win.webContents.setWindowOpenHandler(({url}) => { if (!url.startsWith(origin)) shell.openExternal(url); return {action: 'deny'}; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(origin)) { e.preventDefault(); shell.openExternal(url); } });
  win.loadURL(origin + '/');
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const folder = p => () => shell.openPath(p);
  const projects = PATHS.projects || path.join(ROOT, 'projects');
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    {role: 'appMenu'},
    {label: 'File', submenu: [
      {label: 'Open Projects Folder', click: folder(projects)},
      {label: 'Open Server Log', click: () => shell.openPath(logFile())},
      {type: 'separator'}, {role: 'close'},
    ]},
    {role: 'editMenu'},
    {label: 'View', submenu: [{role: 'reload'}, {role: 'forceReload'}, {role: 'toggleDevTools'}, {type: 'separator'},
      {role: 'resetZoom'}, {role: 'zoomIn'}, {role: 'zoomOut'}, {type: 'separator'}, {role: 'togglefullscreen'}]},
    {role: 'windowMenu'},
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    buildMenu();
    try { createWindow(await startServer()); }
    catch (e) { dialog.showErrorBox('Proof Scratchpad', e.message); quitting = true; stopServer(); app.quit(); }
    app.on('activate', () => { if (!win && server) createWindow(`http://127.0.0.1:${port}`); });
  });
  // One window is the whole app; closing it quits, so nothing keeps running unseen.
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => { quitting = true; stopServer(); });
}
