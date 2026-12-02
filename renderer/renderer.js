'use strict';
/* Nekojom renderer */
const $ = (id) => document.getElementById(id);
const api = window.nekojom;

let accounts = [];
let groups = [];
let settings = {};
let processes = [];
let launched = [];
let viewMode = 'grid';
let filter = 'all';
let search = '';
let editingId = null;
let addTab = 'cookie';
let procHistory = [];
let generatedProfiles = [];

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add('hidden'), 3200);
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function isRunning(accountId) {
  return launched.some((m) => m.accountId === accountId);
}
function runningPid(accountId) {
  const m = launched.find((x) => x.accountId === accountId);
  return m ? m.pid : null;
}
function hasCaptcha() {
  return processes.some((p) => p.captcha);
}

// ---------- Navigation ----------
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    document.querySelectorAll('.page').forEach((p) => p.classList.remove('active'));
    $('page-' + btn.dataset.page).classList.add('active');
    if (btn.dataset.page === 'charts') drawCharts();
    if (btn.dataset.page === 'groups') renderGroupAccounts();
    if (btn.dataset.page === 'mixer') renderMixAccounts();
    if (btn.dataset.page === 'screens') renderScreens();
  });
});

// ---------- Window controls ----------
$('minBtn').addEventListener('click', () => api.minimize());
$('maxBtn').addEventListener('click', () => api.maximize());
$('closeBtn').addEventListener('click', () => api.close());
$('themeBtn').addEventListener('click', () => toast('Nekojom ใช้ธีมมืด (Dark Red) ตามภาพตัวอย่าง'));
$('helpBtn').addEventListener('click', () => toast('Nekojom v1.0.0 — ดูวิธีใช้ในหน้า Credits / README'));

// ---------- Accounts rendering ----------
function filteredAccounts() {
  return accounts.filter((a) => {
    if (search && !(a.username.toLowerCase().includes(search) || String(a.userId).includes(search))) return false;
    if (filter === 'running') return isRunning(a.id);
    if (filter !== 'all' && a.status !== filter) return false;
    return true;
  });
}

function runningInfo(accountId) {
  const m = launched.find((x) => x.accountId === accountId);
  if (!m) return '';
  const pids = (m.pids || []).join(', ');
  const bits = [];
  if (pids) bits.push(`PID ${pids}`);
  if (m.method) bits.push(m.method === 'exe' || m.method === 'exe(fallback)' ? 'เปิดไฟล์ .exe' : 'protocol');
  if (m.loggedIn === false) bits.push('⚠ ไม่มี ticket');
  return bits.join(' · ');
}

function statusBadge(a) {
  if (isRunning(a.id)) return '<span class="badge running">● RUNNING</span>';
  if (a.status === 'valid') return '<span class="badge valid">✓ VALID</span>';
  if (a.status === 'expired') return '<span class="badge expired">◷ EXPIRED</span>';
  return '<span class="badge unknown">? UNKNOWN</span>';
}

function avatarHtml(a) {
  if (a.avatarUrl) return `<div class="avatar-wrap"><img src="${esc(a.avatarUrl)}" alt=""></div>`;
  return `<div class="avatar-wrap">🐱</div>`;
}

function renderAccounts() {
  const list = filteredAccounts();
  const grid = $('accountsGrid');
  const listEl = $('accountsList');

  if (viewMode === 'grid') {
    grid.classList.remove('hidden');
    listEl.classList.add('hidden');
    grid.innerHTML = list.map((a) => `
      <div class="account-card ${isRunning(a.id) ? 'running' : ''}">
        ${avatarHtml(a)}
        <div class="acc-name">${esc(a.displayName || a.username)} ${statusBadge(a)}${hasCaptcha() && isRunning(a.id) ? ' <span class="badge captcha">CAPTCHA?</span>' : ''}</div>
        <div class="acc-id">ID ${esc(a.userId || '-')} · @${esc(a.username)}${runningInfo(a.id) ? `<br>${runningInfo(a.id)}` : ''}</div>
        <div class="acc-actions">
          ${isRunning(a.id)
            ? `<button class="btn" data-act="stop" data-id="${a.id}">Stop</button>`
            : `<button class="btn" data-act="start" data-id="${a.id}">Start</button>`}
          <button class="icon-action" data-act="relaunch" data-id="${a.id}" title="เปิดไอดีเดิมซ้ำ (ปิดจอเก่าแล้วล็อกอินใหม่)">⧉</button>
          <button class="icon-action" data-act="rejoin" data-id="${a.id}" title="Rejoin เซิร์ฟเวอร์เดิม">↻</button>
          <button class="icon-action" data-act="edit" data-id="${a.id}" title="แก้ไข / วาง Cookie ใหม่">✎</button>
          <button class="icon-action" data-act="del" data-id="${a.id}" title="ลบ">🗑</button>
        </div>
      </div>`).join('') + `
      <button class="add-card" id="addCard"><span class="plus">+</span><span>Add account</span></button>`;
    const addBtn = $('addCard');
    if (addBtn) addBtn.addEventListener('click', openAddModal);
  } else {
    grid.classList.add('hidden');
    listEl.classList.remove('hidden');
    listEl.innerHTML = list.map((a) => `
      <div class="list-row">
        ${avatarHtml(a)}
        <div class="grow"><b>${esc(a.displayName || a.username)}</b> ${statusBadge(a)}<div class="acc-id" style="margin:2px 0 0">ID ${esc(a.userId || '-')} · @${esc(a.username)}</div></div>
        ${isRunning(a.id) ? `<button class="btn small" data-act="stop" data-id="${a.id}">Stop</button>` : `<button class="btn small" data-act="start" data-id="${a.id}">Start</button>`}
        <button class="icon-action" data-act="relaunch" data-id="${a.id}" title="เปิดไอดีเดิมซ้ำ">⧉</button>
        <button class="icon-action" data-act="rejoin" data-id="${a.id}" title="Rejoin">↻</button>
        <button class="icon-action" data-act="edit" data-id="${a.id}" title="แก้ไข">✎</button>
        <button class="icon-action" data-act="del" data-id="${a.id}" title="ลบ">🗑</button>
      </div>`).join('') || '<p class="hint">ไม่มีบัญชี</p>';
  }

  document.querySelectorAll('[data-act]').forEach((b) => {
    b.addEventListener('click', async () => {
      const id = b.dataset.id;
      const act = b.dataset.act;
      if (act === 'start') {
        b.disabled = true; b.textContent = '...';
        toast('กำลังแลก authentication ticket แล้วเปิดเกม...');
        const r = await api.launch(id);
        if (r.ok) toast('ส่ง ticket ให้ Roblox แล้ว — เกมจะล็อกอินอัตโนมัติ');
        else toast('เปิดไม่สำเร็จ: ' + r.error);
        setTimeout(refreshLaunched, 1500);
      } else if (act === 'relaunch') {
        b.disabled = true;
        toast('ปิดจอเก่าและเปิดไอดีเดิมซ้ำ...');
        const r = await api.relaunch(id);
        if (r.ok) toast('เปิดไอดีเดิมซ้ำแล้ว');
        else toast('เปิดซ้ำไม่สำเร็จ: ' + r.error);
        setTimeout(refreshLaunched, 2500);
      } else if (act === 'stop') {
        await api.stop(id);
        toast('หยุดแล้ว');
        setTimeout(refreshLaunched, 800);
      } else if (act === 'rejoin') {
        const a = accounts.find((x) => x.id === id);
        if (!a || !a.placeId) { toast('บัญชีนี้ยังไม่มี PlaceId — กด ✎ เพื่อใส่ PlaceId/JobId'); return; }
        await api.rejoin(a.placeId, a.jobId);
        toast('Rejoin แล้ว');
      } else if (act === 'edit') {
        openEditModal(id);
      } else if (act === 'del') {
        if (confirm('ลบบัญชีนี้?')) {
          accounts = await api.removeAccount(id);
          renderAll();
          toast('ลบบัญชีแล้ว');
        }
      }
    });
  });

  $('accountsSub').textContent = `${accounts.length} account saved`;
  $('savedCount').textContent = `${accounts.length} account saved`;
  $('savedSub').textContent = 'Last saved just now';
}

function renderAll() {
  renderAccounts();
  updateStats();
  renderGroupAccounts();
  renderMixAccounts();
}

function updateStats() {
  $('statAccounts').textContent = accounts.length;
  $('statValid').textContent = accounts.filter((a) => a.status === 'valid').length;
  $('statExpired').textContent = accounts.filter((a) => a.status === 'expired').length;
  $('statRunning').textContent = processes.length;
  const owners = processes.filter((p) => p.owner).map((p) => p.owner);
  $('procStatus').textContent = `Roblox: ${processes.length} process${owners.length ? ' · ' + owners.join(', ') : ''}${hasCaptcha() ? ' · ⚠ พบ Captcha?' : ''}`;
}

// ---------- Search / Filter / View ----------
$('searchInput').addEventListener('input', (e) => { search = e.target.value.toLowerCase().trim(); renderAccounts(); });
$('filterBtn').addEventListener('click', () => $('filterBar').classList.toggle('hidden'));
document.querySelectorAll('.chip').forEach((c) => {
  c.addEventListener('click', () => {
    document.querySelectorAll('.chip').forEach((x) => x.classList.remove('active'));
    c.classList.add('active');
    filter = c.dataset.filter;
    renderAccounts();
  });
});
$('gridBtn').addEventListener('click', () => { viewMode = 'grid'; $('gridBtn').classList.add('active'); $('listBtn').classList.remove('active'); renderAccounts(); });
$('listBtn').addEventListener('click', () => { viewMode = 'list'; $('listBtn').classList.add('active'); $('gridBtn').classList.remove('active'); renderAccounts(); });

// ---------- Toolbar actions ----------
$('checkAllBtn').addEventListener('click', async () => {
  toast('กำลังตรวจสอบ Cookie...');
  const r = await api.checkAll();
  if (r.ok) { accounts = r.accounts; renderAll(); toast('ตรวจสอบเสร็จแล้ว'); }
  else toast('ตรวจสอบไม่สำเร็จ: ' + r.error);
});
$('captchaBtn').addEventListener('click', async () => {
  toast('กำลังเช็ค Captcha...');
  const r = await api.checkCaptcha();
  if (r.ok) toast(r.hits > 0 ? `⚠ พบ Captcha ${r.hits} หน้าต่าง` : `✓ ไม่พบ Captcha (${r.total} process)`);
  else toast('เช็ค Captcha ไม่สำเร็จ: ' + r.error);
});
$('launchAllBtn').addEventListener('click', async () => {
  const ids = accounts.map((a) => a.id);
  if (!ids.length) { toast('ยังไม่มีบัญชี'); return; }
  toast(`กำลังเปิด ${ids.length} บัญชี...`);
  await api.launchMany(ids);
  setTimeout(refreshLaunched, 2000);
});
$('launchDoubleBtn').addEventListener('click', async () => {
  if (!accounts.length) { toast('ยังไม่มีบัญชี'); return; }
  const ids = accounts.map((a) => a.id);
  toast(`กำลังเปิดไอดีเดิมซ้ำ ${ids.length} บัญชี (ปิดจอเก่า → ล็อกอินใหม่)...`);
  const r = await api.launchAllDoubled(ids);
  toast(r.ok ? `เปิดซ้ำแล้ว ${r.launched} บัญชี` : 'เปิดซ้ำไม่สำเร็จ: ' + r.error);
  setTimeout(refreshLaunched, 3000);
});
$('diagBtn').addEventListener('click', async () => {
  const out = $('diagOutput');
  out.textContent = 'กำลังตรวจระบบ...\n';
  const r = await api.diagnose();
  if (!r.ok) { out.textContent += 'ตรวจไม่สำเร็จ: ' + r.error; return; }
  out.textContent = '';
  r.checks.forEach((c) => {
    out.textContent += `${c.ok ? '✓' : '✗'} ${c.name}\n   → ${c.detail}\n`;
  });
  out.scrollTop = out.scrollHeight;
});
$('verifyAllBtn').addEventListener('click', async () => {
  if (!accounts.length) { toast('ยังไม่มีบัญชี'); return; }
  const out = $('verifyOutput');
  out.textContent = 'กำลังตรวจ authentication ticket...\n';
  for (const a of accounts) {
    const r = await api.verifyAuth(a.id);
    out.textContent += r.ok
      ? `✓ ${a.username} — ล็อกอินได้ (ticket ${r.ticket}) บัญชีจริง: ${r.user.username} (ID ${r.user.id})\n`
      : `✗ ${a.username} — ${r.error}\n`;
    out.scrollTop = out.scrollHeight;
  }
  toast('ตรวจการล็อกอินเสร็จแล้ว — ดูผลในหน้า Settings');
  document.querySelector('.nav-item[data-page="settings"]').click();
});
$('killBtn').addEventListener('click', async () => {
  if (!confirm('Kill Roblox ทั้งหมด?')) return;
  await api.killAll();
  toast('Kill Roblox แล้ว');
  setTimeout(refreshLaunched, 1000);
});
$('antiAfkToggle').addEventListener('change', async (e) => {
  settings = await api.saveSettings({ antiAfk: e.target.checked });
  toast(e.target.checked ? 'เปิด Anti-AFK แล้ว' : 'ปิด Anti-AFK แล้ว');
});

// ---------- Add Account Modal ----------
function openAddModal() {
  $('modalOverlay').classList.remove('hidden');
  $('modalError').textContent = '';
  $('cookieInput').value = ''; $('pwUsername').value = ''; $('pwPassword').value = '';
  $('accPlaceId').value = ''; $('accJobId').value = '';
}
function closeAddModal() { $('modalOverlay').classList.add('hidden'); }
$('modalClose').addEventListener('click', closeAddModal);
$('modalCancel').addEventListener('click', closeAddModal);
$('modalOverlay').addEventListener('click', (e) => { if (e.target === $('modalOverlay')) closeAddModal(); });

document.querySelectorAll('.tab').forEach((t) => {
  t.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach((x) => x.classList.remove('active'));
    t.classList.add('active');
    addTab = t.dataset.tab;
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
    $('tab-' + addTab).classList.add('active');
  });
});

$('browserLoginBtn').addEventListener('click', async () => {
  await api.openBrowserLogin(null);
  toast('เปิดหน้าต่าง Login แล้ว — เข้าสู่ระบบให้เรียบร้อย');
});

$('modalSave').addEventListener('click', async () => {
  const extra = { placeId: $('accPlaceId').value.trim(), jobId: $('accJobId').value.trim() };
  $('modalSave').disabled = true;
  $('modalSave').textContent = 'กำลังตรวจสอบ...';
  $('modalError').textContent = '';
  try {
    let r;
    if (addTab === 'cookie') {
      const cookie = $('cookieInput').value.trim();
      if (!cookie) { $('modalError').textContent = 'กรุณาวาง Cookie ก่อน'; return; }
      r = await api.addCookie(cookie, extra);
    } else if (addTab === 'password') {
      const u = $('pwUsername').value.trim();
      const p = $('pwPassword').value;
      if (!u || !p) { $('modalError').textContent = 'กรุณากรอกชื่อผู้ใช้และรหัสผ่าน'; return; }
      r = await api.addCredentials(u, p, extra);
      if (r.ok) {
        toast('เพิ่มบัญชีแล้ว — กำลังเปิดเบราว์เซอร์ Login เพื่อรับ Cookie...');
        await api.openBrowserLogin(r.account.id);
      }
    } else {
      $('modalError').textContent = 'ใช้ปุ่ม "เปิดหน้าต่าง Login" ในแท็บเบราว์เซอร์';
      return;
    }
    if (r.ok) {
      accounts = await api.listAccounts();
      renderAll();
      closeAddModal();
      toast('เพิ่มบัญชีสำเร็จ: ' + (r.account ? r.account.username : ''));
    } else {
      $('modalError').textContent = r.error || 'เพิ่มบัญชีไม่สำเร็จ';
    }
  } finally {
    $('modalSave').disabled = false;
    $('modalSave').textContent = 'เพิ่มบัญชี';
  }
});

// ---------- Edit Modal ----------
function openEditModal(id) {
  const a = accounts.find((x) => x.id === id);
  if (!a) return;
  editingId = id;
  $('editDisplayName').value = a.displayName || '';
  $('editPlaceId').value = a.placeId || '';
  $('editJobId').value = a.jobId || '';
  $('editGroup').value = a.group || '';
  $('editCookie').value = '';
  $('editError').textContent = '';
  $('editOverlay').classList.remove('hidden');
}
function closeEditModal() { $('editOverlay').classList.add('hidden'); editingId = null; }
$('editClose').addEventListener('click', closeEditModal);
$('editCancel').addEventListener('click', closeEditModal);
$('editSave').addEventListener('click', async () => {
  if (!editingId) return;
  await api.updateAccount(editingId, {
    displayName: $('editDisplayName').value.trim(),
    placeId: $('editPlaceId').value.trim(),
    jobId: $('editJobId').value.trim(),
    group: $('editGroup').value.trim()
  });
  const newCookie = $('editCookie').value.trim();
  if (newCookie) {
    const r = await api.setCookie(editingId, newCookie);
    if (!r.ok) { $('editError').textContent = r.error; return; }
  }
  accounts = await api.listAccounts();
  renderAll();
  closeEditModal();
  toast('บันทึกแล้ว');
});

// ---------- Groups ----------
function renderGroupAccounts() {
  $('groupAccounts').innerHTML = accounts.map((a) =>
    `<label><input type="checkbox" class="grp-acc" value="${a.id}"> ${esc(a.username)} (ID ${esc(a.userId)})</label>`).join('') || '<p class="hint">ยังไม่มีบัญชี</p>';
  $('groupsList').innerHTML = groups.map((g) => `
    <div class="group-card">
      <div class="grow"><b>${esc(g.name)}</b><div class="hint">${g.accountIds.length} บัญชี</div></div>
      <button class="btn small" data-grp-launch="${g.id}">▶ เปิดกลุ่ม</button>
      <button class="icon-action" data-grp-del="${g.id}">🗑</button>
    </div>`).join('') || '<p class="hint">ยังไม่มีกลุ่ม</p>';
  document.querySelectorAll('[data-grp-launch]').forEach((b) => b.addEventListener('click', async () => {
    const g = groups.find((x) => x.id === b.dataset.grpLaunch);
    if (g) { toast('กำลังเปิดกลุ่ม ' + g.name); await api.launchMany(g.accountIds); setTimeout(refreshLaunched, 2000); }
  }));
  document.querySelectorAll('[data-grp-del]').forEach((b) => b.addEventListener('click', async () => {
    groups = await api.removeGroup(b.dataset.grpDel);
    renderGroupAccounts();
  }));
}
$('createGroupBtn').addEventListener('click', async () => {
  const name = $('groupName').value.trim();
  if (!name) { toast('กรอกชื่อกลุ่มก่อน'); return; }
  const ids = [...document.querySelectorAll('.grp-acc:checked')].map((c) => c.value);
  groups = await api.addGroup(name, ids);
  $('groupName').value = '';
  renderGroupAccounts();
  toast('สร้างกลุ่มแล้ว');
});

// ---------- Screens (Multiple Roblox Screen) ----------
async function renderScreens() {
  const grid = $('screensGrid');
  const list = await api.listWindows();
  const procs = (list && list.processes) || [];
  const bounds = (list && list.bounds) || [];
  const launchedNow = await api.launched();
  const states = (await api.rejoinState()) || {};

  if (!procs.length) {
    grid.innerHTML = `<div class="add-card" style="min-height:220px"><span class="plus">🖥</span><span>ยังไม่มีหน้าต่าง Roblox</span><span class="hint">กด Start ที่หน้า Accounts เพื่อเปิดจอ</span></div>`;
    $('boundsInfo').textContent = 'ยังไม่มีข้อมูล';
    return;
  }

  grid.innerHTML = procs.map((p) => {
    const m = (launchedNow || []).find((x) => (x.pids || []).includes(p.Id));
    const b = bounds.find((x) => x.pid === p.Id);
    const st = m ? states[m.accountId] : null;
    const name = m ? (m.username || 'Roblox') : (p.Title || 'Roblox');
    const captcha = p.captcha ? '<span class="badge captcha">CAPTCHA?</span>' : '';
    const rejoin = st && st.attempts ? `<span class="rejoin-chip">Rejoin ${st.attempts}×</span>` : '';
    return `
      <div class="screen-card">
        <div class="screen-thumb">
          <span class="pid-badge">PID ${p.Id}</span>
          <div class="eq"><i style="height:20px"></i><i style="height:34px"></i><i style="height:44px"></i><i style="height:26px"></i><i style="height:14px"></i></div>
        </div>
        <div class="screen-body">
          <div class="screen-name">${esc(name)} ${captcha}${rejoin}</div>
          <div class="screen-meta">
            ${p.Title ? esc(String(p.Title).slice(0, 42)) + '<br>' : ''}
            ${b ? `ขนาด ${b.w}×${b.h} @ ${b.x},${b.y}` : 'ยังไม่ทราบขนาด'}<br>
            CPU ${p.CPU || 0}s · RAM ${p.WS || 0} MB
          </div>
          <div class="screen-actions">
            <button class="btn" data-scr-focus="${p.Id}">โฟกัส</button>
            <button class="icon-action" data-scr-min="${p.Id}" title="ย่อหน้าต่าง">—</button>
            ${m ? `<button class="icon-action" data-scr-relaunch="${esc(m.accountId)}" title="เปิดไอดีเดิมซ้ำ">⧉</button>
                   <button class="icon-action" data-scr-reset="${esc(m.accountId)}" title="รีเซ็ตตัวนับ Rejoin">↺</button>` : ''}
          </div>
        </div>
      </div>`;
  }).join('');

  $('boundsInfo').textContent = `${procs.length} หน้าต่าง`;

  grid.querySelectorAll('[data-scr-focus]').forEach((b) => b.addEventListener('click', async () => {
    await api.focusWindow(Number(b.dataset.scrFocus));
  }));
  grid.querySelectorAll('[data-scr-min]').forEach((b) => b.addEventListener('click', async () => {
    await api.minimizeWindow(Number(b.dataset.scrMin));
  }));
  grid.querySelectorAll('[data-scr-relaunch]').forEach((b) => b.addEventListener('click', async () => {
    toast('กำลังเปิดไอดีเดิมซ้ำ...');
    const r = await api.relaunch(b.dataset.scrRelaunch);
    toast(r.ok ? 'เปิดไอดีเดิมซ้ำแล้ว' : 'ไม่สำเร็จ: ' + r.error);
    setTimeout(renderScreens, 3000);
  }));
  grid.querySelectorAll('[data-scr-reset]').forEach((b) => b.addEventListener('click', async () => {
    await api.resetRejoin(b.dataset.scrReset);
    toast('รีเซ็ตตัวนับ Rejoin แล้ว');
    renderScreens();
  }));
}

$('tileBtn').addEventListener('click', async () => {
  const cols = parseInt($('tileCols').value, 10) || 2;
  const r = await api.tileWindows(cols);
  toast(r.ok ? `จัดหน้าต่าง ${r.count} จอ (${r.columns} คอลัมน์)` : 'จัดไม่สำเร็จ: ' + r.error);
  setTimeout(renderScreens, 1500);
});
$('saveBoundsBtn').addEventListener('click', async () => {
  const r = await api.saveBounds();
  toast(r.ok ? `จำขนาดหน้าต่าง ${r.saved} จอแล้ว` : 'จำขนาดไม่สำเร็จ');
  renderScreens();
});
$('clearCookiesBtn2').addEventListener('click', async () => {
  const r = await api.clearCookies();
  toast(r.ok ? `ล้าง Cookie แล้ว ${r.cleared.length} ไฟล์` : 'ล้างไม่สำเร็จ: ' + r.error);
});

// ---------- Charts ----------
function drawLineChart(canvas, data, label) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#3a1a1a'; ctx.lineWidth = 1;
  for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(0, (H / 5) * i); ctx.lineTo(W, (H / 5) * i); ctx.stroke(); }
  if (data.length < 2) { ctx.fillStyle = '#a88a8a'; ctx.font = '13px sans-serif'; ctx.fillText('รอข้อมูล... (เปิด Roblox เพื่อดูกราฟ)', 16, 30); return; }
  const max = Math.max(1, ...data);
  ctx.strokeStyle = '#ff3b5c'; ctx.lineWidth = 2; ctx.beginPath();
  data.forEach((v, i) => {
    const x = (i / (data.length - 1)) * (W - 20) + 10;
    const y = H - 10 - (v / max) * (H - 30);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = '#a88a8a'; ctx.font = '12px sans-serif';
  ctx.fillText(`${label} สูงสุด: ${max}`, 10, 18);
}
function drawBarChart(canvas, items) {
  const ctx = canvas.getContext('2d');
  const W = canvas.width, H = canvas.height;
  ctx.clearRect(0, 0, W, H);
  const max = Math.max(1, ...items.map((i) => i.value));
  const bw = Math.min(90, (W - 40) / items.length - 20);
  items.forEach((item, i) => {
    const x = 30 + i * ((W - 60) / items.length) + ((W - 60) / items.length - bw) / 2;
    const h = (item.value / max) * (H - 60);
    ctx.fillStyle = item.color;
    ctx.fillRect(x, H - 30 - h, bw, h);
    ctx.fillStyle = '#f5e9e9'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(String(item.value), x + bw / 2, H - 36 - h);
    ctx.fillStyle = '#a88a8a'; ctx.font = '12px sans-serif';
    ctx.fillText(item.label, x + bw / 2, H - 12);
    ctx.textAlign = 'left';
  });
}
function drawCharts() {
  drawLineChart($('procChart'), procHistory, 'Roblox process');
  drawBarChart($('statusChart'), [
    { label: 'Valid', value: accounts.filter((a) => a.status === 'valid').length, color: '#4ade80' },
    { label: 'Expired', value: accounts.filter((a) => a.status === 'expired').length, color: '#ff5252' },
    { label: 'Unknown', value: accounts.filter((a) => a.status === 'unknown').length, color: '#fbbf24' },
    { label: 'Running', value: processes.length, color: '#ff3b5c' }
  ]);
}

// ---------- Mixer ----------
function renderMixAccounts() {
  $('mixAccounts').innerHTML = accounts.map((a) =>
    `<label><input type="checkbox" class="mix-acc" value="${a.id}" checked> ${esc(a.username)}</label>`).join('') || '<p class="hint">ยังไม่มีบัญชี</p>';
}
$('mixLaunchBtn').addEventListener('click', async () => {
  const ids = [...document.querySelectorAll('.mix-acc:checked')].map((c) => c.value);
  if (!ids.length) { toast('เลือกบัญชีอย่างน้อย 1 บัญชี'); return; }
  // สุ่มลำดับ
  const shuffled = ids.sort(() => Math.random() - 0.5);
  const fpsMin = parseInt($('mixFpsMin').value, 10) || 30;
  const fpsMax = parseInt($('mixFpsMax').value, 10) || 60;
  const fps = Math.round(fpsMin + Math.random() * Math.max(0, fpsMax - fpsMin));
  toast(`🎲 Mix: สุ่ม FPS=${fps}, เปิด ${shuffled.length} บัญชีแบบสุ่มลำดับ`);
  await api.applyFps(fps);
  await api.launchMany(shuffled);
  setTimeout(refreshLaunched, 2500);
});

// ---------- Generator ----------
$('genProfileBtn').addEventListener('click', () => {
  const n = Math.min(50, Math.max(1, parseInt($('genCount').value, 10) || 5));
  generatedProfiles = [];
  for (let i = 0; i < n; i++) {
    generatedProfiles.push({
      profile: 'nekojom_' + Math.random().toString(36).slice(2, 8),
      fpsCap: [30, 45, 60, 90, 120][Math.floor(Math.random() * 5)],
      cpuCores: [1, 2, 4][Math.floor(Math.random() * 3)],
      ramLimitMB: [1024, 2048, 4096][Math.floor(Math.random() * 3)],
      autoRejoin: Math.random() > 0.5
    });
  }
  $('genOutput').textContent = JSON.stringify(generatedProfiles, null, 2);
  toast(`สร้าง ${n} โปรไฟล์แล้ว`);
});
$('genCopyBtn').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('genOutput').textContent); toast('คัดลอกแล้ว'); }
  catch (_) { toast('คัดลอกไม่ได้ — เลือกข้อความแล้ว Ctrl+C'); }
});
function genLink() {
  const placeId = $('genPlaceId').value.trim();
  const jobId = $('genJobId').value.trim();
  if (!placeId) return '';
  return jobId ? `roblox://game/start?placeId=${placeId}&gameId=${jobId}` : `roblox://experiences/start?placeId=${placeId}`;
}
$('genLinkBtn').addEventListener('click', () => {
  const link = genLink();
  $('genLinkOutput').textContent = link || 'กรอก PlaceId ก่อน';
});
$('genOpenBtn').addEventListener('click', async () => {
  const link = genLink();
  if (!link) { toast('กรอก PlaceId ก่อน'); return; }
  await api.openExternal(link);
});
$('genBatBtn').addEventListener('click', async () => {
  const exe = await api.findExe();
  if (!exe) { toast('ไม่พบ RobloxPlayerBeta.exe — ตั้งค่า path ใน Settings ก่อน'); return; }
  const lines = ['@echo off', 'title Nekojom Multi-Launch', `set ROBLOX="${exe}"`, ''];
  accounts.forEach((a, i) => {
    if (a.placeId) lines.push(`start "Nekojom-${i + 1}" %ROBLOX%`, `start "" "roblox://experiences/start?placeId=${a.placeId}"`, 'timeout /t 3 /nobreak >nul');
  });
  const content = lines.join('\r\n');
  const blob = new Blob([content], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'Nekojom-MultiLaunch.bat'; a.click();
  URL.revokeObjectURL(url);
  toast('สร้างไฟล์ .bat แล้ว (ดาวน์โหลด)');
});

// ---------- Settings ----------
async function loadSettings() {
  settings = await api.getSettings();
  $('setExePath').value = settings.robloxExePath || '';
  $('setLaunchMethod').value = settings.launchMethod || 'deeplink';
  $('setLaunchDelay').value = settings.launchDelayMs != null ? Math.round(settings.launchDelayMs / 1000) : 3;
  $('setDefaultPlaceId').value = settings.defaultPlaceId || '';
  $('setMultiInstance').checked = settings.multiInstance !== false;
  $('setPreventDuplicate').checked = settings.preventDuplicate !== false;
  $('setAutoRejoin').checked = !!settings.autoRejoin;
  $('setRejoinDelay').value = settings.rejoinDelaySec || 5;
  $('setRejoinJitter').value = settings.rejoinJitterSec != null ? settings.rejoinJitterSec : 3;
  $('setRejoinMaxAttempts').value = settings.rejoinMaxAttempts || 0;
  $('setRejoinMaxDelay').value = settings.rejoinMaxDelaySec || 300;
  $('setRejoinOnlyAfter').value = settings.rejoinOnlyAfterSec != null ? settings.rejoinOnlyAfterSec : 20;
  $('setRejoinMaxConcurrent').value = settings.rejoinMaxConcurrent || 3;
  $('setRejoinResetAfter').value = settings.rejoinResetAfterMin || 30;
  $('setRejoinBackoff').checked = settings.rejoinBackoff !== false;
  $('setRejoinSameServer').checked = settings.rejoinSameServer !== false;
  $('setWebhook').value = settings.discordWebhookUrl || '';
  $('setNotifyLaunch').checked = settings.notifyOnLaunch !== false;
  $('setNotifyCrash').checked = settings.notifyOnCrash !== false;
  $('setNotifyRejoin').checked = settings.notifyOnRejoin !== false;
  $('setNotifyCaptcha').checked = settings.notifyOnCaptcha !== false;
  $('setNotifyCookie').checked = settings.notifyOnCookieExpired !== false;
  $('setNotifyRole').value = settings.notifyMentionRoleId || '';
  $('setClearCookies').checked = settings.clearCookiesOnRun !== false;
  $('setCookieBackup').checked = settings.keepCookieBackup !== false;
  $('setClearLogs').checked = !!settings.clearCookiesAlsoLogs;
  $('setRememberWindow').checked = settings.rememberWindow !== false;
  $('setTileColumns').value = String(settings.tileColumns || 2);
  $('tileCols').value = String(settings.tileColumns || 2);
  updateRejoinPreview();
  $('setCaptchaCheck').checked = !!settings.captchaCheck;
  $('setCaptchaPause').checked = !!settings.captchaPauseRejoin;
  $('setAntiAfk').checked = !!settings.antiAfk;
  $('antiAfkToggle').checked = !!settings.antiAfk;
  $('setAntiAfkInterval').value = settings.antiAfkIntervalSec || 120;
  $('setFpsLock').checked = !!settings.fpsLockEnabled;
  $('setFpsCap').value = settings.fpsCap || 60;
  $('setCpuLock').checked = !!settings.cpuLockEnabled;
  $('setCpuCores').value = settings.cpuCores || 2;
  $('setCpuPriority').value = settings.cpuPriority || 'BelowNormal';
  $('setRamLock').checked = !!settings.ramLockEnabled;
  $('setRamLimit').value = settings.ramLimitMB || 2048;
  $('setAutoUpdate').checked = !!settings.autoUpdate;
  $('setUpdateUrl').value = settings.updateUrl || '';
  const exe = await api.findExe();
  $('exeFound').textContent = exe ? `✓ พบ Roblox: ${exe}` : '⚠ ไม่พบ RobloxPlayerBeta.exe (ติดตั้ง Roblox Player ก่อน)';
}
$('pickExeBtn').addEventListener('click', async () => {
  const f = await api.pickFile([{ name: 'RobloxPlayerBeta', extensions: ['exe'] }]);
  if (f) $('setExePath').value = f;
});
$('saveSettingsBtn').addEventListener('click', async () => {
  settings = await api.saveSettings({
    robloxExePath: $('setExePath').value.trim(),
    launchMethod: $('setLaunchMethod').value,
    launchDelayMs: (parseInt($('setLaunchDelay').value, 10) || 0) * 1000,
    defaultPlaceId: $('setDefaultPlaceId').value.trim(),
    multiInstance: $('setMultiInstance').checked,
    preventDuplicate: $('setPreventDuplicate').checked,
    autoRejoin: $('setAutoRejoin').checked,
    rejoinDelaySec: parseInt($('setRejoinDelay').value, 10) || 5,
    rejoinJitterSec: parseInt($('setRejoinJitter').value, 10) || 0,
    rejoinMaxAttempts: parseInt($('setRejoinMaxAttempts').value, 10) || 0,
    rejoinMaxDelaySec: parseInt($('setRejoinMaxDelay').value, 10) || 300,
    rejoinOnlyAfterSec: parseInt($('setRejoinOnlyAfter').value, 10) || 0,
    rejoinMaxConcurrent: parseInt($('setRejoinMaxConcurrent').value, 10) || 3,
    rejoinResetAfterMin: parseInt($('setRejoinResetAfter').value, 10) || 30,
    rejoinBackoff: $('setRejoinBackoff').checked,
    rejoinSameServer: $('setRejoinSameServer').checked,
    discordWebhookUrl: $('setWebhook').value.trim(),
    notifyOnLaunch: $('setNotifyLaunch').checked,
    notifyOnCrash: $('setNotifyCrash').checked,
    notifyOnRejoin: $('setNotifyRejoin').checked,
    notifyOnCaptcha: $('setNotifyCaptcha').checked,
    notifyOnCookieExpired: $('setNotifyCookie').checked,
    notifyMentionRoleId: $('setNotifyRole').value.trim(),
    clearCookiesOnRun: $('setClearCookies').checked,
    keepCookieBackup: $('setCookieBackup').checked,
    clearCookiesAlsoLogs: $('setClearLogs').checked,
    rememberWindow: $('setRememberWindow').checked,
    tileColumns: parseInt($('setTileColumns').value, 10) || 2,
    captchaCheck: $('setCaptchaCheck').checked,
    captchaPauseRejoin: $('setCaptchaPause').checked,
    antiAfk: $('setAntiAfk').checked,
    antiAfkIntervalSec: parseInt($('setAntiAfkInterval').value, 10) || 120,
    fpsLockEnabled: $('setFpsLock').checked,
    fpsCap: parseInt($('setFpsCap').value, 10) || 60,
    cpuLockEnabled: $('setCpuLock').checked,
    cpuCores: parseInt($('setCpuCores').value, 10) || 2,
    cpuPriority: $('setCpuPriority').value,
    ramLockEnabled: $('setRamLock').checked,
    ramLimitMB: parseInt($('setRamLimit').value, 10) || 2048,
    autoUpdate: $('setAutoUpdate').checked,
    updateUrl: $('setUpdateUrl').value.trim()
  });
  $('antiAfkToggle').checked = settings.antiAfk;
  toast('บันทึก Settings แล้ว');
});
function updateRejoinPreview() {
  const base = parseInt($('setRejoinDelay').value, 10) || 5;
  const jitter = parseInt($('setRejoinJitter').value, 10) || 0;
  const backoff = $('setRejoinBackoff').checked;
  const cap = parseInt($('setRejoinMaxDelay').value, 10) || 300;
  const sim = [1, 2, 3, 4].map((n) => {
    let d = base + Math.round(jitter / 2);
    if (backoff && n > 1) d = d * Math.pow(1.8, Math.min(n - 1, 5));
    return `ครั้งที่ ${n}: ~${Math.min(cap, Math.round(d))} วิ`;
  });
  $('rejoinPreview').value = sim.join('   |   ');
}
['setRejoinDelay', 'setRejoinJitter', 'setRejoinBackoff', 'setRejoinMaxDelay'].forEach((id) => {
  const el = $(id); if (el) el.addEventListener('input', updateRejoinPreview);
  if (el) el.addEventListener('change', updateRejoinPreview);
});

$('testWebhookBtn').addEventListener('click', async () => {
  await api.saveSettings({ discordWebhookUrl: $('setWebhook').value.trim() });
  $('webhookStatus').textContent = 'กำลังส่งข้อความทดสอบ...';
  const r = await api.testWebhook();
  $('webhookStatus').textContent = r.ok ? '✓ ส่งสำเร็จ — เช็คในช่อง Discord แล้ว' : '✗ ' + r.error;
  $('webhookStatus').style.color = r.ok ? 'var(--ok)' : 'var(--danger)';
});
$('clearCookiesBtn').addEventListener('click', async () => {
  const r = await api.clearCookies();
  $('cookieStatus').textContent = r.ok ? `ล้างแล้ว ${r.cleared.length} ไฟล์` : 'ล้างไม่สำเร็จ: ' + r.error;
  toast(r.ok ? `ล้าง Roblox cookie ${r.cleared.length} ไฟล์` : 'ล้างไม่สำเร็จ');
});

$('applyFpsBtn').addEventListener('click', async () => {
  const r = await api.applyFps(parseInt($('setFpsCap').value, 10) || 60);
  toast(r.ok ? `Lock FPS = ${r.cap} แล้ว` : 'ไม่สำเร็จ: ' + r.error);
});
$('applyCpuRamBtn').addEventListener('click', async () => {
  // บันทึกก่อนเพื่อให้ค่าใหม่มีผล
  await $('saveSettingsBtn').click();
  const r = await api.applyCpuRam([]);
  toast(r.ok ? `Lock CPU/RAM ${r.count} process แล้ว` : 'ไม่สำเร็จ: ' + r.error);
});
$('checkUpdateBtn').addEventListener('click', async () => {
  $('updateStatus').textContent = 'กำลังตรวจสอบ...';
  const r = await api.checkUpdate();
  if (!r.ok) { $('updateStatus').textContent = r.message; return; }
  if (r.hasUpdate) {
    $('updateStatus').textContent = `มีเวอร์ชันใหม่ v${r.latest} (ปัจจุบัน v${r.current})`;
    if (confirm(`พบอัปเดต v${r.latest} — ดาวน์โหลดและติดตั้งเลย?`)) {
      $('updateProgressWrap').classList.remove('hidden');
      const res = await api.installUpdate(r.downloadUrl);
      if (!res.ok) toast('ติดตั้งอัปเดตไม่สำเร็จ: ' + res.error);
    }
  } else {
    $('updateStatus').textContent = `ใช้เวอร์ชันล่าสุดแล้ว (v${r.current})`;
  }
});
api.onUpdateAvailable((r) => {
  toast(`มีอัปเดตใหม่ v${r.latest}`);
  $('updateStatus').textContent = `มีเวอร์ชันใหม่ v${r.latest}`;
});
api.onUpdateProgress((pct) => {
  $('updateProgressBar').style.width = pct + '%';
  $('updateProgressText').textContent = `กำลังดาวน์โหลด... ${pct}%`;
});

// ---------- Logs ----------
function addLogLine(entry) {
  const box = $('logsBox');
  const div = document.createElement('div');
  div.className = 'log-line ' + (entry.level || '');
  div.innerHTML = `<span class="t">[${esc(entry.time)}]</span> ${esc(entry.message)}`;
  box.appendChild(div);
  while (box.children.length > 400) box.removeChild(box.firstChild);
  box.scrollTop = box.scrollHeight;
}
api.onLog(addLogLine);
$('clearLogsBtn').addEventListener('click', async () => { await api.clearLogs(); $('logsBox').innerHTML = ''; });
$('exportLogsBtn').addEventListener('click', async () => { await api.exportLogs(); toast('เปิดโฟลเดอร์ Log แล้ว'); });

// ---------- Processes polling (จาก main) ----------
api.onProcesses((list) => {
  processes = list || [];
  procHistory.push(processes.length);
  if (procHistory.length > 60) procHistory.shift();
  updateStats();
  // อัปเดตปุ่ม Start/Stop โดย re-render แบบเบา (เฉพาะเมื่อจำนวนเปลี่ยน)
  renderAccounts();
  if ($('page-charts').classList.contains('active')) drawCharts();
});
async function refreshLaunched() {
  launched = await api.launched();
  renderAccounts();
}
api.onAccountsChanged((list) => { accounts = list; renderAll(); });

// ---------- Init ----------
(async () => {
  const v = await api.version();
  $('versionBadge').textContent = 'version-' + v;
  $('creditsVersion').textContent = 'Nekojom v' + v;
  accounts = await api.listAccounts();
  groups = await api.listGroups();
  await loadSettings();
  const logs = await api.getLogs();
  logs.forEach(addLogLine);
  renderAll();
  refreshLaunched();
  setInterval(refreshLaunched, 5000);
})();
