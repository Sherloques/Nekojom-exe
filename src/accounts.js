'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const { app, safeStorage } = require('electron');
const logger = require('./logger');

let accountsFile = null;
let groupsFile = null;
let accounts = [];
let groups = [];

function init() {
  const dir = app.getPath('userData');
  accountsFile = path.join(dir, 'accounts.json');
  groupsFile = path.join(dir, 'groups.json');
  load();
}

function load() {
  try {
    if (accountsFile && fs.existsSync(accountsFile)) {
      accounts = JSON.parse(fs.readFileSync(accountsFile, 'utf8'));
      if (!Array.isArray(accounts)) accounts = [];
    }
  } catch (e) { logger.warn('โหลดบัญชีไม่ได้: ' + e.message); accounts = []; }
  try {
    if (groupsFile && fs.existsSync(groupsFile)) {
      groups = JSON.parse(fs.readFileSync(groupsFile, 'utf8'));
      if (!Array.isArray(groups)) groups = [];
    }
  } catch (e) { groups = []; }
}

function persist() {
  try {
    fs.mkdirSync(path.dirname(accountsFile), { recursive: true });
    fs.writeFileSync(accountsFile, JSON.stringify(accounts, null, 2), 'utf8');
  } catch (e) { logger.error('บันทึกบัญชีไม่ได้: ' + e.message); }
}

function persistGroups() {
  try {
    fs.mkdirSync(path.dirname(groupsFile), { recursive: true });
    fs.writeFileSync(groupsFile, JSON.stringify(groups, null, 2), 'utf8');
  } catch (e) { logger.error('บันทึกกลุ่มไม่ได้: ' + e.message); }
}

// ---------- Encryption (DPAPI via safeStorage on Windows) ----------
function encryptSecret(plain) {
  if (!plain) return '';
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return 'enc:' + safeStorage.encryptString(plain).toString('base64');
    }
  } catch (e) { logger.warn('เข้ารหัสไม่ได้: ' + e.message); }
  // Fallback: base64 (เตือนว่าไม่ปลอดภัยเท่า DPAPI)
  return 'b64:' + Buffer.from(plain, 'utf8').toString('base64');
}

function decryptSecret(stored) {
  if (!stored) return '';
  try {
    if (stored.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
    }
    if (stored.startsWith('b64:')) {
      return Buffer.from(stored.slice(4), 'base64').toString('utf8');
    }
  } catch (e) { logger.warn('ถอดรหัสไม่ได้: ' + e.message); }
  return '';
}

// ---------- HTTP helper ----------
function httpsGetJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Nekojom/1.0', ...headers } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null, raw: data }); }
        catch (_) { resolve({ status: res.statusCode, body: null, raw: data }); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(new Error('หมดเวลาเชื่อมต่อ (timeout)')); });
  });
}

function httpsPostJson(url, payload, headers = {}) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const u = new URL(url);
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'Nekojom/1.0', ...headers }
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null, raw: data }); }
        catch (_) { resolve({ status: res.statusCode, body: null, raw: data }); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => { req.destroy(new Error('หมดเวลาเชื่อมต่อ (timeout)')); });
    req.write(body);
    req.end();
  });
}

// ---------- Roblox API ----------
async function validateCookie(cookie) {
  const clean = String(cookie || '').trim().replace(/^\.ROBLOSECURITY=/, '').trim();
  if (!clean) throw new Error('กรุณาวาง Cookie ก่อน');
  const res = await httpsGetJson('https://users.roblox.com/v1/users/authenticated', {
    'Cookie': `.ROBLOSECURITY=${clean}`
  });
  if (res.status === 200 && res.body && res.body.id) {
    return { id: res.body.id, username: res.body.name, displayName: res.body.displayName || res.body.name };
  }
  if (res.status === 401 || res.status === 403) {
    throw new Error('Cookie ไม่ถูกต้องหรือหมดอายุแล้ว (EXPIRED)');
  }
  throw new Error(`ตรวจสอบ Cookie ไม่สำเร็จ (HTTP ${res.status})`);
}

async function getAvatar(userId) {
  try {
    const res = await httpsGetJson(`https://thumbnails.roblox.com/v1/users/avatar-bust?userIds=${userId}&size=150x150&format=Png`);
    if (res.body && res.body.data && res.body.data[0] && res.body.data[0].imageUrl) {
      return res.body.data[0].imageUrl;
    }
  } catch (e) { logger.warn('ดึงรูปโปรไฟล์ไม่ได้: ' + e.message); }
  return '';
}

async function lookupByUsername(username) {
  // ลอง users-by-username ก่อน (ไม่ต้องใช้ cookie)
  try {
    const res = await httpsPostJson('https://users.roblox.com/v1/usernames/users-by-username', {
      usernames: [username], excludeBannedUsers: false
    });
    if (res.body && res.body.data && res.body.data[0]) {
      return { id: res.body.data[0].id, username: res.body.data[0].name, displayName: res.body.data[0].displayName || res.body.data[0].name };
    }
  } catch (_) {}
  // Fallback: search
  const res = await httpsGetJson(`https://users.roblox.com/v1/users/search?keyword=${encodeURIComponent(username)}&limit=1`);
  if (res.body && res.body.data && res.body.data[0]) {
    const u = res.body.data[0];
    return { id: u.id, username: u.name, displayName: u.displayName || u.name };
  }
  throw new Error('ไม่พบบัญชี Roblox ชื่อนี้');
}

// ---------- CRUD ----------
function list() {
  return accounts.map((a) => {
    const copy = { ...a };
    delete copy.cookieEnc; delete copy.passwordEnc;
    copy.hasCookie = !!a.cookieEnc;
    copy.hasPassword = !!a.passwordEnc;
    return copy;
  });
}

function getById(id) { return accounts.find((a) => a.id === id) || null; }

async function addFromCookie(cookie, extra = {}) {
  const info = await validateCookie(cookie);
  const avatarUrl = await getAvatar(info.id);
  const acc = {
    id: 'acc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    username: info.username,
    displayName: info.displayName,
    userId: info.id,
    avatarUrl,
    status: 'valid',
    cookieEnc: encryptSecret(cookie.trim().replace(/^\.ROBLOSECURITY=/, '')),
    passwordEnc: '',
    placeId: extra.placeId || '',
    jobId: extra.jobId || '',
    group: extra.group || '',
    fpsCap: extra.fpsCap || 0,
    createdAt: new Date().toISOString(),
    lastChecked: new Date().toISOString()
  };
  accounts.push(acc);
  persist();
  logger.success(`เพิ่มบัญชีจาก Cookie สำเร็จ: ${acc.username} (ID ${acc.userId})`);
  return list().find((a) => a.id === acc.id);
}

async function addFromCredentials(username, password, extra = {}) {
  // ค้นหา ID จากชื่อผู้ใช้ (ไม่ต้อง login)
  let info;
  try { info = await lookupByUsername(username); }
  catch (e) { throw new Error('ไม่พบผู้ใช้ "' + username + '": ' + e.message); }
  const avatarUrl = await getAvatar(info.id);
  const acc = {
    id: 'acc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    username: info.username,
    displayName: info.displayName,
    userId: info.id,
    avatarUrl,
    status: 'unknown',
    cookieEnc: '',
    passwordEnc: encryptSecret(password || ''),
    placeId: extra.placeId || '',
    jobId: extra.jobId || '',
    group: extra.group || '',
    fpsCap: extra.fpsCap || 0,
    createdAt: new Date().toISOString(),
    lastChecked: new Date().toISOString()
  };
  accounts.push(acc);
  persist();
  logger.success(`เพิ่มบัญชีด้วยชื่อผู้ใช้/รหัสผ่าน: ${acc.username} (ID ${acc.userId}) — กรุณา Login ผ่านเบราว์เซอร์เพื่อรับ Cookie`);
  return list().find((a) => a.id === acc.id);
}

async function setCookieForAccount(id, cookie) {
  const acc = getById(id);
  if (!acc) throw new Error('ไม่พบบัญชี');
  const info = await validateCookie(cookie);
  acc.cookieEnc = encryptSecret(cookie.trim().replace(/^\.ROBLOSECURITY=/, ''));
  acc.username = info.username;
  acc.displayName = info.displayName;
  acc.userId = info.id;
  acc.avatarUrl = await getAvatar(info.id);
  acc.status = 'valid';
  acc.lastChecked = new Date().toISOString();
  persist();
  logger.success(`อัปเดต Cookie สำเร็จ: ${acc.username}`);
  return list().find((a) => a.id === id);
}

function update(id, patch) {
  const acc = getById(id);
  if (!acc) return null;
  const allowed = ['displayName', 'placeId', 'jobId', 'group', 'fpsCap'];
  for (const k of allowed) if (patch[k] !== undefined) acc[k] = patch[k];
  persist();
  return list().find((a) => a.id === id);
}

function remove(id) {
  accounts = accounts.filter((a) => a.id !== id);
  persist();
  logger.info('ลบบัญชีแล้ว');
}

async function checkAll() {
  for (const acc of accounts) {
    const cookie = decryptSecret(acc.cookieEnc);
    if (!cookie) { acc.status = 'unknown'; continue; }
    try {
      const info = await validateCookie(cookie);
      acc.status = 'valid';
      acc.username = info.username;
      acc.userId = info.id;
      if (!acc.avatarUrl) acc.avatarUrl = await getAvatar(info.id);
    } catch (_) { acc.status = 'expired'; }
    acc.lastChecked = new Date().toISOString();
  }
  persist();
  logger.info('ตรวจสอบสถานะ Cookie ทั้งหมดแล้ว');
  return list();
}

function getCookiePlain(id) {
  const acc = getById(id);
  return acc ? decryptSecret(acc.cookieEnc) : '';
}

// ---------- Groups ----------
function listGroups() { return groups.map((g) => ({ ...g })); }
function addGroup(name, accountIds) {
  const g = { id: 'grp_' + Date.now().toString(36), name, accountIds: accountIds || [], createdAt: new Date().toISOString() };
  groups.push(g); persistGroups();
  logger.success(`สร้างกลุ่ม "${name}"`);
  return g;
}
function removeGroup(id) { groups = groups.filter((g) => g.id !== id); persistGroups(); }

module.exports = {
  init, list, getById, addFromCookie, addFromCredentials, setCookieForAccount,
  update, remove, checkAll, getCookiePlain, listGroups, addGroup, removeGroup,
  validateCookie, lookupByUsername, getAvatar, decryptSecret
};
