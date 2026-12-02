'use strict';
const { app, BrowserWindow, ipcMain, shell, session, dialog } = require('electron');
const path = require('path');
const logger = require('./src/logger');
const settings = require('./src/settings');
const accounts = require('./src/accounts');
const roblox = require('./src/roblox');
const updater = require('./src/updater');
const auth = require('./src/auth');
const notifier = require('./src/notifier');
const winMgr = require('./src/windows');
const cookies = require('./src/cookies');

let mainWindow = null;
let loginWindow = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 1024,
    minHeight: 640,
    frame: false,
    backgroundColor: '#140707',
    title: 'Nekojom',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.on('maximize', () => mainWindow && mainWindow.webContents.send('window:maximized', true));
  mainWindow.on('unmaximize', () => mainWindow && mainWindow.webContents.send('window:maximized', false));
}

app.whenReady().then(() => {
  logger.init(app.getPath('userData'));
  settings.init();
  accounts.init();
  winMgr.init(app.getPath('userData'));

  logger.onLog((entry) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('log', entry);
    }
  });

  roblox.setProcessListener((list) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('processes', list);
    }
  });
  roblox.startPolling();
  roblox.startAntiAfk();

  createWindow();
  logger.success(`Nekojom v${app.getVersion()} พร้อมใช้งาน`);

  // เช็คอัปเดตตอนเปิด (ถ้าเปิดไว้)
  if (settings.get().autoUpdate) {
    updater.checkForUpdates().then((r) => {
      if (r.ok && r.hasUpdate && mainWindow) {
        mainWindow.webContents.send('update-available', r);
        logger.warn(`มีอัปเดตใหม่ v${r.latest} (ปัจจุบัน v${r.current})`);
      }
    }).catch(() => {});
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  roblox.stopPolling();
  roblox.stopAntiAfk();
  if (process.platform !== 'darwin') app.quit();
});

// ---------- Window controls ----------
ipcMain.handle('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.handle('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize(); else mainWindow.maximize();
});
ipcMain.handle('window:close', () => mainWindow && mainWindow.close());
ipcMain.handle('window:isMaximized', () => mainWindow ? mainWindow.isMaximized() : false);

// ---------- Settings ----------
ipcMain.handle('settings:get', () => settings.get());
ipcMain.handle('settings:save', (_e, next) => {
  const saved = settings.save(next);
  roblox.startAntiAfk();
  logger.info('บันทึก Settings แล้ว');
  return saved;
});

// ---------- Accounts ----------
ipcMain.handle('accounts:list', () => accounts.list());
ipcMain.handle('accounts:addCookie', async (_e, cookie, extra) => {
  try { return { ok: true, account: await accounts.addFromCookie(cookie, extra || {}) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('accounts:addCredentials', async (_e, username, password, extra) => {
  try { return { ok: true, account: await accounts.addFromCredentials(username, password, extra || {}) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('accounts:setCookie', async (_e, id, cookie) => {
  try { return { ok: true, account: await accounts.setCookieForAccount(id, cookie) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('accounts:update', (_e, id, patch) => accounts.update(id, patch));
ipcMain.handle('accounts:remove', (_e, id) => { accounts.remove(id); return accounts.list(); });
ipcMain.handle('accounts:checkAll', async () => {
  try {
    const list = await accounts.checkAll();
    const expired = list.filter((a) => a.status === 'expired');
    if (expired.length) {
      notifier.notify('cookie', {
        description: `ตรวจพบ Cookie หมดอายุ ${expired.length} บัญชี`,
        fields: [{ name: 'บัญชี', value: expired.slice(0, 10).map((a) => a.username).join(', ').slice(0, 1000) }]
      });
    }
    return { ok: true, accounts: list };
  }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('accounts:lookup', async (_e, username) => {
  try { return { ok: true, user: await accounts.lookupByUsername(username) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

// ---------- Groups ----------
ipcMain.handle('groups:list', () => accounts.listGroups());
ipcMain.handle('groups:add', (_e, name, ids) => accounts.addGroup(name, ids));
ipcMain.handle('groups:remove', (_e, id) => { accounts.removeGroup(id); return accounts.listGroups(); });

// ---------- Roblox ----------
ipcMain.handle('roblox:findExe', () => roblox.findRobloxExe(settings.get().robloxExePath));
ipcMain.handle('roblox:launch', async (_e, accountId, opts) => {
  const acc = accounts.getById(accountId);
  if (!acc) return { ok: false, error: 'ไม่พบบัญชี' };
  roblox.beginManualLaunch(accountId);
  try {
    const plain = { ...acc, placeId: acc.placeId, jobId: acc.jobId };
    await roblox.launchAccount(plain, opts || {});
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('roblox:launchMany', async (_e, accountIds, opts) => {
  const s = settings.get();
  const delay = Math.max(0, parseInt(s.launchDelayMs, 10) || 3000);
  let ok = 0;
  for (const id of accountIds) {
    const acc = accounts.getById(id);
    if (!acc) continue;
    roblox.beginManualLaunch(id);
    try { await roblox.launchAccount({ ...acc }, opts || {}); ok++; } catch (e) { logger.error(e.message); }
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }
  return { ok: true, launched: ok };
});
ipcMain.handle('roblox:stop', (_e, accountId) => { roblox.stopAccount(accountId); return { ok: true }; });
ipcMain.handle('roblox:relaunch', async (_e, accountId) => {
  try { await roblox.relaunchAccount(accountId); return { ok: true }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('roblox:launchAllDoubled', async (_e, ids) => {
  // เปิดไอดีเดิมซ้ำทุกตัว (สำหรับคนที่อยากได้ 2 จอต่อบัญชี)
  const s = settings.get();
  const delay = Math.max(0, parseInt(s.launchDelayMs, 10) || 3000);
  let ok = 0;
  for (const id of ids) {
    try { roblox.beginManualLaunch(id); await roblox.relaunchAccount(id); ok++; } catch (e) { logger.error(e.message); }
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
  }
  return { ok: true, launched: ok };
});
// ---------- Discord ----------
ipcMain.handle('notify:test', () => notifier.test());
ipcMain.handle('notify:send', (_e, type, data) => notifier.notify(type, data || {}));

// ---------- Windows (ขนาดหน้าต่าง / จัดจอ) ----------
ipcMain.handle('windows:tile', async (_e, columns) => {
  const live = await roblox.listRobloxProcesses();
  const pids = live.map((p) => p.Id);
  if (!pids.length) return { ok: false, error: 'ไม่มีหน้าต่าง Roblox ให้จัด' };
  const cols = columns || settings.get().tileColumns || 2;
  const n = await winMgr.tileWindows(pids, cols);
  logger.success(`จัดหน้าต่าง Roblox ${n} จอ (${cols} คอลัมน์)`);
  notifier.notify('tile', { description: `จัดหน้าต่าง ${n} จอ (${cols} คอลัมน์)` });
  return { ok: true, count: n, columns: cols };
});
ipcMain.handle('windows:minimize', (_e, pid) => winMgr.minimizeWindow(pid));
ipcMain.handle('windows:focus', (_e, pid) => winMgr.focusWindow(pid));
ipcMain.handle('windows:list', async () => {
  const live = await roblox.listRobloxProcesses();
  const bounds = await winMgr.captureWindows(live);
  return { processes: live, bounds };
});
ipcMain.handle('windows:saveBounds', async () => {
  const live = await roblox.listRobloxProcesses();
  const list = await winMgr.captureWindows(live);
  let n = 0;
  for (const w of list) {
    for (const m of roblox.getLaunched()) {
      if ((m.pids || []).includes(w.pid)) {
        const acc = accounts.getById(m.accountId) || { username: m.username, userId: m.userId };
        winMgr.setBounds(acc, { x: w.x, y: w.y, w: w.w, h: w.h });
        n++;
      }
    }
  }
  return { ok: true, saved: n };
});

// ---------- Cookies ----------
ipcMain.handle('cookies:clear', async () => {
  try { return { ok: true, ...(await cookies.clearRobloxCookies({ backup: true, alsoLogs: settings.get().clearCookiesAlsoLogs })) }; }
  catch (e) { return { ok: false, error: e.message }; }
});

// ---------- Rejoin state ----------
ipcMain.handle('rejoin:state', () => {
  const out = {};
  for (const m of roblox.getLaunched()) {
    const st = roblox.rejoinState.get(m.accountId);
    if (st) out[m.accountId] = { ...st };
  }
  return out;
});
ipcMain.handle('rejoin:reset', (_e, accountId) => { roblox.resetRejoinState(accountId); return { ok: true }; });

ipcMain.handle('roblox:diagnose', async () => {
  try { return { ok: true, ...(await roblox.diagnose()) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('auth:verify', async (_e, accountId) => {
  try {
    const cookie = accounts.getCookiePlain(accountId);
    if (!cookie) return { ok: false, error: 'บัญชีนี้ยังไม่มี Cookie' };
    const r = await auth.verifyAuth(cookie);
    const user = await auth.getAuthenticatedUser(cookie);
    return { ok: true, user, ticket: String(r.ticket).slice(0, 8) + '...' };
  } catch (e) {
    const acc = accounts.getById(accountId);
    if (/หมดอายุ|ถูกยกเลิก|ไม่ถูกต้อง|Cookie/i.test(e.message)) {
      accounts.update(accountId, { status: 'expired' });
      notifier.notify('cookie', {
        description: 'Cookie ใช้ไม่ได้แล้ว — ต้องล็อกอินใหม่',
        fields: [
          { name: 'บัญชี', value: acc ? acc.username : String(accountId), inline: true },
          { name: 'สาเหตุ', value: String(e.message).slice(0, 200) }
        ]
      });
    }
    return { ok: false, error: e.message };
  }
});
ipcMain.handle('roblox:killAll', async () => { await roblox.killAllRoblox(); return { ok: true }; });
ipcMain.handle('roblox:processes', () => roblox.listRobloxProcesses());
ipcMain.handle('roblox:launched', () => roblox.getLaunched());
ipcMain.handle('roblox:applyFps', (_e, fps) => {
  try { const cap = roblox.applyFpsLock(fps); return { ok: true, cap }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('roblox:applyCpuRam', async (_e, pids) => {
  try { const n = await roblox.applyCpuRamLock(pids || []); return { ok: true, count: n }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('roblox:checkCaptcha', async () => {
  try { return { ok: true, ...(await roblox.checkCaptcha()) }; }
  catch (e) { return { ok: false, error: e.message }; }
});
ipcMain.handle('roblox:rejoinLink', (_e, placeId, jobId) => {
  const link = roblox.buildDeepLink({ placeId, jobId });
  shell.openExternal(link);
  logger.info(`Rejoin: ${link}`);
  return { ok: true, link };
});

// ---------- Browser Login (รับ Cookie อัตโนมัติ) ----------
ipcMain.handle('login:openBrowser', (_e, accountId) => {
  if (loginWindow) { loginWindow.focus(); return { ok: true }; }
  loginWindow = new BrowserWindow({
    width: 480, height: 640, title: 'Nekojom - Roblox Login',
    parent: mainWindow, modal: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  loginWindow.loadURL('https://www.roblox.com/login');
  logger.info('เปิดหน้าต่าง Login Roblox — กรุณาเข้าสู่ระบบ (รวม Captcha/2FA ถ้ามี)');
  loginWindow.webContents.session.cookies.on('changed', async (_event, cookie, removed) => {
    if (removed) return;
    if (cookie.name === '.ROBLOSECURITY' && /roblox\.com$/.test(cookie.domain)) {
      try {
        if (accountId) {
          await accounts.setCookieForAccount(accountId, cookie.value);
        } else {
          await accounts.addFromCookie(cookie.value);
        }
        if (mainWindow) mainWindow.webContents.send('accounts:changed', accounts.list());
        logger.success('รับ Cookie จากเบราว์เซอร์สำเร็จ');
        if (loginWindow) loginWindow.close();
      } catch (e) { logger.warn('รับ Cookie แล้วแต่ตรวจสอบไม่ผ่าน: ' + e.message); }
    }
  });
  loginWindow.on('closed', () => { loginWindow = null; });
  return { ok: true };
});

// ---------- Updater ----------
ipcMain.handle('update:check', async () => updater.checkForUpdates());
ipcMain.handle('update:install', async (_e, url) => {
  try {
    await updater.downloadAndInstall(url, (pct) => {
      if (mainWindow) mainWindow.webContents.send('update:progress', pct);
    });
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
});

// ---------- Logs ----------
ipcMain.handle('logs:get', () => logger.getBuffer());
ipcMain.handle('logs:clear', () => { logger.clearBuffer(); return { ok: true }; });
ipcMain.handle('logs:export', async () => {
  const file = logger.getLogFile();
  if (file) shell.showItemInFolder(file);
  return { ok: true, file };
});

// ---------- Misc ----------
ipcMain.handle('app:version', () => app.getVersion());
ipcMain.handle('app:openExternal', (_e, url) => shell.openExternal(url));
ipcMain.handle('app:pickFile', async (_e, filters) => {
  const r = await dialog.showOpenDialog(mainWindow, { properties: ['openFile'], filters: filters || [] });
  return r.canceled ? null : r.filePaths[0];
});
