// Orbita на телефоні. Ті самі дані, що й на комп’ютері:
// чат команди, готові запити й прочитане — у Firebase, команда й тарифи — у Google Таблиці.
// ШІ (Claude, GPT, Gemini) — у вкладці «ШІ» (ai.js), розмови спільні з комп’ютером.
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
const I = {
  chat: svg('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>'),
  book: svg('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5M8 7h7M8 11h5"/>'),
  card: svg('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M3 10h18M7 15h4"/>'),
  help: svg('<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 0 1 4.6 1.3c0 1.7-2.1 2-2.1 3.2M12 17h.01"/>'),
  back: svg('<path d="M15 18l-6-6 6-6"/>'),
  send: svg('<path d="M4 12l16-8-6 16-2.5-6.5z"/>'),
  clip: svg('<path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9"/>'),
  ze: svg('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  spark: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
  plus: '',
};

// ---------- налаштування на цьому телефоні ----------
const STORE = 'orbita-m';
let cfg = {};
try { cfg = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch { cfg = {}; }
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(cfg)); } catch {} };
const me = () => String(cfg.email || '').toLowerCase();

function b64urlDecode(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  return decodeURIComponent(escape(atob(s)));
}
function b64urlEncode(s) { return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function parseInvite(code) {
  const raw = String(code || '').trim().replace(/\s+/g, '').replace(/^AIHUB-/, '');
  const o = JSON.parse(b64urlDecode(raw));
  const out = {};
  if (o.u && o.t) { out.syncUrl = o.u; out.teamToken = o.t; }
  if (o.c && o.c.d && o.c.i) out.chat = { dbUrl: o.c.d, teamId: o.c.i };
  if (!out.syncUrl && !out.chat) throw new Error('bad');
  return out;
}

// особисте посилання для входу: з ним іконка на екрані iPhone підключається сама
const IS_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function myJoinToken() {
  if (!cfg.email) return '';
  const o = { u: cfg.syncUrl || '', t: cfg.teamToken || '' };
  if (cfg.chat) o.c = { d: cfg.chat.dbUrl, i: cfg.chat.teamId };
  return b64urlEncode(JSON.stringify({ e: cfg.email, n: cfg.name || '', i: 'AIHUB-' + b64urlEncode(JSON.stringify(o)), ...(cfg.adminToken ? { a: cfg.adminToken } : {}) }));
}
const myJoinLink = () => location.origin + '/app/?j=' + myJoinToken();
// у Safari на iPhone тримаємо посилання в адресному рядку — «На екран Домівка» збереже саме його
function keepJoinInUrl() { if (IS_IOS && !isStandalone() && cfg.email) history.replaceState(null, '', location.pathname + '?j=' + myJoinToken()); }

// ---------- Google Таблиця ----------
async function sheet(action, body = {}) {
  if (!cfg.syncUrl) throw new Error('Таблицю команди не підключено');
  const res = await fetch(cfg.syncUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, teamToken: cfg.teamToken, ...(cfg.adminToken ? { adminToken: cfg.adminToken } : {}), ...body }), redirect: 'follow' });
  const data = JSON.parse(await res.text());
  if (!data.ok) throw new Error({ unauthorized: 'Код запрошення застарів. Попросіть в адміністратора новий', not_in_team: 'Цієї пошти немає в команді. Попросіть адміністратора додати вас', too_large: 'Файл завеликий: максимум 15 МБ' }[data.error] || data.error || 'Помилка');
  return data;
}

// ---------- чат (Firebase, як на комп’ютері) ----------
const keyOf = (email) => String(email || '').trim().toLowerCase().replace(/\./g, ',').replace(/@/g, '_at_').replace(/[#$\[\]\/]/g, '_');
const emailOf = (key) => String(key).replace(/_at_/g, '@').replace(/,/g, '.');
const pairKey = (a, b) => [keyOf(a), keyOf(b)].sort().join('__');
const readKey = (ch) => ch === 'general' ? 'general' : 'dm_' + keyOf(ch.slice(3));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const D = { general: {}, dms: {}, inbox: {}, presence: {}, prompts: {}, pins: {}, reads: {}, team: [], statuses: [], status: 'off' };
const streams = new Map();
const base = () => `${cfg.chat.dbUrl.replace(/\/+$/, '')}/teams/${cfg.chat.teamId}`;
async function fb(path, method = 'GET', body) {
  const r = await fetch(`${base()}/${path}.json`, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!r.ok) throw new Error(`Чат: HTTP ${r.status}`);
  return r.json();
}
function applyEv(coll, ev, { path, data }) {
  if (path === '/') { if (ev === 'put') { for (const k of Object.keys(coll)) delete coll[k]; if (data) Object.assign(coll, data); } else if (data) Object.assign(coll, data); return; }
  const [k, ...rest] = path.replace(/^\//, '').split('/');
  if (!rest.length) { if (data === null) delete coll[k]; else if (ev === 'patch') coll[k] = { ...(coll[k] || {}), ...data }; else coll[k] = data; }
  else { coll[k] = coll[k] || {}; let o = coll[k]; for (let j = 0; j < rest.length - 1; j++) o = o[rest[j]] = o[rest[j]] || {}; if (data === null) delete o[rest[rest.length - 1]]; else o[rest[rest.length - 1]] = data; }
}
function listen(path, query, onEvent) {
  unlisten(path);
  const ctl = { stopped: false, abort: null };
  streams.set(path, ctl);
  (async () => {
    let delay = 1000;
    while (!ctl.stopped) {
      const ac = new AbortController(); ctl.abort = () => ac.abort();
      try {
        const res = await fetch(`${base()}/${path}.json${query ? '?' + query : ''}`, { headers: { Accept: 'text/event-stream' }, signal: ac.signal });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        setStatus('online'); delay = 1000;
        const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
        while (!ctl.stopped) {
          const { value, done } = await reader.read(); if (done) break;
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i); buf = buf.slice(i + 2);
            const ev = (chunk.match(/^event: (.*)$/m) || [])[1];
            const data = (chunk.match(/^data: (.*)$/m) || [])[1];
            if (ev === 'put' || ev === 'patch') { try { onEvent(ev, JSON.parse(data)); } catch {} }
          }
        }
      } catch (e) { if (ctl.stopped) break; setStatus('reconnecting'); }
      if (ctl.stopped) break;
      await sleep(delay); delay = Math.min(delay * 2, 30000);
    }
  })();
}
function unlisten(path) { const s = streams.get(path); if (s) { s.stopped = true; s.abort && s.abort(); streams.delete(path); } }
function setStatus(st) { if (D.status !== st) { D.status = st; if (V.tab === 'chat' && !V.thread) render(); } }
let beatTimer = null, pollTimer = null, firstLoad = true;
async function pollSlow() {
  if (!cfg.chat || !me()) return;
  const myKey = keyOf(me());
  const [pr, pm, pins, rd] = await Promise.all(['presence', 'prompts', 'channels/general/pins', `reads/${myKey}`].map(p => fb(p).catch(() => undefined)));
  if (pr !== undefined) { D.presence = Object.fromEntries(Object.entries(pr || {}).map(([k, v]) => [emailOf(k), v])); refresh('presence'); }
  if (pm !== undefined && JSON.stringify(pm || {}) !== JSON.stringify(D.prompts)) { D.prompts = pm || {}; refresh('prompts'); }
  if (pins !== undefined) { D.pins = pins || {}; refresh('pins'); }
  if (rd !== undefined) { for (const [k, v] of Object.entries(rd || {})) if (typeof v === 'number' && (D.reads[k] || 0) < v) D.reads[k] = v; refresh('reads'); }
}
function startChat() {
  if (!cfg.chat || !me()) return;
  const myKey = keyOf(me());
  listen('channels/general/messages', 'orderBy="$key"&limitToLast=300', (ev, d) => {
    const before = new Set(Object.keys(D.general));
    applyEv(D.general, ev, d);
    if (d.path !== '/') Object.entries(D.general).filter(([k, m]) => !before.has(k) && m && m.from !== me()).forEach(([, m]) => notify(m.name || nameOf(m.from), m.text || 'Нове повідомлення', 'general'));
    refresh('general');
  });
  listen(`inbox/${myKey}`, '', (ev, d) => {
    const raw = {}; for (const [k, v] of Object.entries(D.inbox)) raw[keyOf(k)] = v;
    const prev = { ...D.inbox };
    applyEv(raw, ev, d);
    D.inbox = Object.fromEntries(Object.entries(raw).map(([k, v]) => [emailOf(k), v]));
    if (d.path !== '/') Object.entries(D.inbox).filter(([e, v]) => v && v.from !== me() && (!prev[e] || prev[e].last !== v.last)).forEach(([e, v]) => notify(nameOf(e), v.preview || 'Нове повідомлення', 'dm:' + e));
    refresh('inbox');
  });
  // Браузер тримає не більше 6 з’єднань з одним сервером, тож наживо — лише повідомлення,
  // а присутність, запити, закріплення й прочитане оновлюємо кожні 20 секунд.
  pollSlow(); clearInterval(pollTimer); pollTimer = setInterval(() => document.visibilityState === 'visible' && pollSlow(), 20000);
  const beat = () => document.visibilityState === 'visible' && fb(`presence/${myKey}`, 'PATCH', { name: cfg.name || '', email: me(), online: true, at: { '.sv': 'timestamp' } }).catch(() => {});
  beat(); clearInterval(beatTimer); beatTimer = setInterval(beat, 45000);
  setTimeout(() => { firstLoad = false; }, 4000);
}
function openDm(other) {
  const path = `dm/${pairKey(me(), other)}/messages`;
  for (const p of [...streams.keys()]) if (p.startsWith('dm/') && p !== path) unlisten(p);
  if (streams.has(path)) return;
  D.dms[other] = D.dms[other] || {};
  listen(path, 'orderBy="$key"&limitToLast=300', (ev, d) => { applyEv(D.dms[other], ev, d); refresh('dm:' + other); });
}
async function send(ch, { text = '', file = null }) {
  text = String(text).trim().slice(0, 4000);
  if (!text && !file) return;
  const msg = { from: me(), name: cfg.name || me(), text, ts: { '.sv': 'timestamp' }, ...(file ? { file } : {}) };
  const ment = mentionsIn(text); if (ment.length) msg.mentions = ment;
  if (ch === 'general') return fb('channels/general/messages', 'POST', msg);
  const to = ch.slice(3);
  await fb(`dm/${pairKey(me(), to)}/messages`, 'POST', msg);
  const entry = { last: { '.sv': 'timestamp' }, preview: (text || (file && 'Файл: ' + file.name) || '').slice(0, 140), from: me() };
  await Promise.all([fb(`inbox/${keyOf(to)}/${keyOf(me())}`, 'PUT', { ...entry, name: cfg.name || '' }), fb(`inbox/${keyOf(me())}/${keyOf(to)}`, 'PUT', entry)]);
}
function markRead(ch, ts) {
  if (!ts || (D.reads[readKey(ch)] || 0) >= ts) return;
  D.reads[readKey(ch)] = ts;
  renderTabs(); document.title = unreadTotal() ? `(${unreadTotal()}) Orbita` : 'Orbita';
  fb(`reads/${keyOf(me())}/${readKey(ch)}`, 'PUT', ts).catch(() => {});
}
document.addEventListener('visibilitychange', () => {
  if (cfg.chat && me() && document.visibilityState === 'hidden') fb(`presence/${keyOf(me())}`, 'PATCH', { online: false, at: { '.sv': 'timestamp' } }).catch(() => {});
  if (document.visibilityState === 'visible') { loadTeam(); pollSlow(); pullConvs(); if (!V.thread && !V.aiInput) render(); }
});

// ---------- команда й тариф із таблиці ----------
async function loadTeam() {
  if (!cfg.syncUrl) return;
  try { const t = await sheet('team'); D.team = t.team || []; } catch {}
  try { const s = await sheet('statuses'); D.statuses = s.statuses || []; } catch {}
  try { const u = await sheet('usageReport', { email: cfg.email }); D.usage = u.rows || []; } catch {}
  if (!V.thread && !V.aiInput) render();
}
function nameOf(email) {
  email = String(email || '').toLowerCase();
  if (email === me()) return cfg.name || 'Ви';
  const m = D.team.find(x => x.email === email); if (m && m.name) return m.name;
  const p = D.presence[email]; if (p && p.name) return p.name;
  return email.split('@')[0];
}
const people = () => {
  const set = new Set([...D.team.map(m => m.email), ...Object.keys(D.presence), ...Object.keys(D.inbox)].map(e => String(e).toLowerCase()));
  set.delete(me()); return [...set].filter(e => e.includes('@')).sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'uk'));
};
const online = (e) => { const p = D.presence[e]; return !!(p && p.online && Date.now() - (p.at || 0) < 150000); };
function mentionsIn(text) {
  const out = new Set();
  if (/@(всі|все|all|усі)\b/i.test(text)) out.add('all');
  for (const e of people()) { const n = nameOf(e); if (text.includes('@' + n)) out.add(e); }
  return [...out];
}

// ---------- стан екрана ----------
const V = { tab: 'chat', thread: null, q: '', sending: false };
const msgsOf = (coll) => Object.entries(coll || {}).map(([id, m]) => ({ id, ...m })).filter(m => m && m.ts).sort((a, b) => a.ts - b.ts);
const unreadGeneral = () => msgsOf(D.general).filter(m => m.from !== me() && m.ts > (D.reads.general || 0)).length;
const unreadDm = (e) => { const v = D.inbox[e]; return v && v.from !== me() && (v.last || 0) > (D.reads[readKey('dm:' + e)] || 0) ? 1 : 0; };
const unreadTotal = () => unreadGeneral() + Object.keys(D.inbox).reduce((n, e) => n + unreadDm(e), 0);
let refreshT = null;
function refresh(what) {
  clearTimeout(refreshT);
  refreshT = setTimeout(() => {
    if (V.thread && (what === V.thread || (what === 'general' && V.thread === 'general') || what === 'pins' || what === 'presence')) renderThreadMsgs();
    else if (!V.thread && (V.tab === 'chat' || (V.tab === 'prompts' && what === 'prompts'))) render();
    renderTabs();
    document.title = unreadTotal() ? `(${unreadTotal()}) Orbita` : 'Orbita';
  }, 60);
}
function toast(t, err) { const el = $('#toast'); el.textContent = t; el.className = 'toast on' + (err ? ' err' : ''); clearTimeout(el._t); el._t = setTimeout(() => el.className = 'toast', err ? 4000 : 2200); }
function notify(title, body, ch) {
  if (firstLoad) return;
  if (document.visibilityState === 'visible' && V.thread === ch) return;
  if (document.visibilityState === 'visible') return toast(`${title}: ${body}`.slice(0, 120));
  try { if ('Notification' in window && Notification.permission === 'granted') navigator.serviceWorker && navigator.serviceWorker.ready.then(r => r.showNotification(title, { body: body.slice(0, 160), icon: 'icons/icon-192.png', tag: ch })); } catch {}
}
const hm = (ts) => new Date(ts).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' });
function dayLabel(ts) {
  const d = new Date(ts), t = new Date(); const y = new Date(); y.setDate(t.getDate() - 1);
  if (d.toDateString() === t.toDateString()) return 'Сьогодні';
  if (d.toDateString() === y.toDateString()) return 'Вчора';
  return d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' });
}
const HUES = ['#8b6cff', '#3ddc97', '#ffb547', '#ff6b7a', '#4fb3ff', '#f78fd0'];
const color = (e) => { let h = 0; for (const c of String(e)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
const initials = (n) => String(n).trim().split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase() || '?';
const avatar = (e, cls = '') => `<span class="av ${cls}" style="background:${color(e)}">${esc(initials(nameOf(e)))}${online(e) ? '<i class="on"></i>' : ''}</span>`;
const fmtCredits = (n) => { if (n == null || n === '') return ''; n = Number(n); return n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.0', '').replace('.', ',') + ' млн' : n >= 1e3 ? Math.round(n / 1e3) + ' тис.' : String(n); };
const fmtDate = (d) => { try { return new Date(d + 'T12:00:00').toLocaleDateString('uk-UA', { day: 'numeric', month: 'long' }); } catch { return d; } };
function richText(t) {
  let h = esc(t).replace(/https:\/\/[^\s<]+/g, u => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`);
  return h.replace(/(^|\s)@([^\s@<,.!?;:]+(?: [А-ЯІЇЄҐA-Z][^\s@<,.!?;:]*)?)/g, (m0, sp, n) => `${sp}<span class="mention">@${n}</span>`);
}

// ---------- екрани ----------
function render() {
  renderHeader(); renderTabs();
  if (!cfg.email) return renderJoin();
  if (V.thread) return renderThread();
  ({ chat: renderChats, ai: renderAiTab, prompts: renderPrompts, plan: renderPlan, help: renderHelp }[V.tab] || renderChats)();
}
const LOGO = '<svg viewBox="0 0 1024 1024" width="28" height="28" aria-hidden="true"><rect width="1024" height="1024" rx="240" fill="#222852"/><g transform="translate(512 512)"><ellipse rx="300" ry="118" fill="none" stroke="#8b6cff" stroke-width="70" transform="rotate(-32)"/><ellipse rx="300" ry="118" fill="none" stroke="#3ddc97" stroke-width="70" transform="rotate(32)"/><circle r="100" fill="#ffb547"/></g></svg>';
function renderHeader() {
  const hd = $('#hd');
  if (V.thread) {
    const isG = V.thread === 'general', other = isG ? null : V.thread.slice(3);
    hd.innerHTML = `<button class="ib" id="back" aria-label="Назад">${I.back}</button>
      ${isG ? '<span class="hash">#</span>' : avatar(other)}<div class="ht"><b>${esc(isG ? 'Загальний' : nameOf(other))}</b><span>${isG ? 'Уся команда' : online(other) ? 'онлайн' : esc(other)}</span></div>`;
    $('#back').onclick = () => { V.thread = null; render(); };
    return;
  }
  const titles = { chat: 'Чат команди', ai: 'Чат із ШІ', prompts: 'Готові запити', plan: 'Витрати', help: 'Довідка' };
  hd.innerHTML = `<span class="logo">${LOGO}</span><div class="ht"><b>${cfg.email ? titles[V.tab] : 'Orbita'}</b>${cfg.email ? `<span>${esc(cfg.name || cfg.email)}</span>` : ''}</div>
`;
}
function renderTabs() {
  const nav = $('#tabs');
  if (!cfg.email || V.thread) { nav.innerHTML = ''; nav.hidden = true; return; }
  nav.hidden = false;
  const un = unreadTotal();
  const t = (id, icon, label, extra = '') => `<button class="${V.tab === id ? 'on' : ''}" data-tab="${id}">${icon}<span>${label}</span>${extra}</button>`;
  nav.innerHTML = t('chat', I.chat, 'Чат', un ? `<i class="pill">${un}</i>` : '') + t('ai', I.spark, 'ШІ') + t('prompts', I.book, 'Запити') + t('plan', I.card, 'Витрати') + t('help', I.help, 'Довідка');
  $$('[data-tab]', nav).forEach(b => b.onclick = () => { V.tab = b.dataset.tab; V.q = ''; AIM.cur = null; V.aiInput = false; if (V.tab === 'ai') pullConvs(); render(); window.scrollTo(0, 0); });
}

function renderJoin(err) {
  const pre = V.join || {};
  $('#view').innerHTML = `<div class="pad">
    <div class="hero"><span class="logo big">${LOGO}</span><h1>Orbita на телефоні</h1><p>Claude, GPT і Gemini з перехресною перевіркою, чат команди й готові запити — ті самі, що на комп’ютері.</p></div>
    ${IS_IOS && isStandalone() ? `<section class="card warn"><b class="ct">Увійшли в Safari, а тут просить знову?</b>
      <p>На iPhone іконка на екрані зберігає дані окремо від Safari. Відкрийте Orbita в Safari → «Довідка» → <b>«Скопіювати посилання для входу»</b>, поверніться сюди й натисніть:</p>
      <button class="btn wide" id="j-paste">Вставити посилання для входу</button></section>` : ''}
    <section class="card"><b class="ct">Найпростіше — QR-код</b>
      <p>На комп’ютері відкрийте Orbita → <b>Налаштування</b> → <b>«Orbita на телефоні»</b> і наведіть камеру телефона на QR-код. Усе підключиться саме.</p></section>
    <section class="card"><b class="ct">Або вручну</b>
      <label>Робоча пошта<input id="j-email" type="email" autocomplete="email" value="${esc(pre.e || '')}" placeholder="you@company.com"></label>
      <label>Код запрошення від адміністратора<textarea id="j-code" rows="3" placeholder="Вставте код повністю">${esc(pre.i || '')}</textarea></label>
      ${err ? `<p class="err">${esc(err)}</p>` : ''}
      <button class="btn wide" id="j-go">Підключити</button></section>
  </div>`;
  $('#j-go').onclick = () => join($('#j-email').value, $('#j-code').value, pre.n, pre.a);
  const ps = $('#j-paste'); if (ps) ps.onclick = async () => {
    let t = ''; try { t = await navigator.clipboard.readText(); } catch {}
    if (!t) { toast('Не вдалося прочитати буфер. Вставте посилання в поле «Код запрошення»', true); $('#j-code').focus(); return; }
    if (!joinFromUrl(t)) { $('#j-code').value = t; join($('#j-email').value, t, pre.n); }
  };
}
async function join(email, code, name, admin) {
  // у поле можна вставити й особисте посилання для входу
  const lm = String(code || '').match(/[#?&]j=([^&#\s]+)/);
  if (lm) { try { const o = JSON.parse(b64urlDecode(lm[1])); code = o.i; email = email || o.e; name = name || o.n; admin = admin || o.a; } catch {} }
  email = String(email || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return renderJoin('Вкажіть робочу пошту');
  let inv; try { inv = parseInvite(code); } catch { return renderJoin('Код не схожий на код запрошення. Скопіюйте його повністю'); }
  const btn = $('#j-go'); if (btn) { btn.disabled = true; btn.textContent = 'Підключаю…'; }
  const next = { ...inv, email, name: name || '', ...(admin ? { adminToken: String(admin) } : {}) };
  const prev = cfg; cfg = next;
  try {
    if (cfg.syncUrl) {
      const w = await sheet('whoami', { email });
      if (!w.member) throw new Error('Цієї пошти немає в команді. Перевірте пошту або попросіть адміністратора додати вас');
      cfg.name = w.member.name || cfg.name;
    }
    if (cfg.chat) await fb('presence/' + keyOf(email), 'PATCH', { email, name: cfg.name || '', online: true, at: { '.sv': 'timestamp' } });
  } catch (e) { cfg = prev; return renderJoin(e.message || 'Не вдалося підключитися'); }
  save(); V.join = null; history.replaceState(null, '', location.pathname); keepJoinInUrl();
  startChat(); loadTeam(); loadAi(); pullConvs();
  toast('Готово! Ви в команді'); render();
}

function renderChats() {
  const ppl = people();
  const last = msgsOf(D.general).slice(-1)[0];
  const ug = unreadGeneral();
  $('#view').innerHTML = `<div class="pad">
    ${!cfg.chat ? `<section class="card"><b class="ct">Чат команди ще не підключено</b><p>Попросіть в адміністратора свіжий код запрошення й підключіть телефон заново в «Довідка» → «Підключити заново».</p></section>` : `
    <div class="list">
      <button class="li" data-t="general"><span class="hash">#</span><div class="lm"><b>Загальний</b><span>${last ? esc(nameOf(last.from) + ': ' + (last.text || (last.file ? 'файл' : 'чат із ШІ'))) : 'Канал усієї команди'}</span></div>${ug ? `<i class="pill">${ug}</i>` : ''}</button>
    </div>
    <div class="grp">Особисті повідомлення</div>
    <div class="list">${ppl.length ? ppl.map(e => { const ib = D.inbox[e]; return `
      <button class="li" data-t="dm:${esc(e)}">${avatar(e)}<div class="lm"><b>${esc(nameOf(e))}</b><span>${ib ? esc((ib.from === me() ? 'Ви: ' : '') + (ib.preview || '')) : online(e) ? 'онлайн' : esc(e)}</span></div>${unreadDm(e) ? '<i class="pill">1</i>' : ''}</button>`; }).join('')
      : '<div class="empty">Колеги з’являться тут, щойно адміністратор додасть їх у команду.</div>'}</div>
    ${D.status === 'reconnecting' ? '<p class="dim center">Немає з’єднання, перепідключаюся…</p>' : ''}`}
  </div>`;
  $$('[data-t]').forEach(b => b.onclick = () => openThread(b.dataset.t));
}
function openThread(ch) {
  V.thread = ch;
  if (ch.startsWith('dm:')) openDm(ch.slice(3));
  render();
}
function renderThread() {
  renderHeader(); renderTabs();
  $('#view').innerHTML = `<div class="thread"><div class="msgs" id="msgs"></div>
    <form class="composer" id="cmp"><input type="file" id="file" hidden>
      <button type="button" class="ib" id="att" aria-label="Надіслати файл або фото">${I.clip}</button>
      <textarea id="txt" rows="1" placeholder="Повідомлення"></textarea>
      <button class="ib send" aria-label="Надіслати">${I.send}</button></form></div>`;
  const ta = $('#txt');
  ta.oninput = () => { ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  $('#cmp').onsubmit = async (e) => {
    e.preventDefault(); const t = ta.value; if (!t.trim()) return;
    ta.value = ''; ta.style.height = 'auto';
    try { await send(V.thread, { text: t }); } catch (err) { ta.value = t; toast(err.message, true); }
  };
  $('#att').onclick = () => $('#file').click();
  $('#file').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    if (f.size > 15 * 1024 * 1024) return toast('Файл завеликий: максимум 15 МБ', true);
    toast('Надсилаю файл…');
    try {
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(f); });
      const up = await sheet('upload', { email: me(), name: f.name || 'Фото.jpg', mime: f.type || 'application/octet-stream', data });
      await send(V.thread, { text: '', file: up.file }); toast('Файл надіслано');
    } catch (err) { toast(err.message, true); }
  };
  renderThreadMsgs(true);
}
function renderThreadMsgs(forceBottom) {
  const box = $('#msgs'); if (!box) return;
  const isG = V.thread === 'general';
  const all = isG ? msgsOf(D.general) : msgsOf(D.dms[V.thread.slice(3)]);
  const atBottom = forceBottom || box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let html = '', lastDay = '', prev = null;
  const pinned = isG ? Object.keys(D.pins || {}).filter(id => D.general[id]).slice(-2) : [];
  if (pinned.length) html += `<div class="pins">${pinned.map(id => `<div>📌 <b>${esc(nameOf(D.general[id].from))}</b> ${esc((D.general[id].text || '').slice(0, 80))}</div>`).join('')}</div>`;
  for (const m of all) {
    const d = dayLabel(m.ts); if (d !== lastDay) { html += `<div class="day">${esc(d)}</div>`; lastDay = d; prev = null; }
    const mine = m.from === me(); const cont = prev && prev.from === m.from && m.ts - prev.ts < 300000 && !m.replyTo;
    const reacts = Object.entries(m.reactions || {}).map(([em, who]) => [decodeURIComponent(em), Object.keys(who || {}).filter(k => who[k]).length]).filter(([, n]) => n);
    html += `<div class="msg ${mine ? 'mine' : ''} ${cont ? 'cont' : ''}">${mine || cont ? '' : avatar(m.from, 's')}<div class="bubble">
      ${!mine && !cont ? `<div class="who">${esc(m.name || nameOf(m.from))}</div>` : ''}
      ${m.replyTo ? `<div class="quote"><b>${esc(m.replyTo.name)}</b>: ${esc(m.replyTo.text)}</div>` : ''}
      ${m.text ? `<div class="tx">${richText(m.text)}</div>` : ''}
      ${m.file ? (/^image\//.test(m.file.mime || '') ? `<a href="${esc(m.file.url)}" target="_blank" rel="noopener"><img class="img" src="https://drive.google.com/thumbnail?id=${encodeURIComponent(m.file.id)}&sz=w800" alt="${esc(m.file.name)}"></a>` : `<a class="file" href="${esc(m.file.url)}" target="_blank" rel="noopener">${I.clip}<span>${esc(m.file.name)}</span></a>`) : ''}
      ${m.link && m.link.url ? `<a class="zlink" href="${esc(m.link.url)}" target="_blank" rel="noopener">${I.ze}<span><b>${esc(m.link.title || 'Посилання')}</b><small>Відкриється в браузері</small></span></a>` : ''}
      ${reacts.length ? `<div class="reacts">${reacts.map(([e, n]) => `<span>${e} ${n}</span>`).join('')}</div>` : ''}
      <div class="tm">${hm(m.ts)}</div></div></div>`;
    prev = m;
  }
  box.innerHTML = html || `<div class="empty">${isG ? 'Тут спілкується вся команда. Напишіть першим.' : 'Напишіть перше повідомлення.'}</div>`;
  if (atBottom) box.scrollTop = box.scrollHeight;
  const lastTs = isG ? (all.slice(-1)[0] || {}).ts : (D.inbox[V.thread.slice(3)] || {}).last;
  if (document.visibilityState === 'visible') markRead(V.thread, lastTs);
}

function renderPrompts() {
  const q = V.q.trim().toLowerCase();
  const list = Object.entries(D.prompts || {}).map(([id, p]) => ({ id, ...p })).filter(p => p && p.title)
    .filter(p => !q || [p.title, p.text, p.tags].join(' ').toLowerCase().includes(q))
    .sort((a, b) => (b.uses || 0) - (a.uses || 0) || (b.ts || 0) - (a.ts || 0));
  $('#view').innerHTML = `<div class="pad">
    <p class="lead">Вдалі запити до ШІ від усієї команди. Торкніться «Використати» — запит з’явиться в чаті з ШІ, залишиться замінити [дужки] своїм.</p>
    <input id="pq" class="search" placeholder="Пошук запитів" value="${esc(V.q)}">
    ${list.length ? list.map(p => `<section class="card prompt"><b class="ct">${esc(p.title)}</b><div class="ptx">${esc(p.text)}</div>
      <div class="row"><button class="btn small" data-use="${esc(p.id)}">Використати</button><button class="btn ghost small" data-copy="${esc(p.id)}">Скопіювати</button></div></section>`).join('')
      : `<div class="empty">${q ? 'Нічого не знайдено' : 'Поки порожньо. Запити додаються з Orbita на комп’ютері.'}</div>`}
  </div>`;
  const qi = $('#pq'); qi.oninput = () => { V.q = qi.value; const pos = qi.selectionStart; renderPrompts(); const n = $('#pq'); n.focus(); n.setSelectionRange(pos, pos); };
  const copy = async (id) => { const p = D.prompts[id]; try { await navigator.clipboard.writeText(p.text); } catch { const ta = document.createElement('textarea'); ta.value = p.text; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); } fb(`prompts/${id}/uses`, 'PUT', (p.uses || 0) + 1).catch(() => {}); };
  $$('[data-copy]').forEach(b => b.onclick = async () => { await copy(b.dataset.copy); toast('Скопійовано'); });
  $$('[data-use]').forEach(b => b.onclick = () => { const p = D.prompts[b.dataset.use]; fb(`prompts/${b.dataset.use}/uses`, 'PUT', (p.uses || 0) + 1).catch(() => {}); V.tab = 'ai'; AIM.cur = null; V.aiDraft = p.text; render(); });
}

function renderPlan() {
  const admin = (D.team.find(m => m.role === 'admin') || {}).email;
  const month = new Date().toISOString().slice(0, 7);
  const rows = (D.usage || []).filter(r => r.email === me() && r.date.slice(0, 7) === month);
  const mon = rows.reduce((a, r) => ({ usd: a.usd + r.usd, n: a.n + r.n }), { usd: 0, n: 0 });
  const s = spentM();
  $('#view').innerHTML = `<div class="pad">
    <section class="card"><b class="ct">Сьогодні</b><div class="big">${moneyM(s)}</div>
      <div class="dim">${AIM.daily ? `з денного ліміту $${AIM.daily}` : 'без денного ліміту'}</div>
      ${AIM.daily ? `<div class="bar"><i style="width:${Math.min(100, s / AIM.daily * 100)}%;background:${s >= AIM.daily ? 'var(--coral)' : 'var(--mint)'}"></i></div>` : ''}
      <p class="dim small">Цього місяця: ${moneyM(mon.usd)}, запитів: ${mon.n}. Коли денний ліміт вичерпано, до кінця дня працює рівень «Економ».</p>
      ${admin && admin !== me() && cfg.chat ? `<button class="btn ghost wide" id="ask-admin">Написати адміністратору</button>` : ''}</section>
    <section class="card"><b class="ct">Скільки коштує</b><p>Платить компанія — вам нічого платити не треба. Відповідь на «Стандарті» коштує близько 2 центів, з перевіркою — близько 11 центів. «Економ» майже безкоштовний, «Максимум» удвічі дорожчий за «Стандарт».</p>
      <p>Дешевше виходить, коли прості питання — на «Економі», а нова тема — нова розмова.</p></section>
  </div>`;
  const b = $('#ask-admin'); if (b) b.onclick = () => { V.tab = 'chat'; openThread('dm:' + admin); };
}

function renderHelp() {
  const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#view').innerHTML = `<div class="pad">
    ${standalone ? '' : `<section class="card warn"><b class="ct">Додайте Orbita на екран телефона</b>
      ${isIOS ? `<p>У Safari натисніть <b>«Поділитися»</b> (квадрат зі стрілкою внизу екрана) → <b>«На екран Домівка»</b> → <b>«Додати»</b>. Іконка підключиться сама, під вашою поштою.</p>
        <p class="dim small">Якщо іконка все одно просить увійти: натисніть кнопку нижче, відкрийте іконку й торкніться «Вставити посилання для входу».</p>
        <button class="btn ghost wide" id="copy-link">Скопіювати посилання для входу</button>`
        : '<p>Натисніть меню браузера <b>⋮</b> → <b>«Додати на головний екран»</b> або <b>«Встановити застосунок»</b>. Або завантажте Android-застосунок на orbita-hub.github.io.</p>'}</section>`}
    ${cfg.adminToken ? teamCard() : ''}
    <section class="card"><b class="ct">Що є на телефоні</b>
      <ul class="dots"><li><b>Чат команди</b> — той самий, що на комп’ютері: загальний канал, особисті, файли й фото.</li>
      <li><b>ШІ</b> — Claude, GPT і Gemini. Розмови ті самі, що на комп’ютері. Окремі акаунти не потрібні.</li>
      <li><b>Запити</b> — готові запити команди: «Використати» — і запит уже в чаті з ШІ.</li>
      <li><b>Витрати</b> — скільки ви витратили на нейромережі сьогодні й за місяць.</li></ul></section>
    <section class="card"><b class="ct">Перехресна перевірка</b>
      <p>Під кожною відповіддю ШІ є <b>«На перевірку»</b>: дві інші нейромережі шукають помилки й ставлять оцінку. Потім <b>«Виправити з урахуванням зауважень»</b> — автор переробить відповідь.</p>
      <p>Режим <b>«Усі три»</b>: три нейромережі пишуть свої варіанти, а «Зібрати найкраще» об’єднує їх.</p></section>
    <section class="card"><b class="ct">Сповіщення</b>
      <p>Поки Orbita відкрита, нові повідомлення з’являються вгорі екрана.</p>
      ${'Notification' in window && Notification.permission === 'default' ? '<button class="btn ghost wide" id="notif">Дозволити сповіщення</button>' : ''}</section>
    <section class="card"><b class="ct">Підключення</b><p class="dim">${esc(cfg.email)}${cfg.chat ? '' : ' · чат не підключено'}</p>
      <button class="btn ghost wide" id="relink">Підключити заново</button></section>
  </div>`;
  bindTeamCard();
  const cl = $('#copy-link'); if (cl) cl.onclick = async () => { try { await navigator.clipboard.writeText(myJoinLink()); toast('Скопійовано. Тепер відкрийте іконку Orbita'); } catch { prompt('Скопіюйте посилання', myJoinLink()); } };
  const n = $('#notif'); if (n) n.onclick = async () => { const r = await Notification.requestPermission(); toast(r === 'granted' ? 'Сповіщення ввімкнено' : 'Сповіщення не дозволені'); render(); };
  $('#relink').onclick = () => { if (confirm('Від’єднати цей телефон і підключити заново?')) { for (const p of [...streams.keys()]) unlisten(p); cfg = {}; save(); location.reload(); } };
}

// ---------- команда (лише для адміністратора) ----------
const DOWNLOAD = 'https://orbita-hub.github.io/';
function inviteCode() { const o = { u: cfg.syncUrl || '', t: cfg.teamToken || '' }; if (cfg.chat) o.c = { d: cfg.chat.dbUrl, i: cfg.chat.teamId }; return 'AIHUB-' + b64urlEncode(JSON.stringify(o)); }
function inviteText(email, name) {
  const j = b64urlEncode(JSON.stringify({ e: email, n: name || '', i: inviteCode() }));
  return `Привіт${name ? ', ' + name.split(' ')[0] : ''}! Запрошую в Orbita — робочий простір нашої команди: Claude, GPT і Gemini, які перевіряють роботу одне одного, і чат команди.\n\nНа комп’ютері:\n1. Завантаж програму: ${DOWNLOAD}\n2. Обери «Я працівник».\n3. Введи пошту ${email} і цей код:\n${inviteCode()}\n\nНа телефоні — просто відкрий це посилання:\n${location.origin}/app/#j=${j}`;
}
function teamCard() {
  const list = (D.team || []).slice().sort((a, b) => (b.role === 'admin') - (a.role === 'admin'));
  return `<section class="card"><b class="ct">Команда</b>
    <p class="dim small">Ви адміністратор: можете запрошувати людей просто з телефона.</p>
    <label>Робоча пошта колеги<input id="t-email" type="email" autocomplete="off" placeholder="colleague@company.com"></label>
    <label>Ім’я<input id="t-name" placeholder="Олена Коваль"></label>
    <button class="btn wide" id="t-add">Запросити колегу</button>
    ${list.length ? `<div class="list" style="margin-top:6px">${list.map(m => `<div class="li"><div class="lm"><b>${esc(m.name || m.email)}${m.role === 'admin' ? ' · адмін' : ''}</b><span>${esc(m.email)}</span></div>
      ${m.role === 'admin' ? '' : `<button class="btn ghost small" data-inv="${esc(m.email)}" data-nm="${esc(m.name || '')}">Запрошення</button><button class="ib" data-rm="${esc(m.email)}" aria-label="Видалити">×</button>`}</div>`).join('')}</div>` : ''}
  </section>`;
}
async function shareInvite(email, name) {
  const text = inviteText(email, name);
  if (navigator.share) { try { await navigator.share({ title: 'Запрошення в Orbita', text }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(text); toast('Запрошення скопійовано — надішліть колезі'); } catch { prompt('Скопіюйте запрошення', text); }
}
function bindTeamCard() {
  const add = $('#t-add'); if (!add) return;
  add.onclick = async () => {
    const email = $('#t-email').value.trim().toLowerCase(), name = $('#t-name').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Вкажіть робочу пошту колеги', true);
    add.disabled = true; add.textContent = 'Додаю…';
    try {
      const r = await sheet('addMember', { email, name });
      D.team = r.team || D.team;
      toast('Додано. Надішліть запрошення');
      await shareInvite(email, name);
      render();
    } catch (e) { toast(e.message === 'admin_only' ? 'Права адміністратора не підтверджено. Підключіть телефон заново QR-кодом з комп’ютера' : e.message, true); add.disabled = false; add.textContent = 'Запросити колегу'; }
  };
  $$('[data-inv]').forEach(b => b.onclick = () => shareInvite(b.dataset.inv, b.dataset.nm));
  $$('[data-rm]').forEach(b => b.onclick = async () => {
    if (!confirm(`Видалити ${b.dataset.rm} з команди?`)) return;
    try { const r = await sheet('removeMember', { email: b.dataset.rm }); D.team = r.team || D.team.filter(m => m.email !== b.dataset.rm); toast('Видалено'); render(); } catch (e) { toast(e.message, true); }
  });
}

// ---------- запуск ----------
const CAP = window.Capacitor && window.Capacitor.Plugins ? window.Capacitor.Plugins : null; // усередині Android-застосунку
const IS_ANDROID = /Android/i.test(navigator.userAgent);
const APP_PKG = 'io.github.orbitahub.orbita';
function joinFromUrl(url) {
  const m = String(url || '').match(/[#?&]j=([^&#]+)/);
  if (!m) return false;
  try { V.join = JSON.parse(b64urlDecode(m[1])); } catch { return false; }
  history.replaceState(null, '', location.pathname);
  if (cfg.email && cfg.email === String(V.join.e || '').toLowerCase()) { if (V.join.a && !cfg.adminToken) { cfg.adminToken = String(V.join.a); save(); toast('Тепер ви можете запрошувати людей: «Довідка» → «Команда»'); } V.join = null; render(); keepJoinInUrl(); if (!isStandalone()) toast('Цей телефон уже підключено'); return true; }
  render();
  if (V.join.e && V.join.i) join(V.join.e, V.join.i, V.join.n, V.join.a);
  return true;
}
// QR-код відкрито в браузері на Android: запропонувати застосунок Orbita, якщо він встановлений
function renderAndroidChoice(j) {
  const intent = `intent://orbita-hub.github.io/app/?j=${j}#Intent;scheme=https;package=${APP_PKG};end`;
  $('#view').innerHTML = `<div class="pad">
    <div class="hero"><span class="logo big">${LOGO}</span><h1>Де відкрити Orbita?</h1></div>
    <a class="btn wide" href="${intent}">У застосунку Orbita</a>
    <p class="dim center small">Якщо ви вже встановили Android-застосунок з orbita-hub.github.io</p>
    <button class="btn ghost wide" id="in-browser">Тут, у браузері</button>
    <p class="dim center small">Потім можна додати на екран: меню ⋮ → «Встановити застосунок»</p>
  </div>`;
  $('#in-browser').onclick = () => joinFromUrl('#j=' + j);
}
(function boot() {
  if (CAP && CAP.App) {
    CAP.App.addListener('appUrlOpen', ({ url }) => joinFromUrl(url));
    CAP.App.getLaunchUrl().then(r => r && r.url && joinFromUrl(r.url)).catch(() => {});
  }
  // посилання з QR-коду: #j=<дані> (або ?j= — з Android-застосунку)
  const m = location.href.match(/[#?&]j=([^&#]+)/);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (m && IS_ANDROID && !CAP && !standalone && !cfg.email) { history.replaceState(null, '', location.pathname); renderHeader(); renderTabs(); renderAndroidChoice(m[1]); }
  else if (!(m && joinFromUrl(location.href))) {
    render();
    if (cfg.email) { startChat(); loadTeam(); loadAi(); pullConvs(); keepJoinInUrl(); }
  }
  if ('serviceWorker' in navigator && !CAP) navigator.serviceWorker.register('sw.js').catch(() => {});
  setInterval(() => { if (cfg.email && document.visibilityState === 'visible') loadTeam(); }, 5 * 60 * 1000);
})();
