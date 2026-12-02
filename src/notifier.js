'use strict';
// ---------------------------------------------------------------------------
// notifier.js — แจ้งเตือนผ่าน Discord Webhook
// ---------------------------------------------------------------------------
const https = require('https');
const logger = require('./logger');
const settings = require('./settings');

const COLORS = {
  launch: 0x4ade80,
  rejoin: 0xfbbf24,
  crash: 0xff5252,
  captcha: 0xfb923c,
  cookie: 0xa855f7,
  info: 0xff3b5c,
  tile: 0x38bdf8
};

const queue = [];
let flushing = false;

function isValidWebhook(url) {
  return typeof url === 'string' && /^https:\/\/(canary\.|ptb\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/i.test(url.trim());
}

function post(url, payload) {
  return new Promise((resolve, reject) => {
    let u;
    try { u = new URL(url); } catch (e) { return reject(new Error('Webhook URL ไม่ถูกต้อง')); }
    const body = JSON.stringify(payload);
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'Nekojom/1.0' }
    }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        if (res.statusCode >= 200 && res.statusCode < 300) resolve({ ok: true });
        else resolve({ ok: false, status: res.statusCode, body: data.slice(0, 300) });
      });
    });
    req.on('error', (e) => reject(e));
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    req.write(body);
    req.end();
  });
}

// ยิงพร้อม rate limit (Discord จำกัด 30 ข้อความ/นาที ต่อ webhook)
async function flush() {
  if (flushing) return;
  flushing = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      const r = await post(job.url, job.payload);
      if (!r.ok && r.status === 429) {
        logger.warn('Discord webhook ถูกจำกัด (429) — รอ 2 วินาทีแล้วส่งใหม่');
        await new Promise((res) => setTimeout(res, 2000));
        queue.unshift(job);
      } else if (!r.ok) {
        logger.warn(`ส่ง Discord ไม่สำเร็จ (HTTP ${r.status}) ${r.body || ''}`);
      }
    } catch (e) {
      logger.warn('ส่ง Discord ไม่สำเร็จ: ' + e.message);
    }
    await new Promise((res) => setTimeout(res, 1300));
  }
  flushing = false;
}

function buildEmbed({ title, description, color, fields, footer }) {
  return {
    content: '',
    embeds: [{
      title: title || 'Nekojom',
      description: description || undefined,
      color: color || COLORS.info,
      fields: fields || [],
      footer: { text: footer || 'Nekojom • Roblox Multi-Instance Manager' },
      timestamp: new Date().toISOString()
    }]
  };
}

/**
 * ส่งแจ้งเตือน
 * @param {string} type launch|rejoin|crash|captcha|cookie|info
 * @param {object} data { username, extra, fields }
 */
function notify(type, data = {}) {
  const s = settings.get();
  const url = (s.discordWebhookUrl || '').trim();
  if (!url || !isValidWebhook(url)) return { ok: false, reason: 'ยังไม่ได้ตั้ง Discord Webhook' };

  const enabled = {
    launch: s.notifyOnLaunch,
    rejoin: s.notifyOnRejoin,
    crash: s.notifyOnCrash,
    captcha: s.notifyOnCaptcha,
    cookie: s.notifyOnCookieExpired
  };
  if (enabled[type] === false) return { ok: false, reason: 'ปิดแจ้งเตือนประเภทนี้ไว้' };

  const titles = {
    launch: '🚀 เปิดเกม',
    rejoin: '🔁 Auto Rejoin',
    crash: '💥 เกมหลุด/ปิดตัว',
    captcha: '🛡 ตรวจพบ Captcha',
    cookie: '🍪 Cookie หมดอายุ',
    info: 'ℹ️ Nekojom'
  };
  const mention = s.notifyMentionRoleId ? `<@&${s.notifyMentionRoleId}> ` : '';
  const payload = buildEmbed({
    title: titles[type] || titles.info,
    description: data.description || undefined,
    color: COLORS[type] || COLORS.info,
    fields: data.fields || []
  });
  payload.content = mention || undefined;
  if (!payload.content) delete payload.content;

  queue.push({ url, payload });
  flush();
  return { ok: true, queued: true };
}

// ทดสอบ webhook
async function test() {
  const s = settings.get();
  const url = (s.discordWebhookUrl || '').trim();
  if (!isValidWebhook(url)) return { ok: false, error: 'Webhook URL ไม่ถูกต้อง (ต้องขึ้นต้น https://discord.com/api/webhooks/...)' };
  try {
    const r = await post(url, buildEmbed({
      title: '🐱 ทดสอบการแจ้งเตือน Nekojom',
      description: 'ถ้าเห็นข้อความนี้ แปลว่า Webhook ใช้งานได้แล้ว',
      color: COLORS.info,
      fields: [{ name: 'เครื่อง', value: process.env.COMPUTERNAME || 'Windows PC', inline: true }]
    }));
    if (r.ok) { logger.success('ทดสอบ Discord webhook สำเร็จ'); return { ok: true }; }
    return { ok: false, error: `Discord ตอบกลับ HTTP ${r.status}` };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

module.exports = { notify, test, isValidWebhook, COLORS };
