'use strict';
const fs = require('fs');
const path = require('path');
const https = require('https');
const { app, shell } = require('electron');
const logger = require('./logger');
const settings = require('./settings');

function parseVersion(v) {
  return String(v || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
}
function isNewer(latest, current) {
  const a = parseVersion(latest), b = parseVersion(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) > (b[i] || 0)) return true;
    if ((a[i] || 0) < (b[i] || 0)) return false;
  }
  return false;
}

function httpsGetJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Nekojom-Updater', 'Accept': 'application/vnd.github+json' } }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }); }
        catch (_) { resolve({ status: res.statusCode, body: null }); }
      });
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('หมดเวลาเชื่อมต่อ')));
  });
}

async function checkForUpdates() {
  const s = settings.get();
  const current = app.getVersion();
  const url = s.updateUrl;
  if (!url || !url.startsWith('http')) {
    return { ok: false, current, message: 'ยังไม่ได้ตั้งค่า URL ตรวจสอบอัปเดต' };
  }
  try {
    const res = await httpsGetJson(url);
    if (res.status !== 200 || !res.body) {
      return { ok: false, current, message: `ตรวจสอบอัปเดตไม่สำเร็จ (HTTP ${res.status}) — อาจยังไม่มี Release บน GitHub` };
    }
    // รองรับทั้ง GitHub Releases API และ JSON ธรรมดา {version, url}
    const latest = res.body.tag_name || res.body.version || res.body.latest || '';
    const asset = (res.body.assets || []).find((a) => /\.exe$/i.test(a.name)) || null;
    const downloadUrl = asset ? asset.browser_download_url : (res.body.url || res.body.downloadUrl || '');
    const hasUpdate = latest ? isNewer(latest, current) : false;
    logger.info(`ตรวจสอบอัปเดต: ปัจจุบัน ${current}, ล่าสุด ${latest || '-'}`);
    return { ok: true, current, latest, hasUpdate, downloadUrl, notes: res.body.body || res.body.notes || '' };
  } catch (e) {
    return { ok: false, current, message: 'ตรวจสอบอัปเดตไม่สำเร็จ: ' + e.message };
  }
}

function downloadFile(url, dest, onProgress) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Nekojom-Updater' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return downloadFile(res.headers.location, dest, onProgress).then(resolve, reject);
      }
      if (res.statusCode !== 200) return reject(new Error(`ดาวน์โหลดไม่สำเร็จ HTTP ${res.statusCode}`));
      const total = parseInt(res.headers['content-length'] || '0', 10);
      let got = 0;
      const file = fs.createWriteStream(dest);
      res.on('data', (c) => { got += c.length; if (onProgress && total) onProgress(Math.round((got / total) * 100)); });
      res.on('end', () => file.end(() => resolve(dest)));
      res.on('error', reject);
      file.on('error', reject);
      res.pipe(file);
    });
    req.on('error', reject);
    req.setTimeout(60000, () => req.destroy(new Error('หมดเวลาดาวน์โหลด')));
  });
}

async function downloadAndInstall(downloadUrl, onProgress) {
  if (!downloadUrl) throw new Error('ไม่มีลิงก์ดาวน์โหลด');
  const tmpDir = path.join(app.getPath('temp'), 'nekojom-update');
  fs.mkdirSync(tmpDir, { recursive: true });
  const dest = path.join(tmpDir, 'Nekojom-new.exe');
  logger.info('กำลังดาวน์โหลดอัปเดต...');
  await downloadFile(downloadUrl, dest, onProgress);
  logger.success('ดาวน์โหลดอัปเดตเสร็จ กำลังติดตั้ง...');

  // สร้างสคริปต์สลับไฟล์หลังปิดโปรแกรม (Windows แทนที่ exe ที่กำลังรันไม่ได้)
  const currentExe = process.execPath;
  const batPath = path.join(tmpDir, 'update.bat');
  const bat = `@echo off
timeout /t 2 /nobreak >nul
copy /Y "${dest}" "${currentExe}" >nul 2>&1
start "" "${currentExe}"
del "%~f0"
`;
  fs.writeFileSync(batPath, bat, 'utf8');
  const { spawn } = require('child_process');
  spawn('cmd.exe', ['/c', batPath], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  setTimeout(() => app.quit(), 800);
  return true;
}

module.exports = { checkForUpdates, downloadAndInstall, isNewer };
