// Orbita на телефоні: чат із ШІ (Claude, GPT, Gemini) з перехресною перевіркою.
// Ключі приходять із Google Таблиці команди, розмови спільні з комп’ютером (база команди, aiChats).
'use strict';
const ORDER = ['claude', 'gpt', 'gemini'];
const PROV = { claude: { name: 'Claude', color: '#d4825f' }, gpt: { name: 'GPT', color: '#3fbf8f' }, gemini: { name: 'Gemini', color: '#6f9bff' } };
const TIERS = {
  econ: { claude: { ids: ['claude-haiku-5-5'], re: /haiku/, price: [0.10, 0.50] }, gpt: { ids: ['gpt-6-luna'], re: /luna/, price: [0.10, 0.50] }, gemini: { ids: ['gemini-3.1-flash-lite', 'gemini-3.1-flash-lite-preview'], re: /flash-lite/, price: [0.25, 1.50] } },
  std: { claude: { ids: ['claude-sonnet-5-5'], re: /sonnet/, price: [2, 10] }, gpt: { ids: ['gpt-6.2-sol'], re: /-sol\b/, price: [2, 10] }, gemini: { ids: ['gemini-3.1-pro-preview', 'gemini-3.1-pro'], re: /-pro\b/, price: [2, 12] } },
  max: { claude: { ids: ['claude-opus-5-5'], re: /opus/, price: [4, 20] }, gpt: { ids: ['gpt-6.3-astra'], re: /astra/, price: [8, 40] }, gemini: { ids: ['gemini-3.1-pro-preview', 'gemini-3.1-pro'], re: /-pro\b/, price: [2, 12] } },
};
const TIER_LABEL = { econ: 'Економ', std: 'Стандарт', max: 'Максимум' };
const SKIP = /(audio|realtime|tts|image|embed|transcri|search|live|native|computer|robotics|codex|mini-|nano)/;
const SYS_MAIN = 'Ти — помічник у робочій програмі Orbita. Відповідай мовою користувача, по суті, без води. Для структури використовуй Markdown (заголовки, списки, таблиці), коли це допомагає.';
const SYS_REVIEW = 'Ти — незалежний рецензент. Інша нейромережа виконала завдання користувача; перевір її роботу суворо й чесно.\nВідповідай мовою завдання, у такому форматі:\n**Оцінка:** N/10 — одне речення, чому.\n**Помилки й неточності:** нумерований список (факти, цифри, логіка, код). Якщо немає — «Не знайдено».\n**Чого бракує:** що варто додати.\n**Що виправити:** конкретні правки, від найважливішої.\nНе переписуй усю відповідь. Не хвали без причини.';
const SYS_SYNTH = 'Ти збираєш фінальну відповідь із чернеток трьох нейромереж. Візьми найкраще з кожної, виправ помилки й суперечності, прибери повтори. Відповідай мовою завдання. Видай лише готовий результат, без пояснень, звідки що взято.';

const AIM = { keys: {}, daily: 5, models: {}, loaded: false, error: null, convs: {}, cur: null, author: localStorage.getItem('orbita-m-author') || 'claude', tier: localStorage.getItem('orbita-m-tier') || 'std', ctl: new Set(), pend: { usd: 0, n: 0 } };
const uidM = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
const todayM = () => new Date().toISOString().slice(0, 10);
const moneyM = (n) => !n ? '$0' : n < 0.01 ? '<$0.01' : '$' + n.toFixed(2);
function prettyModel(id) {
  const out = [];
  for (const t of String(id || '').split('-').filter(t => !/^\d{8}$/.test(t))) {
    if (/^\d+$/.test(t) && out.length && /^\d+(\.\d+)*$/.test(out[out.length - 1])) out[out.length - 1] += '.' + t; else out.push(t);
  }
  return out.map(t => t === 'gpt' ? 'GPT' : /^\d/.test(t) ? t : t[0].toUpperCase() + t.slice(1)).join(' ');
}
function spentM() { const s = cfg.aiSpend || {}; return s.date === todayM() ? s.usd || 0 : 0; }
function addSpentM(usd) { cfg.aiSpend = { date: todayM(), usd: spentM() + usd }; save(); AIM.pend.usd += usd; AIM.pend.n++; }
async function flushUsageM() {
  const u = AIM.pend; if (!u.n || !cfg.syncUrl) return; AIM.pend = { usd: 0, n: 0 };
  try { await sheet('usage', { email: cfg.email, date: todayM(), usd: Math.round(u.usd * 1e5) / 1e5, n: u.n }); } catch { AIM.pend.usd += u.usd; AIM.pend.n += u.n; }
}
setInterval(flushUsageM, 60000);
addEventListener('pagehide', flushUsageM);

// ---------- налаштування й розмови ----------
async function loadAi() {
  if (!cfg.syncUrl) { AIM.error = 'Немає зв’язку з таблицею команди'; return; }
  try {
    const r = await sheet('aiConfig', { email: cfg.email });
    AIM.keys = r.keys || {}; AIM.daily = Number(r.daily) >= 0 ? Number(r.daily) : 5; AIM.loaded = true; AIM.error = null;
    if (Number(r.spentToday) > spentM()) { cfg.aiSpend = { date: todayM(), usd: Number(r.spentToday) }; save(); }
    await Promise.all(ORDER.filter(p => AIM.keys[p]).map(async p => {
      let avail = null; try { avail = await listModelsM(p); } catch {}
      AIM.models[p] = {};
      for (const t of Object.keys(TIERS)) {
        const spec = TIERS[t][p];
        AIM.models[p][t] = (avail && (spec.ids.find(id => avail.includes(id)) || avail.filter(id => spec.re.test(id) && !SKIP.test(id)).sort().reverse()[0])) || spec.ids[0];
      }
    }));
  } catch (e) { AIM.error = e.message; }
  if (V.tab === 'ai') render();
}
async function listModelsM(p) {
  const k = AIM.keys[p];
  if (p === 'claude') { const r = await fetch('https://api.anthropic.com/v1/models?limit=1000', { headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } }); return (await r.json()).data.map(m => m.id); }
  if (p === 'gpt') { const r = await fetch('https://api.openai.com/v1/models', { headers: { authorization: 'Bearer ' + k } }); return (await r.json()).data.map(m => m.id); }
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=' + encodeURIComponent(k)); return ((await r.json()).models || []).map(m => m.name.replace(/^models\//, ''));
}
const aiPath = () => 'aiChats/' + keyOf(cfg.email);
async function pullConvs() {
  if (!cfg.chat) return;
  try {
    const all = await fb(aiPath()) || {};
    for (const c of Object.values(all)) if (c && c.id && (!AIM.convs[c.id] || (c.updated || 0) >= (AIM.convs[c.id].updated || 0)) && !busyM(c.id)) AIM.convs[c.id] = { ...c, items: c.items || [] };
    if (V.tab === 'ai' && !V.aiInput) render();
  } catch {}
}
let pushT = {};
function pushConv(c, now) {
  clearTimeout(pushT[c.id]);
  const go = () => { if (cfg.chat) fb(`${aiPath()}/${c.id}`, 'PUT', c).catch(() => {}); };
  if (now) go(); else pushT[c.id] = setTimeout(go, 1500);
}
const busyM = (id) => [...AIM.ctl].some(x => x.conv === id);

// ---------- запит до моделі (потоково) ----------
async function* sseM(res) {
  const rd = res.body.getReader(); const dec = new TextDecoder(); let buf = '';
  while (true) {
    const { value, done } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true }).replace(/\r\n/g, '\n');
    let i; while ((i = buf.indexOf('\n\n')) >= 0) {
      const ch = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = (ch.match(/^event: ?(.*)$/m) || [])[1] || '';
      const data = ch.split('\n').filter(l => l.startsWith('data:')).map(l => l.replace(/^data: ?/, '')).join('\n');
      if (data) yield { ev, data };
    }
  }
}
function errM(p, st, msg) {
  const n = PROV[p].name;
  if (st === 401 || st === 403) return `${n}: ключ не підходить. Напишіть адміністратору`;
  if (st === 402 || /credit|balance|billing|quota|insufficient/i.test(msg)) return `${n}: закінчились гроші на рахунку. Напишіть адміністратору`;
  if (st === 429) return `${n}: забагато запитів. Спробуйте за хвилину`;
  if (st >= 500) return `${n} зараз перевантажений. Спробуйте ще раз`;
  return `${n}: ${msg || 'помилка ' + st}`;
}
async function streamM({ p, model, system, messages, onDelta, signal, maxTokens = 8000 }) {
  const k = AIM.keys[p]; let text = '', inT = 0, outT = 0, res;
  if (p === 'claude') res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal, headers: { 'x-api-key': k, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: maxTokens, system, stream: true, messages }) });
  else if (p === 'gpt') res = await fetch('https://api.openai.com/v1/chat/completions', { method: 'POST', signal, headers: { authorization: 'Bearer ' + k, 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true, stream_options: { include_usage: true }, max_completion_tokens: Math.max(maxTokens, 16000), messages: [{ role: 'system', content: system }, ...messages] }) });
  else res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(k)}`, { method: 'POST', signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, generationConfig: { maxOutputTokens: Math.max(maxTokens, 24000) }, contents: messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] })) }) });
  if (!res.ok) { let m = ''; try { const j = await res.json(); m = (j.error && j.error.message) || ''; } catch {} throw new Error(errM(p, res.status, m)); }
  for await (const { ev, data } of sseM(res)) {
    if (data === '[DONE]') break;
    let d; try { d = JSON.parse(data); } catch { continue; }
    if (p === 'claude') {
      if (ev === 'message_start') { const u = d.message.usage || {}; inT = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0); }
      else if (ev === 'content_block_delta' && d.delta && d.delta.type === 'text_delta') { text += d.delta.text; onDelta(text); }
      else if (ev === 'message_delta' && d.usage) outT = d.usage.output_tokens || outT;
      else if (ev === 'error') throw new Error(errM(p, 500, d.error && d.error.message));
    } else if (p === 'gpt') {
      const piece = d.choices && d.choices[0] && d.choices[0].delta && d.choices[0].delta.content;
      if (piece) { text += piece; onDelta(text); }
      if (d.usage) { inT = d.usage.prompt_tokens || 0; outT = d.usage.completion_tokens || 0; }
    } else {
      for (const part of (d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || []) if (part.text && !part.thought) { text += part.text; onDelta(text); }
      const u = d.usageMetadata; if (u) { inT = u.promptTokenCount || inT; outT = (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0); }
    }
  }
  return { text, inT, outT };
}
function checkTier(t) {
  if (!AIM.daily) return t;
  const s = spentM();
  if (s >= AIM.daily * 1.5) throw new Error(`Денний ліміт ($${AIM.daily}) вичерпано. Завтра він оновиться`);
  if (s >= AIM.daily && t !== 'econ') { toast(`Ліміт $${AIM.daily} вичерпано — працює «Економ»`); return 'econ'; }
  return t;
}
async function runM(c, target, { p, tier, system, messages, maxTokens }) {
  const model = (AIM.models[p] && AIM.models[p][tier]) || TIERS[tier][p].ids[0];
  Object.assign(target, { provider: p, tier, model: prettyModel(model), text: '', status: 'streaming', error: null, cost: 0, ts: Date.now() });
  const ac = new AbortController(); ac.conv = c.id; AIM.ctl.add(ac); paintM(c);
  try {
    if (!AIM.keys[p]) throw new Error(`${PROV[p].name} ще не підключено адміністратором`);
    const r = await streamM({ p, model, system, messages, signal: ac.signal, maxTokens, onDelta: t => { target.text = t; paintM(c); } });
    const [pi, po] = TIERS[tier][p].price; target.cost = (r.inT * pi + r.outT * po) / 1e6;
    target.status = 'done'; if (!target.text) { target.status = 'error'; target.error = 'Порожня відповідь'; }
    addSpentM(target.cost);
  } catch (e) { target.status = ac.signal.aborted && target.text ? 'stopped' : 'error'; target.error = ac.signal.aborted ? (target.text ? null : 'Зупинено') : e.message; }
  finally { AIM.ctl.delete(ac); c.updated = Date.now(); pushConv(c, true); paintM(c, true); }
}
function histM(c, upto) {
  const out = []; let seg = null;
  const close = () => { if (!seg) return; const d = seg.a.filter(a => a.status === 'done' && a.text); let t = d.length ? d[d.length - 1].text : null;
    if (!t && seg.d) { const x = seg.d.list.find(x => x.status === 'done'); if (x) t = x.text; } if (t) out.push({ role: 'assistant', content: t }); seg = null; };
  for (const it of c.items) {
    if (it.id === upto) break;
    if (it.kind === 'user') { close(); out.push({ role: 'user', content: it.text + (it.files && it.files.length ? `\n[Файли: ${it.files.map(f => f.name).join(', ')} — доступні лише на комп’ютері]` : '') }); seg = { a: [], d: null }; }
    else if (seg && it.kind === 'answer') seg.a.push(it); else if (seg && it.kind === 'drafts') seg.d = it;
  }
  close();
  const m = []; for (const x of out) { const l = m[m.length - 1]; if (l && l.role === x.role) l.content += '\n\n' + x.content; else m.push({ ...x }); } return m;
}
function transM(items, upto) {
  const out = [];
  for (const it of items) {
    if (it.id === upto) { if (it.kind === 'answer') out.push(`### Відповідь (${PROV[it.provider].name})\n${it.text}`); break; }
    if (it.kind === 'user') out.push(`### Користувач\n${it.text}`);
    else if (it.kind === 'answer' && it.status === 'done') out.push(`### Відповідь (${PROV[it.provider].name})\n${it.text}`);
  }
  const s = out.join('\n\n'); return s.length > 120000 ? '…\n' + s.slice(-120000) : s;
}
async function sendM(text) {
  let c = AIM.cur && AIM.convs[AIM.cur];
  if (!c) { c = { id: uidM(), title: text.replace(/\s+/g, ' ').slice(0, 70), created: Date.now(), updated: Date.now(), author: AIM.author === 'cross' ? 'claude' : AIM.author, tier: AIM.tier, items: [] }; AIM.convs[c.id] = c; AIM.cur = c.id; }
  const tier = checkTier(AIM.tier);
  c.items.push({ id: uidM(), kind: 'user', text, files: [], ts: Date.now(), by: cfg.email });
  const messages = histM(c);
  if (AIM.author === 'cross') {
    const it = { id: uidM(), kind: 'drafts', list: ORDER.filter(p => AIM.keys[p]).map(p => ({ provider: p })), ts: Date.now() }; c.items.push(it);
    await Promise.all(it.list.map(d => runM(c, d, { p: d.provider, tier, system: SYS_MAIN, messages })));
  } else { c.author = AIM.author; const a = { id: uidM(), kind: 'answer' }; c.items.push(a); await runM(c, a, { p: AIM.author, tier, system: SYS_MAIN, messages }); }
}
async function reviewM(c, ans, prov, draftsId) {
  const tier = checkTier(ans.tier || 'std');
  const it = { id: uidM(), kind: 'reviews', of: draftsId || ans.id, ofProvider: prov, list: ORDER.filter(p => p !== prov && AIM.keys[p]).map(p => ({ provider: p })), ts: Date.now() };
  if (!it.list.length) throw new Error('Потрібна ще хоча б одна підключена нейромережа');
  let at = c.items.findIndex(i => i.id === (draftsId || ans.id)) + 1; while (c.items[at] && c.items[at].kind === 'reviews') at++;
  c.items.splice(at, 0, it);
  const task = draftsId ? `${transM(c.items, draftsId)}\n\n### Відповідь (${PROV[prov].name})\n${ans.text}` : transM(c.items, ans.id);
  const prompt = `Нижче — розмова користувача з нейромережею ${PROV[prov].name}. Перевір ОСТАННЮ відповідь.\n\n${task}`;
  await Promise.all(it.list.map(r => runM(c, r, { p: r.provider, tier, system: SYS_REVIEW, messages: [{ role: 'user', content: prompt }], maxTokens: 3000 })));
}
async function reviseM(c, rv) {
  const done = rv.list.filter(r => r.status === 'done' && r.text); if (!done.length) throw new Error('Дочекайтеся зауважень');
  const tgt = c.items.find(i => i.id === rv.of);
  const orig = tgt.kind === 'answer' ? tgt.text : (tgt.list.find(x => x.provider === rv.ofProvider) || {}).text;
  const tier = checkTier((tgt && tgt.tier) || 'std');
  const prompt = `Твою відповідь перевірили інші нейромережі. Ось їхні зауваження:\n\n${done.map(r => `### ${PROV[r.provider].name}\n${r.text}`).join('\n\n')}\n\nОсь твоя відповідь:\n\n${orig}\n\nВиправ її з урахуванням слушних зауважень і видай повну виправлену версію. Якщо якесь зауваження хибне — не враховуй його. Наприкінці додай короткий розділ «Що змінено» (2–5 пунктів).`;
  const a = { id: uidM(), kind: 'answer', label: 'revision', prompt };
  c.items.splice(c.items.indexOf(rv) + 1, 0, a);
  const h = histM(c, tgt.kind === 'answer' ? tgt.id : rv.of); h.push({ role: 'user', content: prompt });
  const m = []; for (const x of h) { const l = m[m.length - 1]; if (l && l.role === x.role) l.content += '\n\n' + x.content; else m.push({ ...x }); }
  await runM(c, a, { p: rv.ofProvider, tier, system: SYS_MAIN, messages: m });
}
async function synthM(c, d) {
  const ok = d.list.filter(x => x.status === 'done' && x.text); if (ok.length < 2) throw new Error('Потрібні щонайменше дві чернетки');
  const tier = checkTier(ok[0].tier || 'std');
  const a = { id: uidM(), kind: 'answer', label: 'synthesis' };
  let at = c.items.indexOf(d) + 1; while (c.items[at] && c.items[at].kind === 'reviews') at++; c.items.splice(at, 0, a);
  const prompt = `Завдання й розмова:\n\n${transM(c.items, d.id)}\n\nЧернетки:\n\n${ok.map(x => `### ${PROV[x.provider].name}\n${x.text}`).join('\n\n')}\n\nЗбери з них одну найкращу відповідь.`;
  await runM(c, a, { p: c.author && c.author !== 'cross' ? c.author : 'claude', tier, system: SYS_SYNTH, messages: [{ role: 'user', content: prompt }] });
}

// ---------- Markdown ----------
function inl(s) { return s.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>').replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>'); }
function mdM(src) {
  const L = esc(src || '').split('\n'), out = [], para = []; let i = 0;
  const fl = () => { if (para.length) { out.push(`<p>${inl(para.join('<br>'))}</p>`); para.length = 0; } };
  while (i < L.length) {
    const l = L[i]; let m;
    if (/^```/.test(l)) { fl(); const c = []; i++; while (i < L.length && !/^```/.test(L[i])) c.push(L[i++]); i++; out.push(`<pre><code>${c.join('\n')}</code></pre>`); continue; }
    if ((m = l.match(/^(#{1,4})\s+(.*)$/))) { fl(); out.push(`<h4>${inl(m[2])}</h4>`); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) { fl(); const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(x => inl(x.trim())); const h = cells(l); i += 2; const rows = []; while (i < L.length && /^\s*\|.*\|\s*$/.test(L[i])) rows.push(cells(L[i++])); out.push(`<div class="tbl"><table><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</table></div>`); continue; }
    if (/^\s*([-*•]|\d+[.)])\s+/.test(l)) { fl(); const o = /^\s*\d/.test(l), it = []; while (i < L.length && /^\s*([-*•]|\d+[.)])\s+/.test(L[i])) it.push(`<li>${inl(L[i++].replace(/^\s*([-*•]|\d+[.)])\s+/, ''))}</li>`); out.push(o ? `<ol>${it.join('')}</ol>` : `<ul>${it.join('')}</ul>`); continue; }
    if (!l.trim()) { fl(); i++; continue; }
    para.push(l); i++;
  }
  fl(); return out.join('');
}

// ---------- екран ----------
function renderAiTab() {
  if (AIM.cur && AIM.convs[AIM.cur]) return renderAiConv();
  const list = Object.values(AIM.convs).filter(c => c && !c.project).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const keys = ORDER.filter(p => AIM.keys[p]);
  $('#view').innerHTML = `<div class="pad">
    ${!AIM.loaded ? `<section class="card"><p>${AIM.error ? esc(AIM.error) : 'Підключаю нейромережі…'}</p></section>` : !keys.length ? '<section class="card warn"><b class="ct">Нейромережі ще не підключено</b><p>Їх підключає адміністратор на комп’ютері. Щойно він додасть ключі, тут усе запрацює.</p></section>' : ''}
    <button class="btn wide" id="ai-new">${I.plus || ''}Нове завдання для ШІ</button>
    <p class="dim small center">Під відповіддю є «На перевірку»: дві інші нейромережі перевірять роботу.</p>
    ${list.length ? `<div class="list">${list.map(c => `<button class="li" data-conv="${esc(c.id)}"><span class="pd" style="background:${(PROV[c.author] || PROV.claude).color}"></span><div class="lm"><b>${esc(c.title)}</b><span>${esc(dayLabel(c.updated || c.created))}, ${esc(hm(c.updated || c.created))}</span></div></button>`).join('')}</div>`
      : '<div class="empty">Тут будуть ваші розмови з ШІ — ті самі, що на комп’ютері.</div>'}
  </div>`;
  $('#ai-new').onclick = () => { AIM.cur = null; V.aiNew = true; renderAiConv(); };
  $$('[data-conv]').forEach(b => b.onclick = () => { AIM.cur = b.dataset.conv; renderAiConv(); });
}
function itemM(it, c) {
  const head = (x, extra = '') => { const s = x.text && /оцінка[^0-9]{0,12}(\d{1,2})\s*\/\s*10/i.exec(x.text); return `<div class="ah"><span class="pd" style="background:${(PROV[x.provider] || {}).color || '#888'}"></span><b>${esc((PROV[x.provider] || {}).name || '')}</b><span class="dim">${esc(x.model || '')}</span>${s ? `<i class="sc ${Number(s[1]) >= 8 ? 'ok' : Number(s[1]) >= 5 ? 'mid' : 'bad'}">${s[1]}/10</i>` : ''}${extra}</div>`; };
  const body = (x) => x.status === 'error' ? `<p class="err">${esc(x.error || 'Помилка')}</p>` : !x.text ? '<p class="dim">Пише…</p>' : `<div class="md">${mdM(x.text)}</div>`;
  if (it.kind === 'user') return `<div class="au"><div class="ub">${esc(it.text).replace(/\n/g, '<br>')}</div>${it.files && it.files.length ? `<div class="dim small">Файли: ${esc(it.files.map(f => f.name).join(', '))}</div>` : ''}</div>`;
  if (it.kind === 'answer') {
    const done = it.status === 'done' || it.status === 'stopped';
    return `<section class="card aa">${head(it, it.label === 'revision' ? '<i class="tag">Виправлена</i>' : it.label === 'synthesis' ? '<i class="tag">Зібрано з трьох</i>' : '')}${body(it)}
      ${done ? `<div class="row"><button class="btn small" data-rev="${esc(it.id)}">На перевірку</button><button class="btn ghost small" data-cp="${esc(it.id)}">Копіювати</button><span class="dim small" style="margin-left:auto">${moneyM(it.cost)}</span></div>` : ''}</section>`;
  }
  if (it.kind === 'reviews') {
    const done = it.list.every(r => r.status && r.status !== 'streaming'); const fixed = c.items[c.items.indexOf(it) + 1] && c.items[c.items.indexOf(it) + 1].label === 'revision';
    return `<div class="rvbox"><div class="dim small">Перевірка відповіді ${esc((PROV[it.ofProvider] || {}).name || '')}</div>${it.list.map(r => `<section class="card">${head(r)}${body(r)}</section>`).join('')}
      ${done && !fixed && it.list.some(r => r.status === 'done') ? `<button class="btn wide" data-fix="${esc(it.id)}">Виправити з урахуванням зауважень</button>` : ''}</div>`;
  }
  if (it.kind === 'drafts') {
    const done = it.list.every(r => r.status && r.status !== 'streaming'); const syn = c.items[c.items.indexOf(it) + 1] && c.items[c.items.indexOf(it) + 1].label === 'synthesis';
    return `<div class="rvbox"><div class="dim small">Три варіанти</div>${it.list.map(r => `<section class="card">${head(r)}${body(r)}${r.status === 'done' ? `<div class="row"><button class="btn ghost small" data-revd="${esc(r.provider)}" data-d="${esc(it.id)}">На перевірку</button></div>` : ''}</section>`).join('')}
      ${done && !syn && it.list.filter(r => r.status === 'done').length >= 2 ? `<button class="btn wide" data-syn="${esc(it.id)}">Зібрати найкраще</button>` : ''}</div>`;
  }
  return '';
}
function renderAiConv() {
  V.aiInput = true;
  const c = AIM.cur && AIM.convs[AIM.cur];
  const hd = $('#hd');
  hd.innerHTML = `<button class="ib" id="ai-back" aria-label="Назад">${I.back}</button><div class="ht"><b>${esc(c ? c.title : 'Нове завдання')}</b><span>Чат із ШІ</span></div>
    ${c ? `<button class="ib" id="ai-stop" ${busyM(c.id) ? '' : 'hidden'} aria-label="Зупинити">■</button>` : ''}`;
  $('#tabs').hidden = true;
  const ok = ORDER.filter(p => AIM.keys[p]);
  $('#view').innerHTML = `<div class="thread ai-th"><div class="aitems" id="aitems">${c ? c.items.map(it => `<div data-i="${esc(it.id)}">${itemM(it, c)}</div>`).join('') : '<p class="dim center" style="padding:24px 8px">Оберіть нейромережу й рівень унизу та напишіть завдання.</p>'}</div>
    <div class="acomp">
      <div class="chips">${[...ORDER, 'cross'].map(p => `<button class="chipb ${AIM.author === p ? 'on' : ''}" data-au="${p}" ${p !== 'cross' && !ok.includes(p) ? 'disabled' : ''}>${p === 'cross' ? 'Усі три' : `<span class="pd" style="background:${PROV[p].color}"></span>${PROV[p].name}`}</button>`).join('')}</div>
      <div class="chips">${Object.keys(TIER_LABEL).map(t => `<button class="chipb ${AIM.tier === t ? 'on' : ''}" data-ti="${t}">${TIER_LABEL[t]}</button>`).join('')}<span class="dim small" style="margin-left:auto">Сьогодні ${moneyM(spentM())}${AIM.daily ? ` з $${AIM.daily}` : ''}</span></div>
      <div class="compose"><textarea id="ai-in" rows="1" placeholder="Завдання для ${AIM.author === 'cross' ? 'трьох нейромереж' : PROV[AIM.author].name}…">${esc(V.aiDraft || '')}</textarea><button class="ib send" id="ai-send" aria-label="Надіслати">${I.send}</button></div>
    </div></div>`;
  const back = () => { V.aiInput = false; AIM.cur = null; V.aiNew = false; render(); };
  $('#ai-back').onclick = back;
  if ($('#ai-stop')) $('#ai-stop').onclick = () => { for (const a of AIM.ctl) if (a.conv === c.id) a.abort(); };
  $$('[data-au]').forEach(b => b.onclick = () => { AIM.author = b.dataset.au; localStorage.setItem('orbita-m-author', AIM.author); renderAiConv(); });
  $$('[data-ti]').forEach(b => b.onclick = () => { AIM.tier = b.dataset.ti; localStorage.setItem('orbita-m-tier', AIM.tier); renderAiConv(); });
  const ta = $('#ai-in'); ta.oninput = () => { V.aiDraft = ta.value; ta.style.height = 'auto'; ta.style.height = Math.min(140, ta.scrollHeight) + 'px'; };
  $('#ai-send').onclick = async () => {
    const t = ta.value.trim(); if (!t) return;
    if (!ok.length) return toast('Нейромережі ще не підключено', true);
    if (AIM.author !== 'cross' && !ok.includes(AIM.author)) return toast(`${PROV[AIM.author].name} не підключено`, true);
    if (c && busyM(c.id)) return toast('Зачекайте, поки закінчиться відповідь', true);
    V.aiDraft = ''; ta.value = '';
    try { const p = sendM(t); renderAiConv(); await p; } catch (e) { toast(e.message, true); }
  };
  bindAiItems(c);
  const box = $('#aitems'); box.scrollTop = box.scrollHeight;
}
function bindAiItems(c) {
  if (!c) return;
  const find = id => c.items.find(i => i.id === id);
  const guard = fn => async () => { if (busyM(c.id)) return toast('Зачекайте, поки закінчиться відповідь', true); try { await fn(); } catch (e) { toast(e.message, true); } };
  $$('[data-rev]').forEach(b => b.onclick = guard(() => reviewM(c, find(b.dataset.rev), find(b.dataset.rev).provider)));
  $$('[data-revd]').forEach(b => b.onclick = guard(() => { const d = find(b.dataset.d); return reviewM(c, d.list.find(x => x.provider === b.dataset.revd), b.dataset.revd, d.id); }));
  $$('[data-fix]').forEach(b => b.onclick = guard(() => reviseM(c, find(b.dataset.fix))));
  $$('[data-syn]').forEach(b => b.onclick = guard(() => synthM(c, find(b.dataset.syn))));
  $$('[data-cp]').forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(find(b.dataset.cp).text); toast('Скопійовано'); } catch { toast('Не вдалося скопіювати', true); } });
}
// оновити розмову на екрані під час відповіді
let paintT = null;
function paintM(c, now) {
  if (!(V.tab === 'ai' && AIM.cur === c.id && $('#aitems'))) { if (V.tab === 'ai' && !AIM.cur) {} return; }
  clearTimeout(paintT);
  const go = () => {
    const box = $('#aitems'); if (!box) return;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    box.innerHTML = c.items.map(it => `<div data-i="${esc(it.id)}">${itemM(it, c)}</div>`).join('');
    bindAiItems(c);
    const st = $('#ai-stop'); if (st) st.hidden = !busyM(c.id);
    if (near) box.scrollTop = box.scrollHeight;
  };
  if (now) go(); else paintT = setTimeout(go, 90);
}
