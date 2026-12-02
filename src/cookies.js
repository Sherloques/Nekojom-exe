'use strict';
// ---------------------------------------------------------------------------
// cookies.js — ล้าง cookie/session ที่ Roblox เก็บในเครื่อง ก่อนเปิดเกมทุกครั้ง
// ไฟล์ที่ Roblox ใช้ร่วมกันทุกจอ (ทำให้จอเก่าหลุด/สลับบัญชี):
//   %LOCALAPPDATA%\Roblox\LocalStorage\RobloxCookies.dat
//   %LOCALAPPDATA%\Roblox\LocalStorage\appStorage.json
//   %LOCALAPPDATA%\Roblox\LocalStorage\*.dat / Cookies / Network\Cookies
// เราไม่ให้ Roblox ใช้ cookie เก่าเลย เพราะทุกจอได้ ticket ของบัญชีตัวเองจาก Nekojom
// ---------------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const logger = require('./logger');

function localAppData() {
  return process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
}

function targets() {
  const root = path.join(localAppData(), 'Roblox', 'LocalStorage');
  return {
    root,
    files: [
      path.join(root, 'RobloxCookies.dat'),
      path.join(root, 'appStorage.json'),
      path.join(root, 'appStorage.dat'),
      path.join(root, 'RobloxCookies.json'),
      path.join(root, 'Network', 'Cookies'),
      path.join(root, 'Network', 'Cookies-journal')
    ]
  };
}

function lookForProcesses() {
  // ถ้า Roblox เปิดอยู่ ไฟล์มักถูกล็อก — ต้องปิดก่อน
  return [];
}

/**
 * ล้าง cookie ของ Roblox
 * @param {object} opts { backup:boolean, alsoLogs:boolean, killFirst:Function }
 */
async function clearRobloxCookies(opts = {}) {
  const { files, root } = targets();
  const result = { cleared: [], skipped: [], backupDir: null, errors: [] };

  if (opts.killFirst) {
    try { await opts.killFirst(); } catch (_) {}
  }

  if (!fs.existsSync(root)) {
    logger.info('ไม่พบโฟลเดอร์ LocalStorage ของ Roblox (ยังไม่เคยเปิดเกม) — ข้ามการล้าง cookie');
    return result;
  }

  const backupDir = opts.backup ? path.join(root, '_nekojom_backup', new Date().toISOString().replace(/[:.]/g, '-')) : null;
  if (backupDir) { try { fs.mkdirSync(backupDir, { recursive: true }); } catch (_) {} }

  for (const f of files) {
    if (!fs.existsSync(f)) { continue; }
    try {
      if (backupDir) {
        try { fs.copyFileSync(f, path.join(backupDir, path.basename(f))); } catch (_) {}
      }
      fs.rmSync(f, { force: true });
      result.cleared.push(f);
      logger.info('ล้าง cookie: ' + f);
    } catch (e) {
      result.skipped.push(f);
      result.errors.push(`${path.basename(f)}: ${e.message}`);
      logger.warn(`ล้าง ${path.basename(f)} ไม่ได้ (อาจถูกเกมล็อกอยู่): ${e.message}`);
    }
  }

  // ล้างโฟลเดอร์ log ของ Roblox (ถ้าเลือก)
  if (opts.alsoLogs) {
    const logsDir = path.join(localAppData(), 'Roblox', 'logs');
    try {
      if (fs.existsSync(logsDir)) {
        for (const name of fs.readdirSync(logsDir)) {
          if (/\.log$/i.test(name)) {
            try { fs.rmSync(path.join(logsDir, name), { force: true }); result.cleared.push(path.join(logsDir, name)); } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  if (backupDir) result.backupDir = backupDir;
  logger.success(`ล้าง Roblox cookie แล้ว ${result.cleared.length} ไฟล์${result.skipped.length ? ` (ข้าม ${result.skipped.length})` : ''}`);
  return result;
}

module.exports = { clearRobloxCookies, targets };
