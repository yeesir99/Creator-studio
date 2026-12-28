// Creator Studio 桌面外壳（Electron 主进程）
// 职责：① 拉起内置 Next 服务（server.js）② 打开窗口 ③ 自动更新（GitHub Releases）
// 运行环境：打包后 APP_ROOT = resources/app；开发时 = 仓库根（npm run exe:dev）
const { app, BrowserWindow, dialog, Menu, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

app.setName('Creator Studio');
app.setAppUserModelId('com.yeesir99.creatorstudio');

const IS_PACKAGED = app.isPackaged;
const APP_ROOT = IS_PACKAGED ? path.join(process.resourcesPath, 'app') : path.join(__dirname, '..');
const USER_DATA = app.getPath('userData');
const CONFIG_PATH = path.join(USER_DATA, 'config.json');
const DATA_DIR = path.join(USER_DATA, 'data');
const LOG_DIR = path.join(USER_DATA, 'logs');
const LAUNCHER_LOG = path.join(LOG_DIR, 'launcher.log');

let win = null;
let serverProc = null;
let serverPort = 0;
let serverUrl = '';
let manualCheck = false;
let updateState = 'idle'; // idle | checking | downloading | downloaded

function log(...args) {
  const line = `[${new Date().toISOString()}] ${args.join(' ')}`;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true });
    fs.appendFileSync(LAUNCHER_LOG, line + '\n');
  } catch { /* 日志失败不影响主流程 */ }
  console.log(line);
}

function ensureDirs() {
  fs.mkdirSync(LOG_DIR, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 首次运行：把随包携带的 config.example.json 复制成用户目录下的 config.json
function ensureConfig() {
  if (fs.existsSync(CONFIG_PATH)) return;
  const example = path.join(APP_ROOT, 'config.example.json');
  if (fs.existsSync(example)) {
    fs.copyFileSync(example, CONFIG_PATH);
    log('已初始化配置:', CONFIG_PATH);
  }
}

function readPort() {
  try {
    const cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    const p = Number(cfg?.server?.port);
    if (Number.isInteger(p) && p > 0 && p < 65536) return p;
  } catch { /* 配置缺失/损坏时回落到默认端口 */ }
  return 4600;
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, '127.0.0.1');
  });
}

async function pickPort(preferred) {
  if (await isPortFree(preferred)) return preferred;
  for (let p = preferred + 1; p < preferred + 50; p++) {
    if (await isPortFree(p)) return p;
  }
  throw new Error(`端口 ${preferred} 起连续 50 个端口都被占用，无法启动`);
}

function waitForHealth(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const tick = () => {
      const req = http.get(url + '/api/health', { timeout: 3000 }, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        retry();
      });
      req.on('error', retry);
      req.on('timeout', () => { req.destroy(); retry(); });
    };
    const retry = () => {
      if (Date.now() > deadline) return reject(new Error('本地服务启动超时（' + Math.round(timeoutMs / 1000) + ' 秒）'));
      setTimeout(tick, 700);
    };
    tick();
  });
}

function nodeRuntime() {
  // 优先用随包携带的官方 Node（与开发/CI 版本一致）；缺失时退回 Electron 自带的 Node
  const bundled = path.join(process.resourcesPath, 'runtime', 'node.exe');
  if (IS_PACKAGED && fs.existsSync(bundled)) return { exe: bundled, env: {} };
  return { exe: process.execPath, env: { ELECTRON_RUN_AS_NODE: '1' } };
}

function startServer(port) {
  const rt = nodeRuntime();
  const serverJs = path.join(APP_ROOT, 'server.js');
  const out = fs.openSync(path.join(LOG_DIR, 'server.log'), 'a');
  const err = fs.openSync(path.join(LOG_DIR, 'server.err.log'), 'a');
  const env = {
    ...process.env,
    ...rt.env,
    NODE_ENV: 'production',
    PORT: String(port),
    HOST: '127.0.0.1',
    IC_CONFIG: CONFIG_PATH,
    IC_DATA_DIR: DATA_DIR,
    NODE_OPTIONS: '--max-old-space-size=8192',
    NEXT_TELEMETRY_DISABLED: '1',
  };
  serverProc = spawn(rt.exe, [serverJs], { cwd: APP_ROOT, env, stdio: ['ignore', out, err], windowsHide: true });
  log('已启动本地服务 pid=' + serverProc.pid + ' 运行时=' + rt.exe + ' 端口=' + port);
  serverProc.on('exit', (code, signal) => {
    log('本地服务退出 code=' + code + ' signal=' + signal);
    if (!app.isQuitting && code !== 0) {
      dialog.showErrorBox('本地服务已退出', `Creator Studio 的后台服务异常退出（code=${code}）。\n请查看日志：${path.join(LOG_DIR, 'server.err.log')}`);
    }
  });
  return serverProc;
}

function stopServer() {
  if (!serverProc || serverProc.killed) return;
  const pid = serverProc.pid;
  try {
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true });
    else serverProc.kill('SIGTERM');
  } catch (e) {
    log('停止服务失败:', e.message);
  }
  serverProc = null;
}

const LOADING_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Creator Studio</title>
<style>html,body{height:100%;margin:0;background:#0b0f14;color:#c9d4e0;font:15px/1.6 "Segoe UI","Microsoft YaHei",sans-serif;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px}
.dot{width:34px;height:34px;border:3px solid #23303d;border-top-color:#5ba8ff;border-radius:50%;animation:spin 1s linear infinite}@keyframes spin{to{transform:rotate(360deg)}}</style></head>
<body><div class="dot"></div><div>正在启动本地服务，请稍候…</div><div style="opacity:.55;font-size:13px">首次启动需要几秒，之后会快很多</div></body></html>`;

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: '#0b0f14',
    title: 'Creator Studio',
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => win.show());
  // 外链一律交给系统浏览器，不在应用内开新窗口
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url) && !url.startsWith(serverUrl)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (serverUrl && url.startsWith(serverUrl)) return;
    if (/^https?:\/\//i.test(url)) { e.preventDefault(); shell.openExternal(url); }
  });
  win.on('closed', () => { win = null; });
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(LOADING_HTML));
}

function buildMenu() {
  const template = [
    { label: '文件', submenu: [
      { label: '打开数据目录', click: () => shell.openPath(DATA_DIR) },
      { label: '打开日志目录', click: () => shell.openPath(LOG_DIR) },
      { type: 'separator' },
      { label: '退出', role: 'quit' },
    ] },
    { label: '编辑', submenu: [
      { label: '撤销', role: 'undo' }, { label: '重做', role: 'redo' }, { type: 'separator' },
      { label: '剪切', role: 'cut' }, { label: '复制', role: 'copy' }, { label: '粘贴', role: 'paste' }, { label: '全选', role: 'selectAll' },
    ] },
    { label: '视图', submenu: [
      { label: '刷新', role: 'reload' }, { label: '强制刷新', role: 'forceReload' },
      { label: '开发者工具', role: 'toggleDevTools' }, { type: 'separator' },
      { label: '放大', role: 'zoomIn' }, { label: '缩小', role: 'zoomOut' }, { label: '重置缩放', role: 'resetZoom' },
      { type: 'separator' }, { label: '全屏', role: 'togglefullscreen' },
    ] },
    { label: '帮助', submenu: [
      { label: '检查更新', click: () => checkForUpdates(true) },
      { label: '关于', click: () => dialog.showMessageBox(win, {
        type: 'info', title: '关于', message: 'Creator Studio',
        detail: `版本 ${app.getVersion()}\n服务地址 ${serverUrl || '(启动中)'}\n数据目录 ${DATA_DIR}`,
      }) },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function setupUpdater() {
  autoUpdater.autoDownload = false;          // 先问用户，再下载
  autoUpdater.autoInstallOnAppQuit = true;   // 用户选「退出时安装」时，退出即安装
  autoUpdater.logger = {
    info: (...a) => log('[updater]', ...a),
    warn: (...a) => log('[updater:warn]', ...a),
    error: (...a) => log('[updater:error]', ...a),
  };

  autoUpdater.on('update-available', async (info) => {
    updateState = 'idle';
    const r = await dialog.showMessageBox(win, {
      type: 'info',
      title: '发现新版本',
      message: `发现新版本 v${info.version}（当前 v${app.getVersion()}）`,
      detail: '是否现在下载更新？下载完成后会再提示重启安装。',
      buttons: ['下载更新', '稍后'],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response === 0) {
      updateState = 'downloading';
      if (win) win.setTitle(`Creator Studio — 正在下载更新 v${info.version}`);
      autoUpdater.downloadUpdate().catch((e) => {
        updateState = 'idle';
        if (win) win.setTitle('Creator Studio');
        dialog.showErrorBox('下载更新失败', String(e?.message || e));
      });
    }
  });

  autoUpdater.on('update-not-available', () => {
    updateState = 'idle';
    if (manualCheck) dialog.showMessageBox(win, { type: 'info', title: '检查更新', message: '当前已是最新版本', detail: `版本 v${app.getVersion()}` });
    manualCheck = false;
  });

  autoUpdater.on('download-progress', (p) => {
    if (win) win.setTitle(`Creator Studio — 正在下载更新 ${Math.round(p.percent)}%`);
  });

  autoUpdater.on('update-downloaded', async (info) => {
    updateState = 'downloaded';
    if (win) win.setTitle('Creator Studio');
    const r = await dialog.showMessageBox(win, {
      type: 'info',
      title: '更新已下载',
      message: `新版本 v${info.version} 已下载完成`,
      detail: '立即重启并安装？（选「退出时安装」则关闭程序时自动安装）',
      buttons: ['立即重启并安装', '退出时安装'],
      defaultId: 0,
      cancelId: 1,
    });
    if (r.response === 0) {
      app.isQuitting = true;
      stopServer();
      autoUpdater.quitAndInstall();
    }
  });

  autoUpdater.on('error', (e) => {
    updateState = 'idle';
    if (win) win.setTitle('Creator Studio');
    log('[updater:error]', String(e?.message || e));
    if (manualCheck) dialog.showMessageBox(win, { type: 'error', title: '检查更新失败', message: '无法检查更新', detail: String(e?.message || e) });
    manualCheck = false;
  });
}

async function checkForUpdates(manual = false) {
  if (!IS_PACKAGED) {
    if (manual) dialog.showMessageBox(win, { type: 'info', title: '检查更新', message: '开发模式不检查更新' });
    return;
  }
  if (updateState === 'downloading' || updateState === 'downloaded') return;
  manualCheck = manual;
  updateState = 'checking';
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    updateState = 'idle';
    log('检查更新失败:', e?.message || e);
    if (manual) dialog.showMessageBox(win, { type: 'error', title: '检查更新失败', message: '无法检查更新', detail: String(e?.message || e) });
  }
}

async function main() {
  ensureDirs();
  ensureConfig();

  // 单实例：第二次启动只把已有窗口拉到前台
  if (!app.requestSingleInstanceLock()) { app.quit(); return; }
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

  createWindow();
  buildMenu();
  setupUpdater();

  try {
    serverPort = await pickPort(readPort());
    serverUrl = `http://127.0.0.1:${serverPort}`;
    startServer(serverPort);
    await waitForHealth(serverUrl, 180000);
    log('服务就绪:', serverUrl);
    if (win) win.loadURL(serverUrl);
  } catch (e) {
    log('启动失败:', e?.message || e);
    dialog.showErrorBox('启动失败', String(e?.message || e) + `\n\n日志目录：${LOG_DIR}`);
    app.quit();
    return;
  }

  // 启动 5 秒后静默检查一次；之后每 4 小时一次
  setTimeout(() => checkForUpdates(false), 5000);
  setInterval(() => checkForUpdates(false), 4 * 60 * 60 * 1000);
}

app.on('before-quit', () => { app.isQuitting = true; stopServer(); });
app.on('window-all-closed', () => { app.isQuitting = true; stopServer(); app.quit(); });

main();
