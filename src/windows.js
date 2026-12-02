'use strict';
// ---------------------------------------------------------------------------
// windows.js — จำขนาด/ตำแหน่งหน้าต่าง Roblox + จัดหน้าต่าง (tile) + ย่อ/ขยาย
// เก็บเป็น store ของ PID -> {x,y,w,h}
// ---------------------------------------------------------------------------
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const logger = require('./logger');

let storeFile = null;

const PS_TYPES = `
Add-Type @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class NjWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int ht, bool repaint);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
"@
`;

function runPS(script, timeout = 20000) {
  return new Promise((resolve, reject) => {
    execFile('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => (err ? reject(new Error((stderr || err.message).toString().trim())) : resolve(stdout.toString())));
  });
}

function init(dir) {
  storeFile = path.join(dir, 'window-bounds.json');
}

function loadBounds() {
  try {
    if (storeFile && fs.existsSync(storeFile)) return JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  } catch (e) { logger.warn('อ่านค่าหน้าต่างไม่ได้: ' + e.message); }
  return {};
}

function saveBounds(data) {
  try {
    fs.mkdirSync(path.dirname(storeFile), { recursive: true });
    fs.writeFileSync(storeFile, JSON.stringify(data, null, 2), 'utf8');
  } catch (e) { logger.warn('บันทึกค่าหน้าต่างไม่ได้: ' + e.message); }
}

// รูปแบบ key: ใช้ userId ถ้ามี (จำข้ามการเปิดใหม่) ไม่งั้นใช้ชื่อบัญชี
function keyFor(account) {
  return account && (account.userId || account.username) ? `u_${account.userId || account.username}` : 'default';
}

function getBounds(account) {
  const all = loadBounds();
  return all[keyFor(account)] || null;
}

function setBounds(account, bounds) {
  const all = loadBounds();
  all[keyFor(account)] = { ...bounds, savedAt: new Date().toISOString() };
  saveBounds(all);
}

// อ่านตำแหน่งหน้าต่างปัจจุบันของทุก process
async function captureWindows(processes) {
  if (process.platform !== 'win32' || !processes || !processes.length) return [];
  const pids = processes.map((p) => p.Id).join(',');
  const ps = `${PS_TYPES}
foreach ($id in @(${pids})) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($p -and $p.MainWindowHandle -ne 0) {
    $r = New-Object NjWin+RECT
    [NjWin]::GetWindowRect($p.MainWindowHandle, [ref]$r) | Out-Null
    $w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
    Write-Output ("WIN {0} {1} {2} {3} {4}" -f $id, $r.Left, $r.Top, $w, $h)
  }
}`;
  try {
    const out = await runPS(ps);
    return out.split(/\r?\n/).filter((l) => l.startsWith('WIN ')).map((l) => {
      const [, pid, x, y, w, h] = l.split(' ');
      return { pid: Number(pid), x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
    });
  } catch (e) { return []; }
}

// คืนขนาด/ตำแหน่งให้หน้าต่างของ PID ที่ระบุ
async function applyBounds(pid, bounds) {
  if (process.platform !== 'win32' || !pid || !bounds) return false;
  const { x, y, w, h } = bounds;
  const ps = `${PS_TYPES}
$p = Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue
if (-not $p) { Write-Output 'NO_PROC'; exit }
if ($p.MainWindowHandle -eq 0) { Write-Output 'NO_WIN'; exit }
[NjWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
start-sleep -Milliseconds 200
[NjWin]::MoveWindow($p.MainWindowHandle, ${Math.round(x)}, ${Math.round(y)}, ${Math.round(w)}, ${Math.round(h)}, $true) | Out-Null
[NjWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
Write-Output 'APPLIED'`;
  try {
    const out = await runPS(ps, 15000);
    return out.includes('APPLIED');
  } catch (e) {
    logger.warn(`คืนขนาดหน้าต่าง PID ${pid} ไม่ได้: ${e.message}`);
    return false;
  }
}

// จัดหน้าต่างแบบตาราง (tile) ตามจำนวนคอลัมน์บนจอหลัก
async function tileWindows(pids, columns = 2) {
  if (process.platform !== 'win32' || !pids || !pids.length) return 0;
  const cols = Math.max(1, Math.min(6, parseInt(columns, 10) || 2));
  const ps = `${PS_TYPES}
Add-Type -AssemblyName System.Windows.Forms
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$sw = $screen.Width; $sh = $screen.Height; $sx = $screen.X; $sy = $screen.Y
$pids = @(${pids.map((p) => Number(p)).join(',')})
$cols = ${cols}
$rows = [math]::Ceiling($pids.Count / $cols)
$cw = [int]($sw / $cols); $ch = [int]($sh / $rows)
$i = 0
foreach ($id in $pids) {
  $p = Get-Process -Id $id -ErrorAction SilentlyContinue
  if ($p -and $p.MainWindowHandle -ne 0) {
    $col = $i % $cols; $row = [math]::Floor($i / $cols)
    [NjWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null
    start-sleep -Milliseconds 120
    [NjWin]::MoveWindow($p.MainWindowHandle, ($sx + $col * $cw), ($sy + $row * $ch), $cw, $ch, $true) | Out-Null
    Write-Output "TILED $id"
    $i++
  }
}`;
  try {
    const out = await runPS(ps, 30000);
    return (out.match(/TILED/g) || []).length;
  } catch (e) {
    logger.error('จัดหน้าต่างไม่สำเร็จ: ' + e.message);
    return 0;
  }
}

async function minimizeWindow(pid) {
  if (process.platform !== 'win32') return false;
  const ps = `${PS_TYPES}
$p = Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne 0) { [NjWin]::ShowWindow($p.MainWindowHandle, 6) | Out-Null; Write-Output 'OK' } else { Write-Output 'NO' }`;
  try { return (await runPS(ps, 10000)).includes('OK'); } catch (_) { return false; }
}

async function focusWindow(pid) {
  if (process.platform !== 'win32') return false;
  const ps = `${PS_TYPES}
$p = Get-Process -Id ${Number(pid)} -ErrorAction SilentlyContinue
if ($p -and $p.MainWindowHandle -ne 0) {
  if ([NjWin]::IsIconic($p.MainWindowHandle)) { [NjWin]::ShowWindow($p.MainWindowHandle, 9) | Out-Null }
  [NjWin]::SetForegroundWindow($p.MainWindowHandle) | Out-Null
  Write-Output 'OK'
} else { Write-Output 'NO' }`;
  try { return (await runPS(ps, 10000)).includes('OK'); } catch (_) { return false; }
}

module.exports = { init, getBounds, setBounds, captureWindows, applyBounds, tileWindows, minimizeWindow, focusWindow, keyFor };
