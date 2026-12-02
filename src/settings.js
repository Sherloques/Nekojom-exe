'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const logger = require('./logger');

const DEFAULTS = {
  version: '1.3.0',
  robloxExePath: '',            // auto-detect if empty
  launchMethod: 'deeplink',     // 'deeplink' | 'exe'
  launchDelayMs: 3000,          // stagger between launches
  defaultPlaceId: '',            // เกมที่จะเข้าถ้าไม่ได้ระบุในบัญชี
  multiInstance: true,          // จับ singleton ให้เปิดหลายจอได้
  preventDuplicate: true,       // เปิดบัญชีเดิมซ้ำ = ปิดจอเก่าแล้วเปิดใหม่
  // ---- Auto Rejoin (ละเอียด) ----
  autoRejoin: false,
  rejoinDelaySec: 5,            // หน่วงฐานก่อนกลับเข้า
  rejoinJitterSec: 3,           // สุ่มเพิ่ม 0..N วินาที (กันกลับพร้อมกันหมด)
  rejoinMaxAttempts: 0,         // 0 = ไม่จำกัด
  rejoinBackoff: true,          // หน่วงเพิ่มขึ้นเมื่อหลุดซ้ำ ๆ
  rejoinMaxDelaySec: 300,       // เพดานหน่วง
  rejoinOnlyAfterSec: 20,       // ต้องเล่นอย่างน้อย N วิก่อนหลุด ถึงจะนับเป็นการหลุดจริง
  rejoinSameServer: true,       // กลับเซิร์ฟเวอร์เดิม (JobId เดิม)
  rejoinMaxConcurrent: 3,       // เปิดกลับพร้อมกันสูงสุดกี่จอต่อรอบ
  rejoinResetAfterMin: 30,      // ถ้าเล่นต่อเนื่องเกิน N นาที ให้รีเซ็ตจำนวนครั้งที่พยายาม
  antiAfk: false,
  antiAfkIntervalSec: 120,
  captchaCheck: true,
  captchaPauseRejoin: true,
  fpsLockEnabled: false,
  fpsCap: 60,
  cpuLockEnabled: false,
  cpuCores: 2,
  cpuPriority: 'BelowNormal',   // Idle | BelowNormal | Normal
  ramLockEnabled: false,
  ramLimitMB: 2048,
  // ---- Discord Notification ----
  discordWebhookUrl: '',
  notifyOnLaunch: true,
  notifyOnRejoin: true,
  notifyOnCrash: true,
  notifyOnCaptcha: true,
  notifyOnCookieExpired: true,
  notifyMentionRoleId: '',

  // ---- Cookies ----
  clearCookiesOnRun: true,      // ล้าง RobloxCookies.dat/appStorage.json ก่อนเปิดเกมทุกครั้ง
  clearCookiesAlsoLogs: false,  // ล้าง log ของ Roblox ด้วย
  keepCookieBackup: true,       // เก็บ .bak ไว้กู้คืน

  // ---- Window ----
  rememberWindow: true,         // จำขนาด/ตำแหน่งหน้าต่าง Roblox ต่อบัญชี
  tileColumns: 2,               // จำนวนคอลัมน์ตอนจัดหน้าต่าง

  autoUpdate: true,
  updateUrl: 'https://api.github.com/repos/Nekojom/Nekojom/releases/latest',
  theme: 'dark',
  lastSaved: null
};

let settings = { ...DEFAULTS };
let settingsFile = null;

function init() {
  settingsFile = path.join(app.getPath('userData'), 'settings.json');
  load();
}

function load() {
  try {
    if (settingsFile && fs.existsSync(settingsFile)) {
      const raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
      settings = { ...DEFAULTS, ...raw };
    }
  } catch (e) {
    logger.warn('โหลด Settings ไม่ได้ ใช้ค่าเริ่มต้น: ' + e.message);
  }
}

function save(next) {
  if (next) settings = { ...settings, ...next };
  settings.lastSaved = new Date().toISOString();
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
  } catch (e) {
    logger.error('บันทึก Settings ไม่ได้: ' + e.message);
  }
  return settings;
}

function get() { return { ...settings }; }

module.exports = { init, load, save, get, DEFAULTS };
