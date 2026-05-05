// ── Utilidades ────────────────────────────────────────────────────────────────
const pad      = n => String(n).padStart(2, '0');
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`; };
const api      = async (url, opts = {}) => { const r = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...opts }); return r.json(); };
const apiForm  = async (url, form)      => { const r = await fetch(url, { method: 'POST', body: form }); return r.json(); };

let STATE = { sanctions: [], tickets: [], goals: {}, user: null };

// ── Auth ──────────────────────────────────────────────────────────────────────
async function checkAuth() {
  const me = await api('/api/me');
  if (me.logged) { STATE.user = me; showApp(); }
  else showLogin();
}

function showLogin() {
  document.getElementById('login-screen').classList.remove('hidden');
  document.getElementById('app-screen').classList.add('hidden');
}
function showApp() {
  document.getElementById('login-screen').classList.add('hidden');
  document.getElementById('app-screen').classList.remove('hidden');
  document.documentElement.style.setProperty('--accent', STATE.user.color);
  const b = document.getElementById('user-badge');
  b.innerHTML = STATE.user.avatar
    ? `<img class="user-avatar" src="/avatars/${STATE.user.avatar}" />${STATE.user.username}`
    : `<div class="user-dot" style="background:${STATE.user.color}"></div>${STATE.user.username}`;
  loadAll();
}

function initAuth() {
  // Login tabs
  document.querySelectorAll('.login-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.login-tab').forEach(t => t.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById('form-login').classList.toggle('hidden',    btn.dataset.form !== 'login');
      document.getElementById('form-register').classList.toggle('hidden', btn.dataset.form !== 'register');
    });
  });

  document.getElementById('form-login').addEventListener('submit', async e => {
    e.preventDefault();
    const res = await api('/api/login', { method: 'POST', body: JSON.stringify({ username: document.getElementById('l-user').value, password: document.getElementById('l-pass').value }) });
    if (res.ok) { STATE.user = res; showApp(); }
    else showErr('l-error', res.error);
  });

  document.getElementById('form-register').addEventListener('submit', async e => {
    e.preventDefault();
    const form = new FormData();
    form.append('username', document.getElementById('r-user').value);
    form.append('password', document.getElementById('r-pass').value);
    form.append('color',    document.getElementById('r-color').value);
    form.append('security_question', document.getElementById('r-sec-question').value);
    form.append('security_answer',   document.getElementById('r-sec-answer').value);
    const avatarFile = document.getElementById('r-avatar').files[0];
    if (avatarFile) form.append('avatar', avatarFile);
    const res = await fetch('/api/register', { method: 'POST', body: form }).then(r => r.json());
    if (res.ok) { STATE.user = res; showApp(); }
    else showErr('r-error', res.error);
  });

  // Preview avatar
  document.getElementById('r-avatar').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = ev => {
      const p = document.getElementById('r-avatar-preview');
      p.innerHTML = `<img src="${ev.target.result}" />`;
    };
    reader.readAsDataURL(file);
  });

  // Actualizar --accent al cambiar color en registro
  document.getElementById('r-color').addEventListener('input', e => {
    document.documentElement.style.setProperty('--accent', e.target.value);
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST' });
    STATE = { sanctions: [], tickets: [], goals: {}, user: null };
    showLogin();
  });

  document.getElementById('btn-delete-account').addEventListener('click', async () => {
    if (!confirm('¿Borrar tu cuenta y todos tus datos? Esta acción no se puede deshacer.')) return;
    await api('/api/users/me', { method: 'DELETE' });
    STATE = { sanctions: [], tickets: [], goals: {}, user: null };
    showLogin();
  });
}

function initForgot() {
  const overlay = document.getElementById('forgot-overlay');
  document.getElementById('btn-forgot').addEventListener('click', () => {
    document.getElementById('forgot-step1').classList.remove('hidden');
    document.getElementById('forgot-step2').classList.add('hidden');
    document.getElementById('forgot-step3').classList.add('hidden');
    document.getElementById('forgot-user').value = '';
    overlay.classList.remove('hidden');
  });
  document.getElementById('forgot-close').addEventListener('click', () => overlay.classList.add('hidden'));
  overlay.addEventListener('click', e => { if (e.target === overlay) overlay.classList.add('hidden'); });

  document.getElementById('forgot-btn-step1').addEventListener('click', async () => {
    const username = document.getElementById('forgot-user').value.trim();
    if (!username) return;
    const res = await api('/api/get-security-question', { method: 'POST', body: JSON.stringify({ username }) });
    if (res.error) return showErr('forgot-error1', res.error);
    document.getElementById('forgot-question-text').textContent = res.question;
    document.getElementById('forgot-answer').value = '';
    document.getElementById('forgot-newpass').value = '';
    document.getElementById('forgot-step1').classList.add('hidden');
    document.getElementById('forgot-step2').classList.remove('hidden');
  });

  document.getElementById('forgot-btn-step2').addEventListener('click', async () => {
    const username   = document.getElementById('forgot-user').value.trim();
    const answer     = document.getElementById('forgot-answer').value.trim();
    const new_password = document.getElementById('forgot-newpass').value;
    if (!answer || !new_password) return;
    const res = await api('/api/reset-password', { method: 'POST', body: JSON.stringify({ username, security_answer: answer, new_password }) });
    if (res.error) return showErr('forgot-error2', res.error);
    document.getElementById('forgot-step2').classList.add('hidden');
    document.getElementById('forgot-step3').classList.remove('hidden');
    setTimeout(() => overlay.classList.add('hidden'), 2000);
  });
}

function showErr(id, msg) {
  const el = document.getElementById(id);
  el.textContent = msg; el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3000);
}

// ── Cargar datos ──────────────────────────────────────────────────────────────
async function loadAll() {
  const [sanctions, tickets, goals] = await Promise.all([
    api('/api/sanctions'), api('/api/tickets'), api('/api/goals')
  ]);
  STATE.sanctions = sanctions;
  STATE.tickets   = tickets;
  STATE.goals     = goals;
  refreshAll();
}

function refreshAll() {
  updateSummary('sanctions');
  updateSummary('tickets');
  updateCounter('sanctions');
  updateCounter('tickets');
  renderCalendar('sanctions');
  renderCalendar('tickets');
  requestAnimationFrame(() => { drawChart('sanctions'); drawChart('tickets'); });
}

// ── Totales ───────────────────────────────────────────────────────────────────
function countByDay(ns) {
  const arr = ns === 'sanctions' ? STATE.sanctions : STATE.tickets;
  const map = {};
  arr.forEach(r => { map[r.date] = (map[r.date] || 0) + 1; });
  return map;
}
function totalAll(ns)          { return (ns === 'sanctions' ? STATE.sanctions : STATE.tickets).length; }
function totalMonth(ns, y, m)  { const p = `${y}-${pad(m+1)}`; return (ns === 'sanctions' ? STATE.sanctions : STATE.tickets).filter(r => r.date.startsWith(p)).length; }

// ── Summary ───────────────────────────────────────────────────────────────────
function updateSummary(ns) {
  const p   = ns === 'sanctions' ? 's' : 't';
  const now = new Date();
  const tm  = totalMonth(ns, now.getFullYear(), now.getMonth());
  const goal = STATE.goals[ns] || null;
  const color = ns === 'sanctions' ? '#6366f1' : '#f59e0b';

  document.getElementById(`${p}-total-all`).textContent   = totalAll(ns);
  document.getElementById(`${p}-total-month`).textContent = tm;
  document.getElementById(`${p}-goal-value`).textContent  = goal || '—';

  const fill = document.getElementById(`${p}-progress-fill`);
  const rem  = document.getElementById(`${p}-goal-remaining`);
  if (goal) {
    const pct = Math.min((tm / goal) * 100, 100);
    fill.style.width = pct + '%';
    fill.style.background = pct >= 100 ? '#22c55e' : color;
    const diff = goal - tm;
    rem.textContent = diff > 0 ? `Faltan ${diff} para el objetivo` : `✅ Objetivo superado (+${Math.abs(diff)})`;
  } else {
    fill.style.width = '0%';
    rem.textContent  = 'Sin objetivo configurado';
  }
}

function updateCounter(ns) {
  const p   = ns === 'sanctions' ? 's' : 't';
  const map = countByDay(ns);
  const val = map[todayKey()] || 0;
  document.getElementById(`${p}-today-count`).textContent = val;
  document.getElementById(`${p}-btn-remove`).disabled     = val === 0;
}

// ── Objetivo ──────────────────────────────────────────────────────────────────
function initGoals() {
  ['sanctions','tickets'].forEach(ns => {
    const p       = ns === 'sanctions' ? 's' : 't';
    const btnEdit = document.getElementById(`${p}-btn-edit-goal`);
    const editDiv = document.getElementById(`${p}-goal-edit`);
    const btnSave = document.getElementById(`${p}-btn-save-goal`);
    const input   = document.getElementById(`${p}-goal-input`);

    btnEdit.addEventListener('click', () => {
      editDiv.classList.toggle('hidden');
      if (!editDiv.classList.contains('hidden')) input.focus();
    });
    btnSave.addEventListener('click', async () => {
      const val = parseInt(input.value, 10);
      if (!val || val < 1) return;
      await api('/api/goals', { method: 'POST', body: JSON.stringify({ type: ns, goal: val }) });
      STATE.goals[ns] = val;
      input.value = ''; editDiv.classList.add('hidden');
      updateSummary(ns);
    });
    input.addEventListener('keydown', e => { if (e.key === 'Enter') btnSave.click(); });
  });
}

// ── Contadores ────────────────────────────────────────────────────────────────
function initCounters() {
  document.getElementById('s-btn-add').addEventListener('click', () => openAddModal());
  document.getElementById('t-btn-add').addEventListener('click', async () => {
    await api('/api/tickets', { method: 'POST', body: JSON.stringify({ date: todayKey() }) });
    await loadAll();
  });

  document.getElementById('s-btn-remove').addEventListener('click', async () => {
    const today = STATE.sanctions.filter(r => r.date === todayKey());
    if (!today.length) return;
    await api(`/api/sanctions/${today[today.length-1].id}`, { method: 'DELETE' });
    await loadAll();
  });
  document.getElementById('t-btn-remove').addEventListener('click', async () => {
    const today = STATE.tickets.filter(r => r.date === todayKey());
    if (!today.length) return;
    await api(`/api/tickets/${today[today.length-1].id}`, { method: 'DELETE' });
    await loadAll();
  });
}

// ── Calendario ────────────────────────────────────────────────────────────────
const calState = { sanctions: {}, tickets: {} };

function renderCalendar(ns) {
  const p     = ns === 'sanctions' ? 's' : 't';
  const color = ns === 'sanctions' ? '#6366f1' : '#f59e0b';
  if (!calState[ns].year) { const n = new Date(); calState[ns] = { year: n.getFullYear(), month: n.getMonth() }; }
  const { year, month } = calState[ns];
  const map   = countByDay(ns);
  const tk    = todayKey();
  const title = new Date(year, month).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });

  document.getElementById(`${p}-cal-title`).textContent   = title;
  document.getElementById(`${p}-chart-title`).textContent = `${ns === 'tickets' ? 'Tickets' : 'Sanciones'} — ${title}`;

  const grid = document.getElementById(`${p}-cal-grid`);
  grid.innerHTML = '';
  const offset = (new Date(year, month, 1).getDay() + 6) % 7;
  const days   = new Date(year, month + 1, 0).getDate();

  for (let i = 0; i < offset; i++) { const e = document.createElement('div'); e.className = 'cal-day empty'; grid.appendChild(e); }
  for (let d = 1; d <= days; d++) {
    const key   = `${year}-${pad(month+1)}-${pad(d)}`;
    const total = map[key] || 0;
    const cell  = document.createElement('div');
    cell.className = 'cal-day' + (key === tk ? ' today' : '');
    cell.innerHTML = `<span class="day-num">${d}</span>${total > 0 ? `<span class="day-count" style="color:${color}">${total}</span>` : ''}`;
    cell.addEventListener('click', () => openDayModal(key, ns));
    grid.appendChild(cell);
  }
}

function initCalendars() {
  ['sanctions','tickets'].forEach(ns => {
    const p = ns === 'sanctions' ? 's' : 't';
    document.getElementById(`${p}-cal-prev`).addEventListener('click', () => {
      calState[ns].month--;
      if (calState[ns].month < 0) { calState[ns].month = 11; calState[ns].year--; }
      renderCalendar(ns); drawChart(ns);
    });
    document.getElementById(`${p}-cal-next`).addEventListener('click', () => {
      calState[ns].month++;
      if (calState[ns].month > 11) { calState[ns].month = 0; calState[ns].year++; }
      renderCalendar(ns); drawChart(ns);
    });
  });
}

// ── Gráfica ───────────────────────────────────────────────────────────────────
function drawChart(ns, canvasId, year, month, data, color) {
  const p   = ns === 'sanctions' ? 's' : 't';
  const cvs = document.getElementById(canvasId || `${p}-chart-canvas`);
  if (!cvs) return;
  const ctx = cvs.getContext('2d');
  const cy  = year  || calState[ns]?.year  || new Date().getFullYear();
  const cm  = month !== undefined ? month : (calState[ns]?.month ?? new Date().getMonth());
  const clr = color || (ns === 'sanctions' ? '#6366f1' : '#f59e0b');
  const map = data || countByDay(ns);

  const daysInMonth = new Date(cy, cm + 1, 0).getDate();
  const prefix      = `${cy}-${pad(cm+1)}`;
  const vals = [];
  for (let d = 1; d <= daysInMonth; d++) vals.push(map[`${prefix}-${pad(d)}`] || 0);

  const maxVal = Math.max(...vals, 1);
  const W = cvs.offsetWidth || 400, H = cvs.offsetHeight || 200;
  cvs.width = W; cvs.height = H;
  ctx.clearRect(0, 0, W, H);

  const pL=28,pR=8,pT=10,pB=24, cW=W-pL-pR, cH=H-pT-pB;
  const bW = Math.max(2, (cW/daysInMonth)-2);
  const gap = (cW - bW*daysInMonth) / (daysInMonth+1);

  ctx.strokeStyle='#2d3148'; ctx.lineWidth=1;
  for (let i=0;i<=4;i++) {
    const y=pT+(cH/4)*i;
    ctx.beginPath(); ctx.moveTo(pL,y); ctx.lineTo(W-pR,y); ctx.stroke();
    ctx.fillStyle='#475569'; ctx.font='9px Segoe UI'; ctx.textAlign='right';
    ctx.fillText(Math.round(maxVal-(maxVal/4)*i), pL-3, y+3);
  }
  vals.forEach((v,i) => {
    if (!v) return;
    const x=pL+gap+i*(bW+gap), bH=(v/maxVal)*cH;
    ctx.fillStyle=clr;
    ctx.beginPath(); ctx.roundRect(x,pT+cH-bH,bW,bH,[3,3,0,0]); ctx.fill();
  });
  ctx.fillStyle='#475569'; ctx.font='8px Segoe UI'; ctx.textAlign='center';
  vals.forEach((_,i) => {
    if ((i+1)%5===0||i===0||i===daysInMonth-1) {
      const x=pL+gap+i*(bW+gap);
      ctx.fillText(i+1, x+bW/2, H-pB+12);
    }
  });
}

// ── Modal: ver día ────────────────────────────────────────────────────────────
function openDayModal(dateKey, ns) {
  const [y,m,d] = dateKey.split('-');
  const label   = new Date(+y,+m-1,+d).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  document.getElementById('modal-date-title').textContent = label;

  const body = document.getElementById('modal-body');
  body.innerHTML = '';

  if (ns === 'sanctions') {
    const items = STATE.sanctions.filter(r => r.date === dateKey);
    if (!items.length) { body.innerHTML = '<div class="day-empty">Sin sanciones este día</div>'; }
    else items.forEach(s => {
      const div = document.createElement('div');
      div.className = 'sanction-item';
      const time = new Date(s.created).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit'});
      div.innerHTML = `
        <div class="sanction-item-header">
          <span class="sanction-item-time">${time}</span>
          <button class="btn-delete-sanction" data-id="${s.id}">🗑 Eliminar</button>
        </div>
        ${s.note ? `<div class="sanction-item-note">${s.note}</div>` : ''}
        <div class="sanction-item-evidence">
          ${(s.evidence||[]).map(f=>`<img src="/evidence/${f}" data-src="/evidence/${f}" />`).join('')}
        </div>`;
      div.querySelectorAll('.sanction-item-evidence img').forEach(img =>
        img.addEventListener('click', () => openLightbox(img.dataset.src)));
      div.querySelector('.btn-delete-sanction').addEventListener('click', async () => {
        await api(`/api/sanctions/${s.id}`, { method: 'DELETE' });
        await loadAll();
        openDayModal(dateKey, ns);
      });
      body.appendChild(div);
    });

    const addBtn = document.createElement('button');
    addBtn.className = 'day-modal-add';
    addBtn.textContent = '➕ Añadir sanción en este día';
    addBtn.addEventListener('click', () => {
      document.getElementById('modal-overlay').classList.add('hidden');
      openAddModal(dateKey);
    });
    body.appendChild(addBtn);
  } else {
    const count = STATE.tickets.filter(r => r.date === dateKey).length;
    body.innerHTML = `<div style="text-align:center;padding:10px 0"><span style="font-size:2.5rem;font-weight:800;color:#f8fafc">${count}</span><div style="font-size:0.8rem;color:#64748b;margin-top:4px;text-transform:uppercase">tickets</div></div>`;
  }

  document.getElementById('modal-overlay').classList.remove('hidden');
}

function initDayModal() {
  document.getElementById('modal-close').addEventListener('click', () =>
    document.getElementById('modal-overlay').classList.add('hidden'));
  document.getElementById('modal-overlay').addEventListener('click', e => {
    if (e.target === document.getElementById('modal-overlay'))
      document.getElementById('modal-overlay').classList.add('hidden');
  });
}

// ── Modal: añadir sanción ─────────────────────────────────────────────────────
let _pendingFiles = [];

function openAddModal(dateKey) {
  const dk = dateKey || todayKey();
  const [y,m,d] = dk.split('-');
  const label = new Date(+y,+m-1,+d).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  document.getElementById('add-modal-date').textContent = label;
  document.getElementById('add-note').value = '';
  _pendingFiles = [];
  document.getElementById('add-evidence-gallery').innerHTML = '';
  document.getElementById('add-modal-overlay').classList.remove('hidden');

  window._addPaste && window.removeEventListener('paste', window._addPaste);
  window._addPaste = e => {
    if (document.getElementById('add-modal-overlay').classList.contains('hidden')) return;
    [...e.clipboardData.items].filter(i=>i.type.startsWith('image/')).forEach(i=>addPending(i.getAsFile()));
  };
  window.addEventListener('paste', window._addPaste);

  document.getElementById('add-modal-confirm').onclick = async () => {
    const form = new FormData();
    form.append('date', dk);
    const note = document.getElementById('add-note').value.trim();
    if (note) form.append('note', note);
    _pendingFiles.forEach(f => form.append('evidence', f));
    await apiForm('/api/sanctions', form);
    _pendingFiles = [];
    document.getElementById('add-modal-overlay').classList.add('hidden');
    await loadAll();
  };
}

function addPending(file) {
  if (!file?.type.startsWith('image/')) return;
  _pendingFiles.push(file);
  const reader = new FileReader();
  reader.onload = e => {
    const gallery = document.getElementById('add-evidence-gallery');
    const thumb = document.createElement('div');
    thumb.className = 'evidence-thumb';
    const idx = _pendingFiles.length - 1;
    thumb.innerHTML = `<img src="${e.target.result}" /><button class="thumb-del">✕</button>`;
    thumb.querySelector('.thumb-del').addEventListener('click', ev => { ev.stopPropagation(); _pendingFiles.splice(idx,1); thumb.remove(); });
    thumb.querySelector('img').addEventListener('click', () => openLightbox(e.target.result));
    gallery.appendChild(thumb);
  };
  reader.readAsDataURL(file);
}

function initAddModal() {
  const overlay = document.getElementById('add-modal-overlay');
  const drop    = document.getElementById('add-evidence-drop');
  document.getElementById('add-modal-cancel').addEventListener('click',  () => overlay.classList.add('hidden'));
  document.getElementById('add-modal-discard').addEventListener('click', () => overlay.classList.add('hidden'));
  overlay.addEventListener('click', e => { if (e.target===overlay) overlay.classList.add('hidden'); });
  drop.addEventListener('dragover',  e => { e.preventDefault(); drop.classList.add('drag-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('drag-over'));
  drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('drag-over'); [...e.dataTransfer.files].forEach(addPending); });
}

// ── Lightbox ──────────────────────────────────────────────────────────────────
function openLightbox(src) {
  document.getElementById('lightbox-img').src = src;
  document.getElementById('lightbox').classList.remove('hidden');
}
function initLightbox() {
  document.getElementById('lightbox-close').addEventListener('click', () => document.getElementById('lightbox').classList.add('hidden'));
  document.getElementById('lightbox').addEventListener('click', e => { if (e.target===document.getElementById('lightbox')) document.getElementById('lightbox').classList.add('hidden'); });
}

// ── Tabs ──────────────────────────────────────────────────────────────────────
function initTabs() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(t=>t.classList.add('hidden'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.remove('hidden');
      if (btn.dataset.tab === 'overview') loadOverview();
      if (btn.dataset.tab === 'history')  loadHistory();
    });
  });
}

// ── Overview (comparativa) ────────────────────────────────────────────────────
const ovState = { year: new Date().getFullYear(), month: new Date().getMonth() };

async function loadOverview() {
  const stats = await api('/api/stats');
  renderOverview(stats);
}

function renderOverview(stats) {
  const { year, month } = ovState;
  const prefix = `${year}-${pad(month+1)}`;
  const title  = new Date(year, month).toLocaleDateString('es-ES',{month:'long',year:'numeric'});
  document.getElementById('ov-title').textContent       = title;
  document.getElementById('ov-chart-title').textContent = `Sanciones — ${title}`;

  const grid = document.getElementById('overview-grid');
  grid.innerHTML = '';
  stats.forEach(u => {
    const sMonth = u.sanctions.filter(d=>d.startsWith(prefix)).length;
    const tMonth = u.tickets.filter(d=>d.startsWith(prefix)).length;
    const card = document.createElement('div');
    card.className = 'ov-card';
    const avatarHtml = u.avatar
      ? `<img class="user-avatar" src="/avatars/${u.avatar}" style="width:28px;height:28px;border-radius:50%;object-fit:cover;border:2px solid ${u.color}" />`
      : `<div class="ov-dot" style="background:${u.color}"></div>`;
    card.innerHTML = `
      <div class="ov-card-header">
        ${avatarHtml}
        <div class="ov-name">${u.username}</div>
      </div>
      <div class="ov-stats">
        <div class="ov-stat"><span>Sanciones mes</span><span>${sMonth}</span></div>
        <div class="ov-stat"><span>Tickets mes</span><span>${tMonth}</span></div>
        <div class="ov-stat"><span>Total sanciones</span><span>${u.sanctions.length}</span></div>
        <div class="ov-stat"><span>Total tickets</span><span>${u.tickets.length}</span></div>
      </div>`;
    grid.appendChild(card);
  });

  // Gráfica comparativa: barras agrupadas por usuario
  const cvs = document.getElementById('ov-chart-canvas');
  const ctx = cvs.getContext('2d');
  const daysInMonth = new Date(year, month+1, 0).getDate();

  // Mapa día→usuario→count
  const dayMaps = stats.map(u => {
    const m = {};
    u.sanctions.filter(d=>d.startsWith(prefix)).forEach(d => { m[d]=(m[d]||0)+1; });
    return m;
  });

  const W = cvs.offsetWidth||800, H = cvs.offsetHeight||220;
  cvs.width=W; cvs.height=H;
  ctx.clearRect(0,0,W,H);

  const pL=28,pR=8,pT=10,pB=24, cW=W-pL-pR, cH=H-pT-pB;
  const groupW = cW/daysInMonth;
  const bW = Math.max(1, groupW/stats.length - 1);
  const maxVal = Math.max(...Array.from({length:daysInMonth},(_,i)=>{
    const k=`${prefix}-${pad(i+1)}`;
    return stats.reduce((s,_,ui)=>s+(dayMaps[ui][k]||0),0);
  }), 1);

  ctx.strokeStyle='#2d3148'; ctx.lineWidth=1;
  for (let i=0;i<=4;i++) {
    const y=pT+(cH/4)*i;
    ctx.beginPath(); ctx.moveTo(pL,y); ctx.lineTo(W-pR,y); ctx.stroke();
    ctx.fillStyle='#475569'; ctx.font='9px Segoe UI'; ctx.textAlign='right';
    ctx.fillText(Math.round(maxVal-(maxVal/4)*i),pL-3,y+3);
  }

  for (let d=0;d<daysInMonth;d++) {
    const key = `${prefix}-${pad(d+1)}`;
    stats.forEach((u,ui) => {
      const v = dayMaps[ui][key]||0;
      if (!v) return;
      const x = pL + d*groupW + ui*(bW+1);
      const bH = (v/maxVal)*cH;
      ctx.fillStyle = u.color;
      ctx.beginPath(); ctx.roundRect(x,pT+cH-bH,bW,bH,[2,2,0,0]); ctx.fill();
    });
    if ((d+1)%5===0||d===0||d===daysInMonth-1) {
      ctx.fillStyle='#475569'; ctx.font='8px Segoe UI'; ctx.textAlign='center';
      ctx.fillText(d+1, pL+d*groupW+groupW/2, H-pB+12);
    }
  }
}

function initOverview() {
  document.getElementById('ov-prev').addEventListener('click', async () => {
    ovState.month--; if (ovState.month<0){ovState.month=11;ovState.year--;}
    await loadOverview();
  });
  document.getElementById('ov-next').addEventListener('click', async () => {
    ovState.month++; if (ovState.month>11){ovState.month=0;ovState.year++;}
    await loadOverview();
  });
}

// ── Historial ─────────────────────────────────────────────────────────────────
let _historyData = [];

async function loadHistory() {
  _historyData = await api('/api/history');
  renderHistory();
}

function renderHistory() {
  const filter = document.getElementById('hist-filter').value;
  const list   = document.getElementById('history-list');
  const rows   = filter === 'all' ? _historyData : _historyData.filter(r => r.type === filter);

  if (!rows.length) { list.innerHTML = '<div class="day-empty" style="padding:40px 0">Sin registros</div>'; return; }

  // Agrupar por fecha del evento (ts)
  const byDay = {};
  rows.forEach(r => {
    const day = r.ts.slice(0, 10);
    if (!byDay[day]) byDay[day] = [];
    byDay[day].push(r);
  });

  list.innerHTML = '';
  Object.keys(byDay).sort((a,b) => b.localeCompare(a)).forEach(day => {
    const [y,m,d] = day.split('-');
    const label = new Date(+y,+m-1,+d).toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long',year:'numeric'});

    const section = document.createElement('div');
    section.className = 'hist-day';
    section.innerHTML = `<div class="hist-day-label">${label}</div>`;

    byDay[day].forEach(r => {
      const time     = new Date(r.ts).toLocaleTimeString('es-ES',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
      const isAdd    = r.action === 'add';
      const typeIcon = r.type === 'sanction' ? '⚖️' : '🎫';
      const typeName = r.type === 'sanction' ? 'Sanción' : 'Ticket';

      const item = document.createElement('div');
      item.className = 'hist-item';
      item.innerHTML = `
        <div class="hist-item-left">
          <span class="hist-action ${isAdd ? 'hist-add' : 'hist-remove'}">${isAdd ? '➕' : '➖'}</span>
          <span class="hist-type">${typeIcon} ${typeName}</span>
          ${r.note ? `<span class="hist-note">“${r.note}”</span>` : ''}
        </div>
        <div class="hist-item-right">
          <span class="hist-time">${time}</span>
          ${r.date !== r.ts.slice(0,10) ? `<span class="hist-date-badge">${r.date}</span>` : ''}
        </div>`;

      if (isAdd && r.evidence?.length) {
        const evDiv = document.createElement('div');
        evDiv.className = 'hist-evidence';
        r.evidence.forEach(f => {
          const img = document.createElement('img');
          img.src = `/evidence/${f}`;
          img.addEventListener('click', () => openLightbox(`/evidence/${f}`));
          evDiv.appendChild(img);
        });
        item.appendChild(evDiv);
      }

      section.appendChild(item);
    });

    list.appendChild(section);
  });
}

function initHistory() {
  document.getElementById('hist-filter').addEventListener('change', renderHistory);
}

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  initAuth();
  initTabs();
  initGoals();
  initCounters();
  initCalendars();
  initDayModal();
  initAddModal();
  initLightbox();
  initOverview();
  initHistory();
  initForgot();
  await checkAuth();
}

init();
