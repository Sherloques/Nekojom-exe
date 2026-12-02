'use strict';
// ---------------------------------------------------------------------------
// singleton.js — จับ singleton ของ Roblox ไว้ (Multi-Instance)
// Roblox ใช้ named mutex/event "ROBLOX_singletonMutex" / "ROBLOX_singletonEvent"
// ถ้าไม่มีใครจับไว้ จอที่ 2 จะสั่งให้จอแรกปิดตัวลง (เปิดได้ทีละจอ)
// เราจึงเปิด process PowerShell ค้างไว้เพื่อถือ handle ของ mutex/event นั้น
// ---------------------------------------------------------------------------
const { spawn } = require('child_process');
const logger = require('./logger');

let holder = null;

const PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class NjSingleton {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  public static extern IntPtr CreateMutexW(IntPtr a, bool initialOwner, string name);
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  public static extern IntPtr CreateEventW(IntPtr a, bool manualReset, bool initialState, string name);
  [DllImport("kernel32.dll", SetLastError=true)]
  public static extern bool CloseHandle(IntPtr h);
}
"@
$handles = @()
foreach ($n in @('ROBLOX_singletonMutex','ROBLOX_singletonEvent','ROBLOX_singletonMutex_Game')) {
  try { $h = [NjSingleton]::CreateMutexW([IntPtr]::Zero, $false, $n); if ($h -ne [IntPtr]::Zero) { $handles += $h; Write-Output "MUTEX_OK $n" } }
  catch { Write-Output "MUTEX_FAIL $n" }
  try { $h2 = [NjSingleton]::CreateEventW([IntPtr]::Zero, $false, $false, $n); if ($h2 -ne [IntPtr]::Zero) { $handles += $h2; Write-Output "EVENT_OK $n" } }
  catch { Write-Output "EVENT_FAIL $n" }
}
Write-Output "READY"
while ($true) { Start-Sleep -Seconds 3600 }
`;

function isSupported() {
  return process.platform === 'win32';
}

async function acquire() {
  if (!isSupported()) return { ok: false, reason: 'ไม่ใช่ Windows' };
  if (holder && holder.alive) return { ok: true, reused: true };

  return new Promise((resolve) => {
    let out = '';
    let settled = false;
    let child;
    try {
      child = spawn('powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', PS_SCRIPT],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) {
      logger.error('จับ multi-instance ไม่ได้: ' + e.message);
      return resolve({ ok: false, reason: e.message });
    }

    holder = { child, alive: true };
    child.stdout.on('data', (c) => {
      out += c.toString();
      if (!settled && out.includes('READY')) {
        settled = true;
        logger.success('จับ singleton ของ Roblox ไว้แล้ว — เปิดหลายจอได้');
        resolve({ ok: true, lines: out.trim().split(/\r?\n/) });
      }
    });
    child.stderr.on('data', (c) => { out += c.toString(); });
    child.on('exit', (code) => {
      holder = { child: null, alive: false };
      if (!settled) {
        settled = true;
        logger.warn('ตัวจับ singleton ปิดตัวลง (code ' + code + ')');
        resolve({ ok: false, reason: 'process ออกไปแล้ว code ' + code });
      }
    });
    // เผื่อ PowerShell โหลดช้า
    setTimeout(() => {
      if (!settled) {
        settled = true;
        logger.info('ตัวจับ singleton เริ่มทำงานแล้ว (ไม่ได้รับสัญญาณ READY แต่ปล่อยให้ทำงานต่อ)');
        resolve({ ok: true, lines: out.trim().split(/\r?\n/).filter(Boolean) });
      }
    }, 8000);
  });
}

function release() {
  if (holder && holder.child) {
    try { holder.child.kill(); } catch (_) {}
  }
  holder = { child: null, alive: false };
}

function isActive() { return !!(holder && holder.alive); }

module.exports = { acquire, release, isActive, isSupported };
