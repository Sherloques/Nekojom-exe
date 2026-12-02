'use strict';
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

let logFile = null;
let listeners = [];
let buffer = [];

function init(userDataDir) {
  try {
    const dir = userDataDir || app.getPath('userData');
    const logDir = path.join(dir, 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    const today = new Date().toISOString().slice(0, 10);
    logFile = path.join(logDir, `nekojom-${today}.log`);
  } catch (e) {
    logFile = null;
  }
}

function onLog(fn) { listeners.push(fn); }

function write(level, message) {
  const time = new Date().toLocaleTimeString('th-TH', { hour12: false });
  const entry = { time, level, message: String(message) };
  buffer.push(entry);
  if (buffer.length > 500) buffer = buffer.slice(-500);
  const line = `[${time}] [${level.toUpperCase()}] ${entry.message}\n`;
  if (logFile) {
    try { fs.appendFileSync(logFile, line, 'utf8'); } catch (_) {}
  }
  for (const fn of listeners) {
    try { fn(entry); } catch (_) {}
  }
  // Also print to console for dev
  if (level === 'error') console.error(line.trim());
  else console.log(line.trim());
}

module.exports = {
  init,
  onLog,
  getBuffer: () => buffer.slice(),
  info: (m) => write('info', m),
  warn: (m) => write('warn', m),
  error: (m) => write('error', m),
  success: (m) => write('success', m),
  getLogFile: () => logFile,
  clearBuffer: () => { buffer = []; }
};
