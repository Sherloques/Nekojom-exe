'use strict';
// ---------------------------------------------------------------------------
// auth.js — แลก .ROBLOSECURITY cookie เป็น "authentication ticket"
// Roblox Player ไม่รับ cookie โดยตรง: ต้องขอ ticket จาก auth.roblox.com
// แล้วส่งให้ตัวเกมใน launch protocol (roblox-player:1+...+gameinfo:<ticket>)
// ถ้าไม่ทำขั้นนี้ เกมจะเปิดขึ้นมาแบบ "ยังไม่ได้ล็อกอิน"
// ---------------------------------------------------------------------------
const https = require('https');
const logger = require('./logger');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function request(url, opts = {}) {
  const { method = 'GET', headers = {}, body = null, timeout = 20000 } = opts;
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('URL ไม่ถูกต้อง: ' + url)); }
    const h = {
      'User-Agent': UA,
      'Accept-Language': 'en-US,en;q=0.9',
      Accept: 'application/json, text/plain, */*',
      ...headers
    };
    if (body != null) h['Content-Length'] = Buffer.byteLength(body);

    const req = https.request({ hostname: u.hostname, path: u.pathname + u.search, method, headers: h }, (res) => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        let json = null;
        try { json = data ? JSON.parse(data) : null; } catch (_) {}
        resolve({ status: res.statusCode, headers: res.headers, text: data, json });
      });
    });
    req.on('error', (e) => reject(new Error('เชื่อมต่อ Roblox ไม่ได้: ' + e.message)));
    req.setTimeout(timeout, () => req.destroy(new Error('หมดเวลาเชื่อมต่อ Roblox (timeout)')));
    if (body != null) req.write(body);
    req.end();
  });
}

function cleanCookie(cookie) {
  return String(cookie || '').trim().replace(/^\.ROBLOSECURITY=/, '').trim();
}

// ---------- CSRF token (Roblox บังคับสำหรับ POST) ----------
async function getCsrfToken(cookie) {
  const c = cleanCookie(cookie);
  const cookieHeader = `.ROBLOSECURITY=${c}`;

  // POST /v2/logout โดยไม่มี token → 403 + header x-csrf-token (ไม่ทำให้หลุดล็อกอิน)
  const res = await request('https://auth.roblox.com/v2/logout', {
    method: 'POST',
    headers: { Cookie: cookieHeader, 'Content-Type': 'application/json', Origin: 'https://www.roblox.com', Referer: 'https://www.roblox.com/' },
    body: '{}'
  });
  const token = res.headers['x-csrf-token'];
  if (token) return token;

  // fallback: ขอจาก endpoint ที่ต้องล็อกอิน
  const res2 = await request('https://users.roblox.com/v1/users/authenticated', { headers: { Cookie: cookieHeader } });
  if (res2.headers['x-csrf-token']) return res2.headers['x-csrf-token'];

  throw new Error(`ขอ CSRF token ไม่สำเร็จ (HTTP ${res.status}) — Cookie อาจหมดอายุ`);
}

// ---------- Authentication ticket (หัวใจของการล็อกอินอัตโนมัติ) ----------
async function getAuthTicket(cookie) {
  const c = cleanCookie(cookie);
  if (!c) throw new Error('บัญชีนี้ไม่มี Cookie — เพิ่ม Cookie ก่อนเปิดเกม');

  const csrf = await getCsrfToken(c);
  const res = await request('https://auth.roblox.com/v1/authentication-ticket', {
    method: 'POST',
    headers: {
      Cookie: `.ROBLOSECURITY=${c}`,
      'X-CSRF-TOKEN': csrf,
      'Content-Type': 'application/json',
      Origin: 'https://www.roblox.com',
      Referer: 'https://www.roblox.com/',
      'RBX-For-Gameauth': 'true',
      'RBXAuthenticationNegotiation': '1'
    },
    body: '{}'
  });

  const ticket = res.headers['rbx-authentication-ticket'];
  if (ticket) return ticket;

  if (res.status === 401 || res.status === 403) {
    throw new Error('Cookie หมดอายุ/ถูกยกเลิก — ล็อกอินใหม่ผ่านเบราว์เซอร์แล้ววาง Cookie ใหม่');
  }
  if (res.status === 429) {
    throw new Error('Roblox จำกัดจำนวนคำขอ (429) — รอสักครู่แล้วลองใหม่');
  }
  throw new Error(`ขอ authentication ticket ไม่สำเร็จ (HTTP ${res.status})`);
}

// ---------- Place launcher URL (ให้ตัวเกมไปขอ join script เองด้วย ticket) ----------
function randomBrowserTrackerId() {
  return String(Math.floor(1000000000 + Math.random() * 8999999999));
}

function buildPlaceLauncherUrl({ placeId, jobId, accessCode, linkCode, browserTrackerId }) {
  const params = new URLSearchParams();
  params.set('request', 'RequestGame');
  params.set('browserTrackerId', browserTrackerId);
  params.set('placeId', String(placeId));
  params.set('isPlayTogetherGame', 'false');
  if (jobId) params.set('gameId', jobId);
  if (accessCode) params.set('accessCode', accessCode);
  if (linkCode) params.set('linkCode', linkCode);
  return `https://www.roblox.com/Game/PlaceLauncher.ashx?${params.toString()}`;
}

// ---------- สร้าง launch protocol ที่มี ticket (roblox-player:1+...) ----------
function buildLaunchProtocol({ ticket, placeLauncherUrl, browserTrackerId, launchMode = 'play' }) {
  const ts = Date.now();
  const enc = (v) => encodeURIComponent(String(v));
  return [
    'roblox-player:1',
    `launchmode:${launchMode}`,
    `gameinfo:${enc(ticket)}`,
    `launchtime:${ts}`,
    `placelauncherurl:${enc(placeLauncherUrl)}`,
    `browsertrackerid:${browserTrackerId}`,
    'robloxLocale:en_us',
    'gameLocale:en_us',
    'channel:',
    'LaunchExp:InApp'
  ].join('+');
}

// ---------- ตรวจว่า cookie ใช้ขอ ticket ได้จริง (ใช้เช็คก่อนเปิดเกม) ----------
async function verifyAuth(cookie) {
  const ticket = await getAuthTicket(cookie);
  return { ok: !!ticket, ticket };
}

// ---------- ตรวจว่า cookie คือบัญชีที่ถูกต้อง (กันกรณี cookie สลับบัญชี) ----------
async function getAuthenticatedUser(cookie) {
  const res = await request('https://users.roblox.com/v1/users/authenticated', {
    headers: { Cookie: `.ROBLOSECURITY=${cleanCookie(cookie)}` }
  });
  if (res.status === 200 && res.json && res.json.id) {
    return { id: res.json.id, username: res.json.name, displayName: res.json.displayName || res.json.name };
  }
  if (res.status === 401 || res.status === 403) throw new Error('Cookie ไม่ถูกต้องหรือหมดอายุ');
  throw new Error(`ตรวจสอบบัญชีไม่สำเร็จ (HTTP ${res.status})`);
}

// ---------- หาเกมเริ่มต้นของผู้ใช้ (กรณีไม่ได้ระบุ PlaceId) ----------
// ถ้าไม่มี placeId ตัวเกมจะเปิดขึ้นมาแต่ไม่มีเกมให้เข้า (ดูเหมือน "ไม่มีอะไรเกิดขึ้น")
async function getUserPlaces(userId) {
  try {
    const res = await request(`https://games.roblox.com/v2/users/${userId}/games?accessFilter=Public&limit=10&sortOrder=Desc`);
    if (res.status === 200 && res.json && Array.isArray(res.json.data)) {
      return res.json.data.map((g) => ({ placeId: g.rootPlace && g.rootPlace.id ? g.rootPlace.id : g.id, universeId: g.id, name: g.name }));
    }
  } catch (_) {}
  return [];
}

// ---------- รวมทุกขั้น: cookie -> launch protocol พร้อม ticket ----------
async function prepareLaunch({ cookie, placeId, jobId, accessCode, linkCode, user: knownUser }) {
  const user = knownUser || await getAuthenticatedUser(cookie);
  const ticket = await getAuthTicket(cookie);
  const browserTrackerId = randomBrowserTrackerId();
  const placeLauncherUrl = buildPlaceLauncherUrl({ placeId, jobId, accessCode, linkCode, browserTrackerId });
  const protocolUrl = buildLaunchProtocol({ ticket, placeLauncherUrl, browserTrackerId });
  logger.info(`ได้ authentication ticket ของ ${user.username} แล้ว (${String(ticket).slice(0, 12)}...)`);
  return { user, ticket, browserTrackerId, placeLauncherUrl, protocolUrl };
}

module.exports = {
  request, cleanCookie, getCsrfToken, getAuthTicket, buildPlaceLauncherUrl,
  buildLaunchProtocol, randomBrowserTrackerId, verifyAuth, getAuthenticatedUser, prepareLaunch,
  getUserPlaces
};
