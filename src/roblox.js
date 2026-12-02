'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { shell } = require('electron');
const logger = require('./logger');
const settings = require('./settings');
const auth = require('./auth');
const accounts = require('./accounts');
const singleton = require('./singleton');
const notifier = require('./notifier');
const winMgr = require('./windows');
const cookies = require('./cookies');

// ติดตาม process ที่เรา launch: accountId -> { pids: [], startedAt, placeId, jobId, username }
const launched = new Map();
// ที่จับ mutex/pipe กัน Roblox ปิดจอเก่า (multi-instance)
let singletonHolders = [];
// สถานะ captcha ล่าสุด: pid -> bool
const captchaByPid = new Map();
let pollTimer = null;
let onProcessUpdate = null;
let antiAfkTimer = null;

function setProcessListener(fn) { onProcessUpdate = fn; }
function emitProcesses(list) { if (onProcessUpdate) { try { onProcessUpdate(list); } catch (_) {} } }

// ---------- หา RobloxPlayerBeta.exe ----------
function findRobloxExe(customPath) {
  const candidates = [];
  if (customPath) candidates.push(customPath);
  const localAppData = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  const versionsDir = path.join(localAppData, 'Roblox', 'Versions');
  try {
    if (fs.existsSync(versionsDir)) {
      const dirs = fs.readdirSync(versionsDir)
        .filter((d) => d.startsWith('version-'))
        .map((d) => path.join(versionsDir, d, 'RobloxPlayerBeta.exe'))
        .filter((p) => fs.existsSync(p));
      // เรียงตามเวลาแก้ไขล่าสุด
      dirs.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
      candidates.push(...dirs);
    }
  } catch (_) {}
  candidates.push(path.join(localAppData, 'Roblox', 'RobloxPlayerBeta.exe'));
  candidates.push('C:\\Program Files (x86)\\Roblox\\RobloxPlayerBeta.exe');
  candidates.push('C:\\Program Files\\Roblox\\RobloxPlayerBeta.exe');
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

// ---------- PowerShell helpers ----------
function runPowerShell(script, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const child = execFile('powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error((stderr || err.message || 'PowerShell error').toString().trim()));
        resolve(stdout.toString());
      });
    child.on('error', reject);
  });
}

async function listRobloxProcesses() {
  try {
    const out = await runPowerShell(
      "Get-Process RobloxPlayerBeta -ErrorAction SilentlyContinue | ForEach-Object { [PSCustomObject]@{ Id=$_.Id; CPU=[math]::Round($_.CPU,1); WS=[math]::Round($_.WorkingSet64/1MB,1); Title=$_.MainWindowTitle; Start=$_.StartTime.ToString('o') } } | ConvertTo-Json -Compress",
      15000
    );
    const trimmed = out.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed);
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (e) {
    return [];
  }
}


// ผู้ใช้กด Start เอง → เริ่มนับการพยายามใหม่
function beginManualLaunch(accountId) {
  const st = rejoinState.get(accountId);
  if (st) { st.attempts = 0; st.gaveUp = false; st.inFlight = false; }
}

// ---------- Multi-instance ----------
// ใช้ PowerShell ถือ handle ของ mutex/event ของ Roblox ไว้ (ดู src/singleton.js)
async function holdSingleton() {
  if (process.platform !== 'win32') return false;
  if (singleton.isActive()) return true;
  const r = await singleton.acquire();
  if (!r.ok) logger.warn('Multi-Instance อาจไม่ทำงาน: ' + (r.reason || 'ไม่ทราบสาเหตุ'));
  return !!r.ok;
}

function releaseSingleton() { singleton.release(); }

// ---------- Launch ----------
function buildDeepLink({ placeId, jobId }) {
  if (placeId && jobId) return `roblox://game/start?placeId=${placeId}&gameId=${jobId}`;
  if (placeId) return `roblox://experiences/start?placeId=${placeId}`;
  return 'roblox://';
}

// เปิด URI roblox-player:1+... ให้ Windows จัดการ
// roblox-player: เป็น per-user protocol ที่ลงทะเบียนไว้ที่ HKCU\Software\Classes
// ใช้ ShellExecute ผ่าน .NET (ไม่จำกัดความยาวเหมือน rundll32)
function psSingleQuote(str) {
  return "'" + String(str).replace(/'/g, "''") + "'";
}

async function openLaunchProtocol(protocolUrl) {
  if (process.platform !== 'win32') {
    try { await shell.openExternal(protocolUrl); } catch (_) {}
    return { method: 'shell.openExternal', ok: true };
  }
  const ps = `$ErrorActionPreference='Stop'; Start-Process -FilePath ${psSingleQuote(protocolUrl)}; Write-Output 'LAUNCHED'`;
  try {
    await runPowerShell(ps, 25000);
    return { method: 'ShellExecute', ok: true };
  } catch (e) {
    logger.warn('ส่ง URI ให้ Windows ไม่สำเร็จ: ' + e.message + ' — ลองวิธีสำรอง');
    try {
      await shell.openExternal(protocolUrl);
      return { method: 'shell.openExternal', ok: true };
    } catch (e2) {
      // วิธีสุดท้าย: rundll32
      await new Promise((resolve, reject) => {
        execFile('rundll32.exe', ['url.dll,FileProtocolHandler', protocolUrl], { timeout: 20000, windowsHide: true },
          (err) => (err ? reject(new Error('rundll32 ล้มเหลว: ' + err.message)) : resolve()));
      });
      return { method: 'rundll32', ok: true };
    }
  }
}

// เปิด exe ตรง ๆ พร้อม argument (บางเวอร์ชันรับ -t ticket -j jobId -p placeId)
async function spawnRobloxExe(exe, args) {
  // ตั้ง cwd ให้เป็นโฟลเดอร์ของตัวเกม (Roblox บางเวอร์ชันโหลดไฟล์ประกอบจาก cwd)
  const child = spawn(exe, args, { detached: true, stdio: 'ignore', windowsHide: false, cwd: path.dirname(exe) });
  child.unref();
  return child.pid;
}

async function launchAccount(account, opts = {}) {
  const s = settings.get();
  const placeId = opts.placeId !== undefined ? opts.placeId : (account.placeId || '');
  const jobId = opts.jobId !== undefined ? opts.jobId : (account.jobId || '');
  const accessCode = opts.accessCode || account.accessCode || '';
  const exe = findRobloxExe(s.robloxExePath);

  // ---- ป้องกันเปิดซ้ำ: ถ้าบัญชีนี้รันอยู่แล้ว ให้ปิดตัวเก่าก่อน (หรือข้ามถ้าตั้งค่าไว้) ----
  const existing = launched.get(account.id);
  if (existing && existing.pids && existing.pids.length) {
    const alive = await listRobloxProcesses();
    const alivePids = new Set(alive.map((p) => p.Id));
    const stillRunning = existing.pids.filter((p) => alivePids.has(p));
    if (stillRunning.length) {
      if (s.preventDuplicate === false) {
        logger.info(`${account.username} เปิดอยู่แล้ว — ข้ามการเปิดซ้ำ`);
        return existing;
      }
      logger.info(`${account.username} เปิดอยู่แล้ว — ปิดจอเก่าแล้วเปิดใหม่`);
      for (const pid of stillRunning) {
        try { spawn('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true }); } catch (_) {}
      }
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  // ---- เอา cookie ของบัญชีนี้ (ถอดรหัสจากที่เก็บ) ----
  let cookie = opts.cookie || '';
  if (!cookie && accounts.getCookiePlain) {
    try { cookie = accounts.getCookiePlain(account.id); } catch (_) {}
  }
  if (!cookie) {
    logger.warn(`${account.username} ไม่มี Cookie — เกมจะเปิดแบบยังไม่ล็อกอิน (เพิ่ม Cookie ที่ปุ่ม ✎)`);
  }

  // ถ้าไม่ได้ระบุ PlaceId → ใช้ค่าเริ่มต้นใน Settings หรือหาเกมล่าสุดของผู้ใช้
  let placeIdFinal = placeId;
  if (!placeIdFinal && s.defaultPlaceId) {
    placeIdFinal = String(s.defaultPlaceId);
    logger.info(`ไม่ได้ระบุ PlaceId — ใช้ PlaceId เริ่มต้นจาก Settings (${placeIdFinal})`);
  }

  let prepared = null;
  let preparedUser = null;
  if (cookie) {
    logger.info(`กำลังตรวจบัญชีและขอ authentication ticket ของ ${account.username}...`);
    try {
      preparedUser = await auth.getAuthenticatedUser(cookie);
      if (!placeIdFinal) {
        try {
          const places = await auth.getUserPlaces(preparedUser.id);
          if (places.length) {
            placeIdFinal = String(places[0].placeId);
            logger.info(`ไม่ได้ระบุ PlaceId — ใช้เกม "${places[0].name}" (${placeIdFinal})`);
          }
        } catch (_) {}
      }
      prepared = await auth.prepareLaunch({ cookie, placeId: placeIdFinal, jobId, accessCode, user: preparedUser });
    } catch (e) {
      logger.error(`ล็อกอินอัตโนมัติไม่สำเร็จ (${account.username}): ${e.message}`);
      throw new Error('ล็อกอินอัตโนมัติไม่สำเร็จ: ' + e.message);
    }
  }

  // ---- ล้าง cookie เก่าของ Roblox ก่อนเปิดเกม (กันจอเก่าหลุด/สลับบัญชี) ----
  if (s.clearCookiesOnRun && !opts.isRejoin) {
    try {
      await cookies.clearRobloxCookies({ backup: s.keepCookieBackup !== false, alsoLogs: !!s.clearCookiesAlsoLogs });
    } catch (e) {
      logger.warn('ล้าง cookie ไม่สำเร็จ: ' + e.message);
    }
  }

  // ---- Multi-instance: ต้องจับ singleton ให้เสร็จก่อนสั่งเปิดเกม ----
  if (s.multiInstance !== false) {
    const held = await holdSingleton();
    if (!held && process.platform === 'win32') logger.warn('ยังจับ singleton ไม่ได้ — อาจเปิดได้ทีละจอ');
  }

  // snapshot PID ที่มีอยู่ "ก่อน" เปิด เพื่อรู้ว่าเกมใหม่โผล่มาหรือไม่
  const before = await listRobloxProcesses();
  const beforePids = before.map((p) => p.Id);

  logger.info(`กำลังเปิด Roblox สำหรับ ${account.username}${placeIdFinal ? ` (Place ${placeIdFinal})` : ''}...`);

  // ---- เลือกวิธีเปิดตามการตั้งค่า (ไม่ auto-fallback เพราะกลัวเปิดสองจอ) ----
  let method = '';
  let pid = null;
  const useExe = s.launchMethod === 'exe' && !!exe;

  if (useExe) {
    const args = [];
    if (prepared) args.push('-t', prepared.ticket, '-b', prepared.browserTrackerId);
    if (placeIdFinal) args.push('-j', prepared.placeLauncherUrl, '-p', String(placeIdFinal));
    pid = await spawnRobloxExe(exe, args);
    method = 'exe';
    logger.info(`สั่งเปิด ${path.basename(exe)} ${args.length ? 'พร้อม ticket' : '(ไม่มี ticket)'} — PID ${pid}`);
  } else if (prepared) {
    const r = await openLaunchProtocol(prepared.protocolUrl);
    method = r.method;
    logger.success(`ส่ง launch ticket ให้ Roblox แล้ว (${account.username}) ผ่าน ${r.method}`);
  } else {
    await shell.openExternal(buildDeepLink({ placeId: placeIdFinal, jobId }));
    method = 'deeplink';
    logger.info(`เปิดด้วย Deep Link: ${buildDeepLink({ placeId: placeIdFinal, jobId })} (ไม่มี ticket จึงยังไม่ล็อกอิน)`);
  }

  // ---- Fallback: ถ้าสั่งเปิดแล้วไม่มี process ใหม่โผล่มา ให้ลองอีกวิธี ----
  let started = [];
  if (process.platform === 'win32') {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 750));
      const now = await listRobloxProcesses();
      started = now.filter((p) => !beforePids.includes(p.Id));
      if (started.length) break;
    }

    if (!started.length) {
      logger.warn('ไม่พบ process Roblox ใหม่ — ลองวิธีสำรอง');
      if (method !== 'exe' && exe) {
        // ลองเปิด exe ตรง ๆ พร้อม ticket
        const args = prepared ? ['-t', prepared.ticket, '-b', prepared.browserTrackerId] : [];
        if (prepared && placeIdFinal) args.push('-j', prepared.placeLauncherUrl, '-p', String(placeIdFinal));
        pid = await spawnRobloxExe(exe, args);
        method = 'exe(fallback)';
        logger.info(`ลองเปิด ${path.basename(exe)} ตรง ๆ — PID ${pid}`);
      } else if (method === 'exe') {
        // exe ไม่ขึ้น ลองส่ง URI
        await openLaunchProtocol(prepared ? prepared.protocolUrl : buildDeepLink({ placeId: placeIdFinal, jobId }));
        method = 'protocol(fallback)';
        logger.info('ลองส่ง URI roblox-player: แทน');
      }
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 750));
        const now = await listRobloxProcesses();
        started = now.filter((p) => !beforePids.includes(p.Id));
        if (started.length) break;
      }
    }

    if (!started.length) {
      const hint = !exe
        ? 'หา RobloxPlayerBeta.exe ไม่เจอ — ตั้ง path ใน Settings'
        : s.launchMethod === 'exe'
          ? 'ไฟล์เกมไม่ยอมเปิด — ลองเปลี่ยนวิธีเปิดเป็น Deep Link ใน Settings (หรือรันโปรแกรมแบบ Run as administrator)'
          : 'Windows ไม่ยอมรับ protocol roblox-player: — เปลี่ยนวิธีเปิดเป็น "ไฟล์ .exe" ใน Settings';
      logger.error(`เปิดเกมไม่สำเร็จ: ไม่มีจอใหม่ขึ้น (${hint})`);
      throw new Error('เปิดเกมไม่สำเร็จ: ไม่มีหน้าต่าง Roblox ใหม่ขึ้น — ' + hint);
    }
    pid = started[0].Id;
    logger.success(`เกมเปิดแล้ว (PID ${started.map((p) => p.Id).join(', ')})`);
  }

  // ถ้าตั้ง FPS lock ให้เขียนค่าก่อนเกมอ่านค่า
  if (s.fpsLockEnabled) {
    try { applyFpsLock(s.fpsCap); } catch (e) { logger.warn('เขียน FPS lock ไม่ได้: ' + e.message); }
  }

  const marker = {
    accountId: account.id,
    username: account.username,
    userId: account.userId,
    avatarUrl: account.avatarUrl,
    startedAt: Date.now(),
    placeId: placeIdFinal,
    jobId,
    accessCode,
    pid,
    pids: started.map((p) => p.Id).filter(Boolean),
    launching: !started.length && pid == null,
    method,
    loggedIn: !!prepared,
    protocol: prepared ? 'roblox-player(+ticket)' : null
  };
  if (!marker.pids.length && pid) marker.pids = [pid];
  launched.set(account.id, marker);
  marker._knownPids = beforePids;

  // ---- คืนขนาด/ตำแหน่งหน้าต่างที่จำไว้ ----
  if (s.rememberWindow && marker.pids.length) {
    const bounds = winMgr.getBounds(account);
    if (bounds) {
      setTimeout(async () => {
        const ok = await winMgr.applyBounds(marker.pids[0], bounds);
        if (ok) logger.info(`คืนขนาดหน้าต่างของ ${account.username} เป็น ${bounds.w}×${bounds.h}`);
        else logger.warn(`คืนขนาดหน้าต่างของ ${account.username} ไม่ได้ (หน้าต่างยังไม่พร้อม)`);
      }, 6000);
      marker.bounds = bounds;
    }
  }

  // ---- แจ้งเตือน Discord ----
  if (!opts.isRejoin) notifier.notify('launch', {
    fields: [
      { name: 'บัญชี', value: account.username || '-', inline: true },
      { name: 'Place', value: String(placeIdFinal || '-'), inline: true },
      { name: 'PID', value: marker.pids.join(', ') || '-', inline: true },
      { name: 'ล็อกอิน', value: prepared ? 'มี ticket ✅' : 'ไม่มี ticket ⚠️', inline: true },
      { name: 'วิธีเปิด', value: method || '-', inline: true }
    ]
  });
  return marker;
}

function stopAccount(accountId) {
  const m = launched.get(accountId);
  if (m) {
    const pids = (m.pids && m.pids.length) ? m.pids : (m.pid ? [m.pid] : []);
    for (const pid of pids) {
      try { spawn('taskkill.exe', ['/PID', String(pid), '/F'], { windowsHide: true }); } catch (_) {}
    }
    if (pids.length) logger.info(`หยุด Roblox ของ ${m.username} (PID ${pids.join(', ')})`);
    m.manualStop = true;
  }
  launched.delete(accountId);
}

async function killAllRoblox() {
  try {
    await runPowerShell("Stop-Process -Name RobloxPlayerBeta,RobloxCrashHandler -Force -ErrorAction SilentlyContinue", 15000);
    logger.warn('Kill Roblox ทั้งหมดแล้ว');
  } catch (e) {
    // fallback taskkill
    spawn('taskkill.exe', ['/F', '/IM', 'RobloxPlayerBeta.exe'], { windowsHide: true });
    logger.warn('Kill Roblox ทั้งหมดแล้ว (taskkill)');
  }
  launched.clear();
  captchaByPid.clear();
  emitProcesses([]);
}

// ---------- FPS Lock (เขียน AppSettings.xml) ----------
function applyFpsLock(fps) {
  const localAppData = process.env.LOCALAPPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Local');
  const robloxDir = path.join(localAppData, 'Roblox');
  fs.mkdirSync(robloxDir, { recursive: true });
  const file = path.join(robloxDir, 'AppSettings.xml');
  const cap = Math.max(1, Math.min(360, parseInt(fps, 10) || 60));
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<Roblox>
  <Item class="TaskScheduler">
    <Properties>
      <int name="MaxFPS">${cap}</int>
      <int name="DFIntTaskSchedulerFPSCap">${cap}</int>
      <int name="TaskSchedulerFPSCap">${cap}</int>
    </Properties>
  </Item>
  <Item class="Game">
    <Properties>
      <int name="DFIntTaskSchedulerFPSCap">${cap}</int>
    </Properties>
  </Item>
</Roblox>
`;
  fs.writeFileSync(file, xml, 'utf8');
  logger.success(`Lock FPS = ${cap} (เขียน ${file}) — มีผลเมื่อเปิด Roblox ครั้งถัดไป`);
  return cap;
}

// ---------- CPU / RAM Lock (PowerShell + Job Object) ----------
async function applyCpuRamLock(pids) {
  const s = settings.get();
  const targets = (pids && pids.length) ? pids : (await listRobloxProcesses()).map((p) => p.Id);
  if (!targets.length) { logger.warn('ไม่มี Roblox process ให้ Lock CPU/RAM'); return 0; }

  const cores = Math.max(1, Math.min(32, parseInt(s.cpuCores, 10) || 2));
  const mask = (1 << cores) - 1; // affinity mask สำหรับ N คอร์แรก
  const priority = ['Idle', 'BelowNormal', 'Normal'].includes(s.cpuPriority) ? s.cpuPriority : 'BelowNormal';
  const ramMB = Math.max(128, Math.min(16384, parseInt(s.ramLimitMB, 10) || 2048));
  const ramBytes = ramMB * 1024 * 1024;

  const ps = `
$ErrorActionPreference = 'SilentlyContinue'
$pids = @(${targets.join(',')})
$mask = [IntPtr]${mask}
$priority = '${priority}'
$ramBytes = [UInt64]${ramBytes}
$useRam = ${s.ramLockEnabled ? '$true' : '$false'}
$useCpu = ${s.cpuLockEnabled ? '$true' : '$false'}
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class JobLock {
  [DllImport("kernel32.dll", SetLastError=true)] public static extern IntPtr CreateJobObject(IntPtr a, string n);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool AssignProcessToJobObject(IntPtr j, IntPtr p);
  [DllImport("kernel32.dll", SetLastError=true)] public static extern bool SetInformationJobObject(IntPtr j, int c, IntPtr i, uint l);
  [StructLayout(LayoutKind.Sequential)] public struct IOI { public UInt64 PerProcessLimit; public UInt64 PerJobLimit; public UInt32 LimitFlags; public UInt32 MinRate; public UInt32 MaxRate; public UInt32 ActiveProcessLimit; public UInt64 Affinity; public UInt32 PriorityClass; public UInt32 SchedulingClass; }
  [StructLayout(LayoutKind.Sequential)] public struct ELI { public IOI BasicLimitInformation; public IOI ExtendedLimitInformation; }
}
"@
foreach ($pid in $pids) {
  try {
    $p = Get-Process -Id $pid -ErrorAction Stop
    if ($useCpu) { $p.ProcessorAffinity = $mask; $p.PriorityClass = $priority }
    if ($useRam) {
      $job = [JobLock]::CreateJobObject([IntPtr]::Zero, $null)
      $eli = New-Object JobLock+ELI
      $eli.ExtendedLimitInformation.PerProcessLimit = $ramBytes
      $eli.ExtendedLimitInformation.LimitFlags = 0x00000100
      $ptr = [Runtime.InteropServices.Marshal]::AllocHGlobal([Runtime.InteropServices.Marshal]::SizeOf($eli))
      [Runtime.InteropServices.Marshal]::StructureToPtr($eli, $ptr, $false)
      [JobLock]::SetInformationJobObject($job, 9, $ptr, [UInt32][Runtime.InteropServices.Marshal]::SizeOf($eli))
      [JobLock]::AssignProcessToJobObject($job, $p.Handle)
      [Runtime.InteropServices.Marshal]::FreeHGlobal($ptr)
    }
    Write-Output "OK $pid"
  } catch { Write-Output "FAIL $pid $_" }
}
`;
  try {
    const out = await runPowerShell(ps, 25000);
    const ok = (out.match(/OK /g) || []).length;
    logger.success(`Lock CPU/RAM สำเร็จ ${ok} process (CPU ${cores} คอร์ / ${priority}, RAM ${s.ramLockEnabled ? ramMB + ' MB' : 'ปิด'})`);
    return ok;
  } catch (e) {
    logger.error('Lock CPU/RAM ไม่สำเร็จ: ' + e.message);
    throw e;
  }
}

// ---------- Captcha Check (ดูจากชื่อหน้าต่าง Roblox) ----------
const CAPTCHA_RE = /captcha|verification|verify|human|challenge|ยืนยันตัวตน|ตรวจสอบ/i;

async function checkCaptcha() {
  const procs = await listRobloxProcesses();
  const hits = [];
  for (const p of procs) {
    const isCaptcha = CAPTCHA_RE.test(p.Title || '');
    captchaByPid.set(p.Id, isCaptcha);
    if (isCaptcha) hits.push(p);
  }
  if (hits.length) {
    logger.warn(`พบหน้าต่างที่อาจเป็น Captcha/Verification: ${hits.map((h) => `PID ${h.Id} "${h.Title}"`).join(', ')}`);
  } else {
    logger.success(`เช็ค Captcha แล้ว: ไม่พบหน้าต่าง Captcha ใน ${procs.length} process`);
  }
  return { total: procs.length, hits };
}

// ---------- Anti-AFK ----------
function startAntiAfk() {
  stopAntiAfk();
  const s = settings.get();
  if (!s.antiAfk) return;
  const intervalMs = Math.max(15, parseInt(s.antiAfkIntervalSec, 10) || 120) * 1000;
  logger.info(`เปิด Anti-AFK ทุก ${Math.round(intervalMs / 1000)} วินาที`);
  antiAfkTimer = setInterval(async () => {
    try {
      await runPowerShell(`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class Afk {
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtra);
}
"@
Get-Process RobloxPlayerBeta -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object {
  [Afk]::SetForegroundWindow($_.MainWindowHandle) | Out-Null
  Start-Sleep -Milliseconds 300
  [Afk]::keybd_event(0x20, 0, 0, [UIntPtr]::Zero)
  [Afk]::keybd_event(0x20, 0, 2, [UIntPtr]::Zero)
}
`, 15000);
    } catch (_) {}
  }, intervalMs);
}

function stopAntiAfk() {
  if (antiAfkTimer) { clearInterval(antiAfkTimer); antiAfkTimer = null; }
}

// ---------- Auto Rejoin (ละเอียด) ----------
// state ต่อบัญชี: { attempts, firstFailAt, lastAttemptAt, inFlight, lastPlayMs }
const rejoinState = new Map();
const rejoinQueue = [];
let rejoinWorkerRunning = false;

function rstate(accountId) {
  if (!rejoinState.has(accountId)) {
    rejoinState.set(accountId, { attempts: 0, firstFailAt: 0, lastAttemptAt: 0, inFlight: false, lastSeenAt: Date.now(), totalRejoins: 0, gaveUp: false });
  }
  return rejoinState.get(accountId);
}

function resetRejoinState(accountId) {
  rejoinState.delete(accountId);
}

// คำนวณดีเลย์: ฐาน + jitter + backoff (เพิ่มขึ้นตามจำนวนครั้ง)
function computeRejoinDelay(s, attempts) {
  const base = Math.max(1, parseInt(s.rejoinDelaySec, 10) || 5);
  const jitterMax = Math.max(0, parseInt(s.rejoinJitterSec, 10) || 0);
  const jitter = jitterMax ? Math.floor(Math.random() * (jitterMax + 1)) : 0;
  let delay = base + jitter;
  if (s.rejoinBackoff !== false && attempts > 1) {
    delay = delay * Math.pow(1.8, Math.min(attempts - 1, 5));
  }
  const cap = Math.max(5, parseInt(s.rejoinMaxDelaySec, 10) || 300);
  return Math.min(cap, Math.round(delay));
}

// คิวแบบจำกัดจำนวนพร้อมกัน
async function processRejoinQueue() {
  if (rejoinWorkerRunning) return;
  rejoinWorkerRunning = true;
  const s = settings.get();
  const maxConcurrent = Math.max(1, parseInt(s.rejoinMaxConcurrent, 10) || 3);

  const running = [];
  const runner = async (job) => {
    try {
      logger.info(`🔁 Auto Rejoin ${job.username} (ครั้งที่ ${job.attempts})...`);
      await launchAccount(job.account, { placeId: job.placeId, jobId: job.jobId, accessCode: job.accessCode, isRejoin: true });
      notifier.notify('rejoin', {
        description: `กลับเข้าเกมสำเร็จ (ครั้งที่ ${job.attempts})`,
        fields: [
          { name: 'บัญชี', value: job.username, inline: true },
          { name: 'Place', value: String(job.placeId || '-'), inline: true },
          { name: 'เซิร์ฟเวอร์เดิม', value: job.jobId ? 'ใช่' : 'ไม่ระบุ', inline: true },
          { name: 'เวลารอ', value: job.waitedSec + ' วิ', inline: true }
        ]
      });
      const st = rstate(job.account.id);
      st.totalRejoins += 1;
      st.lastAttemptAt = Date.now();
    } catch (e) {
      logger.error(`Auto Rejoin ${job.username} ล้มเหลว: ${e.message}`);
      const st = rstate(job.account.id);
      st.inFlight = false;
      const fails = ++st.attempts;
      const s2 = settings.get();
      const max = parseInt(s2.rejoinMaxAttempts, 10) || 0;
      if (max && fails >= max) {
        st.gaveUp = true;
        logger.warn(`${job.username} หยุด Auto Rejoin (พยายามครบ ${max} ครั้งแล้ว) — กด Start เองอีกครั้งเพื่อเริ่มนับใหม่`);
        notifier.notify('crash', {
          description: `หยุดพยายาม Rejoin หลังล้มเหลว ${max} ครั้ง`,
          fields: [{ name: 'บัญชี', value: job.username, inline: true }, { name: 'สาเหตุ', value: String(e.message).slice(0, 200) }]
        });
      }
    }
  };

  while (rejoinQueue.length) {
    while (running.length >= maxConcurrent) await Promise.race(running);
    const job = rejoinQueue.shift();
    const p = runner(job).finally(() => {
      const i = running.indexOf(p);
      if (i >= 0) running.splice(i, 1);
    });
    running.push(p);
  }
  await Promise.all(running);
  rejoinWorkerRunning = false;
}

function enqueueRejoin(job) {
  const st = rstate(job.account.id);
  if (st.inFlight) { logger.info(`${job.username} กำลัง Rejoin อยู่ — ข้ามคิวซ้ำ`); return false; }
  st.inFlight = true;
  st.attempts = (st.attempts || 0) + 1;
  rejoinQueue.push({ ...job, attempts: st.attempts });
  logger.info(`เข้าคิว Auto Rejoin: ${job.username} (ครั้งที่ ${st.attempts}, รอ ${job.waitedSec} วิ)`);
  processRejoinQueue().catch((e) => logger.error('คิว Rejoin ผิดพลาด: ' + e.message));
  return true;
}

// ---------- Polling + Auto Rejoin ----------
function startPolling() {
  if (pollTimer) return;
  pollTimer = setInterval(async () => {
    const procs = await listRobloxProcesses();
    const alivePids = new Set(procs.map((p) => p.Id));

    // จับคู่ process ใหม่กับบัญชีที่เพิ่ง launch
    const claimed = new Set();
    for (const m of launched.values()) for (const p of (m.pids || [])) claimed.add(p);

    const newlyStarted = procs.filter((p) => {
      if (claimed.has(p.Id)) return false;
      const known = m => (m._knownPids || []).includes(p.Id);
      for (const m of launched.values()) if (known(m)) return false;
      return true;
    }).sort((a, b) => new Date(a.Start) - new Date(b.Start));

    for (const [accId, m] of launched.entries()) {
      if (m.launching && newlyStarted.length) {
        const p = newlyStarted.shift();
        m.pid = p.Id;
        m.pids = [p.Id];
        m.launching = false;
        claimed.add(p.Id);
        logger.success(`จับคู่ ${m.username} กับ PID ${p.Id} แล้ว`);
      }
    }

    // Auto Rejoin: process หายไปโดยไม่ได้กด Stop
    const s = settings.get();
    for (const [accId, m] of [...launched.entries()]) {
      if (m.manualStop) continue;
      if (m.launching) continue;
      const alive = (m.pids || []).some((p) => alivePids.has(p));
      if (!alive) {
        const st = rstate(accId);
        const playedMs = Date.now() - (m.startedAt || Date.now());

        // หลุด太快หลังเปิด (< rejoinOnlyAfterSec) = ยังไม่นับเป็นการหลุดจริง กัน rejoin วน
        const minPlayMs = Math.max(0, parseInt(s.rejoinOnlyAfterSec, 10) || 0) * 1000;
        const tooFast = minPlayMs && playedMs < minPlayMs;

        logger.warn(`${m.username} (PID ${(m.pids || []).join(', ') || '-'}) ปิดไปแล้ว — เล่นได้ ${Math.round(playedMs / 1000)} วิ`);
        launched.delete(accId);

        if (s.autoRejoin && !st.gaveUp) {
          // รีเซ็ตจำนวนครั้ง ถ้าเล่นต่อเนื่องนานพอ
          const resetMin = Math.max(1, parseInt(s.rejoinResetAfterMin, 10) || 30);
          if (playedMs >= resetMin * 60 * 1000 && st.attempts) {
            logger.info(`${m.username} เล่นต่อเนื่อง ${Math.round(playedMs / 60000)} นาที — รีเซ็ตจำนวนครั้ง Rejoin`);
            st.attempts = 0;
          }

          if (tooFast) {
            logger.warn(`${m.username} หลุดเร็วเกิน ${Math.round(minPlayMs / 1000)} วิ — รอรอบถัดไปก่อน Rejoin`);
          }

          const waitedSec = computeRejoinDelay(s, Math.max(1, st.attempts + 1));
          const anyCaptcha = [...captchaByPid.values()].some(Boolean);
          if (s.captchaCheck && s.captchaPauseRejoin && anyCaptcha) {
            logger.warn(`หยุด Auto Rejoin ของ ${m.username} ชั่วคราว (พบ Captcha) — กลับเข้าเมื่อ Captcha หายไป`);
            notifier.notify('captcha', { fields: [{ name: 'บัญชี', value: m.username, inline: true }, { name: 'สถานะ', value: 'หยุด Rejoin ชั่วคราว', inline: true }] });
            // ลองใหม่ภายหลัง (ไม่นับเป็นการพยายาม)
            setTimeout(() => {
              if (s.autoRejoin && ![...captchaByPid.values()].some(Boolean)) {
                const acc = accounts.getById(accId) || { id: accId, username: m.username };
                enqueueRejoin({ account: acc, username: m.username, placeId: m.placeId, jobId: s.rejoinSameServer !== false ? m.jobId : '', accessCode: m.accessCode, waitedSec });
              }
            }, Math.max(10, parseInt(s.rejoinDelaySec, 10) || 5) * 2000);
            continue;
          }

          const acc = accounts.getById(accId) || { id: accId, username: m.username };
          logger.info(`Auto Rejoin ${m.username} ใน ${waitedSec} วินาที${s.rejoinSameServer !== false && m.jobId ? ' (เซิร์ฟเวอร์เดิม)' : ''}...`);
          notifier.notify('crash', {
            description: `เกมหลุด/ถูกปิด — กำลังกลับเข้าใน ${waitedSec} วินาที`,
            fields: [
              { name: 'บัญชี', value: m.username, inline: true },
              { name: 'เล่นได้', value: Math.round(playedMs / 1000) + ' วิ', inline: true },
              { name: 'ครั้งที่', value: String(st.attempts + 1), inline: true },
              { name: 'Place', value: String(m.placeId || '-'), inline: true }
            ]
          });
          setTimeout(() => {
            enqueueRejoin({
              account: acc,
              username: m.username,
              placeId: m.placeId,
              jobId: s.rejoinSameServer !== false ? m.jobId : '',
              accessCode: m.accessCode,
              waitedSec
            });
          }, waitedSec * 1000);
        } else if (s.autoRejoin && st.gaveUp) {
          logger.warn(`${m.username} ถูกปิด Auto Rejoin ไปแล้ว (พยายามครบจำนวนที่ตั้งไว้)`);
        }
      }
    }

    // จำขนาด/ตำแหน่งหน้าต่างของจอที่ยังรันอยู่ (ทุก ~15 วิ)
    if (s.rememberWindow) {
      const tick = Math.floor(Date.now() / 1000) % 15;
      if (tick === 0) {
        winMgr.captureWindows(procs).then((list) => {
          for (const w of list) {
            for (const m of launched.values()) {
              if ((m.pids || []).includes(w.pid)) {
                const acc = accounts.getById(m.accountId) || { username: m.username, userId: m.userId };
                winMgr.setBounds(acc, { x: w.x, y: w.y, w: w.w, h: w.h });
              }
            }
          }
        }).catch(() => {});
      }
    }

    // Captcha check เป็นระยะ
    if (s.captchaCheck) {
      for (const p of procs) {
        const now = CAPTCHA_RE.test(p.Title || '');
        const prev = captchaByPid.get(p.Id);
        if (now && !prev) logger.warn(`ตรวจพบ Captcha/Verification ที่ PID ${p.Id} "${p.Title}"`);
        captchaByPid.set(p.Id, now);
      }
    }

    const enriched = procs.map((p) => {
      let owner = null;
      for (const m of launched.values()) if (m.pid === p.Id) owner = m.username;
      return { ...p, owner, captcha: !!captchaByPid.get(p.Id) };
    });
    emitProcesses(enriched);
  }, 3000);
}

function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

function getLaunched() {
  return [...launched.values()].map((m) => {
    const { _knownPids, protocol, ...rest } = m;
    return { ...rest, protocol: protocol ? 'roblox-player:1+...' : null };
  });
}

// เปิดไอดีเดิมซ้ำ (ปิดจอเก่าให้ถ้ากำลังรันอยู่ แล้วล็อกอินใหม่ด้วย cookie ปัจจุบัน)
async function relaunchAccount(accountId, opts = {}) {
  const acc = accounts.getById(accountId);
  if (!acc) throw new Error('ไม่พบบัญชี');
  stopAccount(accountId);
  await new Promise((r) => setTimeout(r, 1200));
  return launchAccount(acc, opts);
}

// ---------- วินิจฉัยระบบ (ช่วยหาสาเหตุ "กด Start แล้วไม่มีจอ") ----------
async function diagnose() {
  const s = settings.get();
  const out = { platform: process.platform, checks: [] };
  const add = (name, ok, detail) => out.checks.push({ name, ok, detail });

  const exe = findRobloxExe(s.robloxExePath);
  add('พบ RobloxPlayerBeta.exe', !!exe, exe || 'ไม่พบ — ตั้ง path ใน Settings หรือติดตั้ง Roblox Player');

  add('จับ singleton (Multi-Instance)', singleton.isActive(), singleton.isActive() ? 'กำลังถือ handle อยู่' : 'ยังไม่ได้จับ (จะจับตอนกด Start)');

  if (process.platform === 'win32') {
    try {
      const reg = await runPowerShell(
        "$r='HKCU:\\Software\\Classes\\roblox-player'; if (Test-Path $r) { $cmd=(Get-ItemProperty $r'\\shell\\open\\command').'(default)'; Write-Output ('REG_OK ' + $cmd) } else { Write-Output 'REG_MISSING' }", 15000);
      const ok = reg.includes('REG_OK');
      add('Windows รู้จัก protocol roblox-player:', ok, ok ? reg.replace('REG_OK ', '').trim().slice(0, 160) : 'ยังไม่มีใน Registry — จะใช้วิธีเปิดไฟล์ .exe แทน');
    } catch (e) {
      add('Windows รู้จัก protocol roblox-player:', false, 'ตรวจไม่ได้: ' + e.message);
    }

    const procs = await listRobloxProcesses();
    add('Roblox ที่รันอยู่ตอนนี้', true, procs.length ? `${procs.length} process (PID ${procs.map((p) => p.Id).join(', ')})` : 'ไม่มี');
  }

  add('วิธีเปิดที่ตั้งไว้', true, s.launchMethod === 'exe' ? 'เปิดไฟล์ .exe ตรง ๆ' : 'Deep Link / protocol (roblox-player:)');
  add('PlaceId เริ่มต้น', !!s.defaultPlaceId, s.defaultPlaceId || 'ว่าง — โปรแกรมจะใช้เกมล่าสุดของบัญชีนั้นให้');
  return out;
}

module.exports = {
  findRobloxExe, listRobloxProcesses, launchAccount, stopAccount, killAllRoblox,
  applyFpsLock, applyCpuRamLock, checkCaptcha, startAntiAfk, stopAntiAfk,
  startPolling, stopPolling, setProcessListener, getLaunched, buildDeepLink,
  relaunchAccount, holdSingleton, releaseSingleton, openLaunchProtocol, diagnose, beginManualLaunch,
  rejoinState, resetRejoinState, computeRejoinDelay, enqueueRejoin
};
