'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nekojom', {
  version: () => ipcRenderer.invoke('app:version'),
  minimize: () => ipcRenderer.invoke('window:minimize'),
  maximize: () => ipcRenderer.invoke('window:maximize'),
  close: () => ipcRenderer.invoke('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  onMaximized: (fn) => ipcRenderer.on('window:maximized', (_e, v) => fn(v)),

  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (next) => ipcRenderer.invoke('settings:save', next),

  listAccounts: () => ipcRenderer.invoke('accounts:list'),
  addCookie: (cookie, extra) => ipcRenderer.invoke('accounts:addCookie', cookie, extra),
  addCredentials: (u, p, extra) => ipcRenderer.invoke('accounts:addCredentials', u, p, extra),
  setCookie: (id, cookie) => ipcRenderer.invoke('accounts:setCookie', id, cookie),
  updateAccount: (id, patch) => ipcRenderer.invoke('accounts:update', id, patch),
  removeAccount: (id) => ipcRenderer.invoke('accounts:remove', id),
  checkAll: () => ipcRenderer.invoke('accounts:checkAll'),
  lookup: (u) => ipcRenderer.invoke('accounts:lookup', u),
  onAccountsChanged: (fn) => ipcRenderer.on('accounts:changed', (_e, list) => fn(list)),

  listGroups: () => ipcRenderer.invoke('groups:list'),
  addGroup: (name, ids) => ipcRenderer.invoke('groups:add', name, ids),
  removeGroup: (id) => ipcRenderer.invoke('groups:remove', id),

  findExe: () => ipcRenderer.invoke('roblox:findExe'),
  launch: (id, opts) => ipcRenderer.invoke('roblox:launch', id, opts),
  launchMany: (ids, opts) => ipcRenderer.invoke('roblox:launchMany', ids, opts),
  stop: (id) => ipcRenderer.invoke('roblox:stop', id),
  relaunch: (id) => ipcRenderer.invoke('roblox:relaunch', id),
  launchAllDoubled: (ids) => ipcRenderer.invoke('roblox:launchAllDoubled', ids),
  verifyAuth: (id) => ipcRenderer.invoke('auth:verify', id),
  diagnose: () => ipcRenderer.invoke('roblox:diagnose'),

  testWebhook: () => ipcRenderer.invoke('notify:test'),
  sendNotify: (type, data) => ipcRenderer.invoke('notify:send', type, data),

  tileWindows: (columns) => ipcRenderer.invoke('windows:tile', columns),
  minimizeWindow: (pid) => ipcRenderer.invoke('windows:minimize', pid),
  focusWindow: (pid) => ipcRenderer.invoke('windows:focus', pid),
  listWindows: () => ipcRenderer.invoke('windows:list'),
  saveBounds: () => ipcRenderer.invoke('windows:saveBounds'),

  clearCookies: () => ipcRenderer.invoke('cookies:clear'),
  rejoinState: () => ipcRenderer.invoke('rejoin:state'),
  resetRejoin: (id) => ipcRenderer.invoke('rejoin:reset', id),
  killAll: () => ipcRenderer.invoke('roblox:killAll'),
  processes: () => ipcRenderer.invoke('roblox:processes'),
  launched: () => ipcRenderer.invoke('roblox:launched'),
  applyFps: (fps) => ipcRenderer.invoke('roblox:applyFps', fps),
  applyCpuRam: (pids) => ipcRenderer.invoke('roblox:applyCpuRam', pids),
  checkCaptcha: () => ipcRenderer.invoke('roblox:checkCaptcha'),
  rejoin: (placeId, jobId) => ipcRenderer.invoke('roblox:rejoinLink', placeId, jobId),
  onProcesses: (fn) => ipcRenderer.on('processes', (_e, list) => fn(list)),

  openBrowserLogin: (accountId) => ipcRenderer.invoke('login:openBrowser', accountId),

  checkUpdate: () => ipcRenderer.invoke('update:check'),
  installUpdate: (url) => ipcRenderer.invoke('update:install', url),
  onUpdateAvailable: (fn) => ipcRenderer.on('update-available', (_e, r) => fn(r)),
  onUpdateProgress: (fn) => ipcRenderer.on('update:progress', (_e, pct) => fn(pct)),

  getLogs: () => ipcRenderer.invoke('logs:get'),
  clearLogs: () => ipcRenderer.invoke('logs:clear'),
  exportLogs: () => ipcRenderer.invoke('logs:export'),
  onLog: (fn) => ipcRenderer.on('log', (_e, entry) => fn(entry)),

  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  pickFile: (filters) => ipcRenderer.invoke('app:pickFile', filters)
});
