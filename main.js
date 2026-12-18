import { City, Replay, TEAM } from './city.js';
import { startPython } from './pyboot.js';
import { api, token, serverNow } from './api.js';

const $ = id => document.getElementById(id);
const pyv = v => JSON.stringify(v).replace(/\bnull\b/g, 'None').replace(/\btrue\b/g, 'True').replace(/\bfalse\b/g, 'False');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
let ME = null, META = null, PY = null, city = null, replay = null;
let S = { drafts: {}, tactic: null, seen: 0 };        // 存在伺服器的進度
let MODS = {};                                         // 已安裝模組 {slot:{src,rank}}
let LO = null;                                         // 排位資料
let saveT = null;
const save = () => { clearTimeout(saveT); saveT = setTimeout(() => api('save', { data: S }).catch(() => {}), 2000); };
function toast(m, ms = 2800) { const d = document.createElement('div'); d.textContent = m; $('toast').appendChild(d); setTimeout(() => d.remove(), ms); }
function layer(id, on = true) { $(id).classList.toggle('on', on); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => { b.closest('.layer').classList.remove('on'); flushTel(); });

// ---------- 編輯器＋過程紀錄（打字、貼上、花多少時間） ----------
const TEL = {};
function tel(slot) { return TEL[slot] || (TEL[slot] = { slot, started_at: Date.now(), ended_at: Date.now(), active_ms: 0, typed: 0, pasted: 0, paste_events: 0, deleted: 0, tests: 0, last: 0 }); }
function touch(slot) { const t = tel(slot), n = Date.now(); if (t.last && n - t.last < 30000) t.active_ms += n - t.last; t.last = n; t.ended_at = n; return t; }
function flushTel(keep) { const rows = Object.values(TEL).filter(t => t.active_ms || t.typed || t.pasted || t.tests); for (const k in TEL) delete TEL[k]; if (rows.length) api('telemetry', { rows }, { keepalive: keep }).catch(() => {}); }
addEventListener('pagehide', () => flushTel(true));
function gutter(ta, g) { const n = ta.value.split('\n').length; g.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); g.scrollTop = ta.scrollTop; }
function wireEditor(ta, g, slotFn, onInput) {
  ta.addEventListener('scroll', () => g.scrollTop = ta.scrollTop);
  ta.addEventListener('keydown', e => {
    if (e.key === 'Tab') { e.preventDefault(); const s = ta.selectionStart; ta.setRangeText('    ', s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
    if (e.key === 'Enter') { const s = ta.selectionStart, line = ta.value.slice(0, s).split('\n').pop(); const ind = line.match(/^\s*/)[0] + (line.trimEnd().endsWith(':') ? '    ' : ''); e.preventDefault(); ta.setRangeText('\n' + ind, s, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
  });
  ta.addEventListener('beforeinput', e => { const t = touch(slotFn()); if (e.inputType === 'insertFromPaste') { t.paste_events++; t.pasted += (e.dataTransfer ? e.dataTransfer.getData('text') : '').length || 0; } else if (e.inputType.startsWith('insert')) t.typed += (e.data || '').length || 1; else if (e.inputType.startsWith('delete')) t.deleted++; });
  ta.addEventListener('paste', e => { const t = touch(slotFn()); t.pasted += (e.clipboardData.getData('text') || '').length; });
  ta.addEventListener('input', () => { gutter(ta, g); onInput && onInput(); });
}

// ---------- 開機 ----------
const ld = (p, t) => { $('ldBar').style.width = p + '%'; $('ldTxt').textContent = t; };
async function boot() {
  city = new City($('cv'), { lowPower: innerWidth < 900 }); city.popLayer = $('pops'); city.idle = true;
  const mapText = await (await fetch('./assets/map.json')).text();
  const pCity = city.load('./assets/', (p, t) => ld(p * 0.6, t), mapText);
  const pPy = startPython(mapText).then(x => { PY = x; META = PY.call('meta'); ld(90, 'Python 準備好了'); });
  await Promise.all([pCity, pPy]);
  ld(100, '完成'); layer('load', false);
  if (token.get()) { try { const r = await api('me'); ME = r.user; return afterLogin(); } catch (e) { token.set(null); } }
  layer('auth');
}
boot().catch(e => ld(100, '載入失敗：' + e.message));

// ---------- 登入 ----------
$('lgBtn').onclick = async () => {
  $('lgMsg').textContent = ''; $('lgBtn').disabled = true;
  try { const r = await api('login', { login: $('lgId').value.trim(), pw: $('lgPw').value }); token.set(r.token); ME = r.user; afterLogin(); }
  catch (e) { $('lgMsg').textContent = e.message; } finally { $('lgBtn').disabled = false; }
};
$('lgPw').onkeydown = e => { if (e.key === 'Enter') $('lgBtn').click(); };
$('pwBtn').onclick = async () => {
  if ($('pw1').value !== $('pw2').value) { $('pwMsg').textContent = '兩次輸入的密碼不一樣'; return; }
  try { await api('password', { pw: $('pw1').value }); ME.must_change = false; afterLogin(); } catch (e) { $('pwMsg').textContent = e.message; }
};
async function afterLogin() {
  layer('auth', true);
  if (ME.must_change) { $('fLogin').hidden = true; $('fPw').hidden = false; return; }
  if (ME.role !== 'student') {
    const w = new URLSearchParams(location.search).get('watch');        // 老師投影：/?watch=比賽編號:場次
    if (!w) { location.href = '/teacher'; return; }
    layer('auth', false); const [eid, k] = w.split(':'); const r = await api('event?id=' + eid); EV = r; return watchHeat(+eid, k);
  }
  layer('auth', false);
  const r = await api('save');
  S = Object.assign({ drafts: {}, tactic: null, seen: 0 }, r.data || {});
  MODS = Object.fromEntries((r.mods || []).map(m => [m.slot, m]));
  LO = r.loadout;
  renderHome(); layer('home');
  if (!S.seen) { S.seen = 1; save(); openHelp(); }
}

// ---------- 外送站 ----------
const CH = { 1: '第 1 章　算距離與報酬', 2: '第 2 章　挑單與判斷', 3: '第 3 章　路線與熱區' };
const allInstalled = () => META.modules.every(m => MODS[m.slot] && MODS[m.slot].rank);
function renderHome() {
  $('hName').textContent = ME.name;
  $('hRating').textContent = LO && LO.games ? `排位分 ${Math.round(LO.rating)}・${LO.games} 場・第一名 ${LO.firsts} 次` : '還沒有排位紀錄';
  const by = {}; META.modules.forEach(m => (by[m.chapter] = by[m.chapter] || []).push(m));
  $('chapters').innerHTML = `<h2 style="font-size:20px">外送裝備</h2><div class="mu" style="font-size:14px">每個裝備是一個函式。測試全部通過就能安裝，寫得越精簡、跑得越快，等級越高。</div>` +
    Object.entries(by).map(([c, ms]) => `<div class="ch"><h3>${CH[c]}</h3>${ms.map(m => {
      const r = MODS[m.slot] && MODS[m.slot].rank;
      return `<div class="mod" data-slot="${m.slot}"><div><div class="nm">${esc(m.name)}　<span class="mu" style="font-weight:400;font-family:JetBrains Mono">${m.func}()</span></div><div class="br">${esc(m.brief)}</div></div><span class="rk ${r || ''}">${r || '—'}</span></div>`;
    }).join('')}</div>`).join('');
  $('chapters').querySelectorAll('.mod').forEach(d => d.onclick = () => openTerm(d.dataset.slot));
  $('tacState').textContent = S.tactic ? '已寫好' : '用起始戰術';
  $('bPvp').disabled = !(LO && LO.ready);
  $('bPvp').querySelector('small').textContent = LO && LO.ready ? '和同學一起跑' : '裝備全裝好、戰術儲存後開放';
}

// ---------- 裝備終端 ----------
let TS = null;
function openTerm(slot) {
  const m = META.modules.find(x => x.slot === slot); TS = { slot, m, last: null };
  $('tName').textContent = `${m.name}　${m.func}()`; $('tCh').textContent = CH[m.chapter];
  $('tDesc').textContent = m.desc;
  $('tEx').innerHTML = m.examples.map(([a, w]) => `<div class="ex">${m.func}(${esc(pyv(a).slice(1, -1))})\n→ ${esc(pyv(w))}</div>`).join('');
  $('tGear').textContent = '裝上後的效果：' + m.gear_hint;
  $('tCode').value = S.drafts[slot] || (MODS[slot] && MODS[slot].src) || m.starter;
  gutter($('tCode'), $('tGut')); $('tRes').innerHTML = ''; $('tMsg').textContent = ''; $('tInst').disabled = true;
  const r = MODS[slot] && MODS[slot].rank; $('tRank').innerHTML = r ? `目前裝著 <span class="rk ${r}">${r}</span>` : '';
  layer('term');
}
wireEditor($('tCode'), $('tGut'), () => TS && TS.slot, () => { if (!TS) return; S.drafts[TS.slot] = $('tCode').value; $('tInst').disabled = true; save(); });
$('tReset').onclick = () => { if (!confirm('要換回起始程式嗎？')) return; $('tCode').value = TS.m.starter; $('tCode').dispatchEvent(new Event('input')); };
$('tRun').onclick = () => {
  const src = $('tCode').value; tel(TS.slot).tests++;
  const g = PY.call('grade_mod', TS.slot, src); TS.last = { g, src };
  const passed = g.results.filter(r => r.ok).length;
  $('tMsg').className = 'msg ' + (g.ok ? 'ok' : ''); $('tMsg').textContent = g.ok ? `全部通過！等級 ${g.rank}（執行 ${g.steps} 步，程式大小 ${g.size}）` : (g.msg || '');
  $('tRes').innerHTML = '<tr><th></th><th>輸入</th><th>應該是</th><th>你的結果</th></tr>' + g.results.map(r => `<tr><td class="${r.ok ? 'okc' : 'badc'}">${r.ok ? '✓' : '✗'}</td><td>${esc(r.args.slice(1, -1))}</td><td>${esc(r.want)}</td><td class="${r.ok ? '' : 'badc'}">${esc(r.got)}</td></tr>`).join('');
  $('tInst').disabled = !g.ok;
  api('version', { slot: TS.slot, kind: 'test', src, passed, total: g.results.length, rank: g.rank, steps: g.steps, size: g.size, err: g.ok ? null : g.msg }).catch(() => {});
};
$('tInst').onclick = async () => {
  const { g, src } = TS.last;
  try {
    await api('version', { slot: TS.slot, kind: 'install', src, passed: g.results.length, total: g.results.length, rank: g.rank, steps: g.steps, size: g.size });
    MODS[TS.slot] = { slot: TS.slot, src, rank: g.rank }; delete S.drafts[TS.slot]; save(); flushTel();
    toast(`${TS.m.name} 安裝完成，等級 ${g.rank}`); $('tRank').innerHTML = `目前裝著 <span class="rk ${g.rank}">${g.rank}</span>`; $('tInst').disabled = true;
    if (S.tactic && allInstalled()) await publish(true);
    renderHome();
  } catch (e) { toast('安裝失敗：' + e.message); }
};

// ---------- 戰術 ----------
const STATE_DOC = `每一回合，系統會呼叫你的 decide(state, memory)，你要回傳這回合要做的事：

("go", 路口編號)　往那個路口騎（一回合最多 2 格）
("take", 訂單編號)　在餐廳門口接這張單
"wait"　原地等

memory 是你自己的字典，每回合都是同一個，可以記東西。

state 裡面有：
t　現在第幾回合（0 開始）　turns_left　還剩幾回合
period　"午餐尖峰"、"晚餐尖峰" 或 "離峰"
weather　現在的天氣：{"type": "sun"/"hot"/"rain"/"typhoon", "name": 中文名稱, "rain_zones": 正在下雨的區}
rain　你現在所在的區有沒有在下雨（True/False）
forecast　接下來 6 回合的預報，每一筆和 weather 一樣，多一個 "t"；越後面越不準

me　你自己：node 路口、xy 座標、zone 區、cash 錢、rating 評價、jam 是否塞住、
　　bag 背包裡的單（每張有 id、drop_node、drop_xy、zone、pay、deadline、steps）

orders　還沒人接的單，每張有：
　　id、rest 餐廳名、rest_node 餐廳路口、rest_xy、drop_node 顧客路口、drop_xy、zone 送達區、
　　pay 酬勞、deadline 期限回合、to_rest 你到餐廳幾步、trip 餐廳到顧客幾步、steps 兩段加起來

restaurants　六家餐廳（name、node、xy、zone、steps 你過去要幾步）
riders　其他騎士（node、xy、bag 背了幾單）
history　最近 30 張新訂單送到哪一區

規則重點：
・背包最多 3 單；同一張單很多人搶時，先到門口的人拿到。
・期限內送到拿全額，晚一點拿一半，太晚拿不到錢還會扣評價。
・評價 4.7 以上可以提早看到高價單。
・同一個路口同時擠進 4 台以上的車，大家下一回合都會塞住。
・下雨的區送單酬勞加三成，但在雨區騎車可能打滑；大太陽時飲料單變多，但飲料放太久會融化少拿錢；颱風時只能慢慢騎，部分餐廳暫停接單，酬勞加倍。`;
let SAMPLE = null;
function tacTab(t) {
  document.querySelectorAll('#tacTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
  if (t === 'doc') $('tacDoc').textContent = STATE_DOC;
  if (t === 'sample') { SAMPLE = SAMPLE || PY.py.globals.get('sample_state')(); $('tacDoc').innerHTML = `<div class="ex">${esc(SAMPLE)}</div>`; }
  if (t === 'mods') $('tacDoc').innerHTML = '在 decide 裡用 mods.函式名稱(...) 呼叫你裝好的裝備：<br><br>' + META.modules.map(m => { const r = MODS[m.slot] && MODS[m.slot].rank; return `<div class="ex">mods.${m.func}(...)　${esc(m.brief)}　${r ? '等級 ' + r : '（還沒裝，先用備用版）'}</div>`; }).join('');
}
document.querySelectorAll('#tacTabs button').forEach(b => b.onclick = () => tacTab(b.dataset.t));
function openTac() { $('tacCode').value = S.tactic || META.default_tactic; gutter($('tacCode'), $('tacGut')); $('tacMsg').textContent = ''; tacTab('doc'); layer('tac'); }
wireEditor($('tacCode'), $('tacGut'), () => 'tactic', () => { S.tacDraft = $('tacCode').value; save(); });
$('bTac').onclick = openTac;
$('tacDefault').onclick = () => { if (!confirm('要換回起始戰術嗎？')) return; $('tacCode').value = META.default_tactic; gutter($('tacCode'), $('tacGut')); };
const checkTac = () => { const r = PY.call('check_tactic', $('tacCode').value); $('tacMsg').className = 'msg ' + (r.ok ? 'ok' : ''); $('tacMsg').textContent = r.ok ? '可以執行' : r.msg; return r.ok; };
$('tacCheck').onclick = () => { tel('tactic').tests++; checkTac(); };
async function publish(quiet) {
  const r = await api('loadout', { tactic: S.tactic }); LO = Object.assign(LO || { rating: 1000, games: 0, firsts: 0 }, { ready: r.ready ? 1 : 0 });
  if (!quiet) toast(r.ready ? '已上場，可以參加排位賽' : '已儲存；裝備全部裝好後就能參加排位賽');
  renderHome();
}
async function saveTac() {
  if (!checkTac()) return false;
  S.tactic = $('tacCode').value; delete S.tacDraft; save();
  api('version', { slot: 'tactic', kind: 'install', src: S.tactic }).catch(() => {}); flushTel();
  await publish(); return true;
}
$('tacSave').onclick = async () => { if (await saveTac()) layer('tac', false); };
$('tacTry').onclick = async () => { if (await saveTac()) { layer('tac', false); practice(); } };

// ---------- 比賽 ----------
const mySpec = () => ({ name: ME.name, tactic: S.tactic || META.default_tactic, modules: Object.fromEntries(Object.values(MODS).map(m => [META.modules.find(x => x.slot === m.slot).func, m.src])), ranks: Object.fromEntries(Object.values(MODS).map(m => [m.slot, m.rank])) });
function runLocal(players, seed, opts = {}) { return PY.call('run_match', JSON.stringify(players), seed, JSON.stringify(opts)); }
function practice() {
  const keys = Object.keys(META.npcs).sort(() => Math.random() - 0.5).slice(0, 5);
  const pl = [mySpec(), ...keys.map(k => ({ npc: k, name: META.npcs[k].name }))];
  toast('比賽計算中…', 1200);
  setTimeout(() => { const res = runLocal(pl, 1 + Math.floor(Math.random() * 99999)); watch(res, pl.map(p => p.name), { me: 0, title: '練習賽' }); }, 50);
}
$('bPractice').onclick = practice;
$('bPvp').onclick = async () => {
  try {
    const m = await api('pvp/start', {});
    const pl = m.players.map(p => p.npc ? { npc: p.npc, name: META.npcs[p.npc].name } : { name: p.name, ...p.spec });
    toast('配對完成，比賽計算中…', 1500);
    setTimeout(async () => {
      const res = runLocal(pl, m.seed);
      const r = await api('pvp/finish', { id: m.id, places: res.players.map(p => p.place), scores: res.players.map(p => p.score) }).catch(e => ({ error: e.message }));
      if (r.rating != null) { LO.rating = r.rating; LO.games++; if (res.players[0].place === 1) LO.firsts++; }
      watch(res, pl.map(p => p.name), { me: 0, title: '排位賽', delta: r.delta });
    }, 50);
  } catch (e) { toast(e.message); }
};

const RS = {};
const TEAM_NAME = ['橘', '藍', '綠', '黃', '紫', '青', '桃紅', '灰'];
function watch(res, names, ctx) {
  closeAll(); layer('race'); city.idle = false; RS.ctx = ctx; RS.res = res; RS.names = names;
  $('rResult').classList.remove('on');
  replay = new Replay(city, res, names.map((n, i) => ({ name: n, color: TEAM[i % TEAM.length] })), { turn: onTurn, end: showResult });
  city.onFrame = dt => replay.tick(dt);
  $('rSeek').max = replay.T - 1; $('rFeed').innerHTML = ''; $('rPlay').textContent = '暫停';
  if (ctx.offset) { replay.seek(Math.floor(ctx.offset / replay.turnSec)); }
  RS.sp = 0; $('rSpeed').textContent = SPEEDS[0][1]; RS.castWho = null; RS.lead = null; $('rCastTxt').textContent = ''; setView(ctx.me != null ? 'me' : 'cast');
  replay.hooks.focus = () => (ctx.me != null ? ctx.me : -1);
  $('rMine').innerHTML = '';
  replay._turn();
  if (ctx.me != null && !ctx.offset) {                                   // 開跑前先說明畫面怎麼看
    const hex = '#' + TEAM[ctx.me % TEAM.length].toString(16).padStart(6, '0');
    $('rbTitle').textContent = ctx.title; $('rbDot').style.background = hex; $('rbPin').style.borderTopColor = hex;
    $('rbMe').textContent = `${TEAM_NAME[ctx.me % TEAM_NAME.length]}色那一台（${names[ctx.me]}）`;
    replay.playing = false; $('rBrief').classList.add('on');
  } else $('rBrief').classList.remove('on');
}
$('rbGo').onclick = () => { $('rBrief').classList.remove('on'); replay.playing = true; $('rPlay').textContent = '暫停'; };
// 主播講評：每回合挑最重要的一兩件事，用一句完整的話講出來
function castLine(k, st) {
  const sc = replay.scene, T = sc.turns, N = RS.names, F = replay.F, prev = k > 0 ? F[k].state : null, od = st.od || {};
  const rest = new Map(sc.rest.map(r => [r.node, r.name])), nm = i => N[i], out = [];
  const rank = st.p.map((p, i) => ({ i, cash: p.cash })).sort((a, b) => b.cash - a.cash), L = rank[0], S = rank[1];
  const lastK = RS.castKinds || [], add = (pri, text, who, kind) => out.push({ pri: pri - (kind && lastK.includes(kind) ? 30 : 0), text, who, kind });
  const wx = st.wx || { type: 'sun', zones: [] }, pwx = prev && prev.wx ? prev.wx : { type: 'sun', zones: [] };
  if (k === 0) add(100, `比賽開始！${N.length} 位騎士從國北教大周邊出發，先搶到好單的人最有利。`, RS.ctx.me);
  if (wx.type !== pwx.type || wx.zones.join() !== pwx.zones.join()) {
    if (wx.type === 'rain') add(80, `${wx.zones.join('、')}開始下雨了，送到雨區的單多三成酬勞，不過在雨裡騎車可能被耽擱。`);
    else if (wx.type === 'typhoon') add(95, '颱風來了！全區只能慢慢騎，有些餐廳暫停接單，但每一單的酬勞加倍。');
    else if (wx.type === 'hot') add(70, '大太陽出來了，飲料單會變多，可是飲料放太久會融化少拿錢。');
    else if (k > 0) add(60, pwx.type === 'typhoon' ? '颱風走了，路況恢復正常。' : pwx.type === 'rain' ? '雨停了，路面恢復正常。' : '天氣轉涼，回到一般的晴天。');
  }
  if (k === 8) add(75, '午餐尖峰開始，接下來訂單會一下子變多。');
  if (k === 32) add(75, '晚餐尖峰到了，這是最後一波大量訂單。');
  if (k === 18 || k === 42) add(40, '尖峰結束，訂單變少，要挑划算的接。');
  if (L.cash > 0 && RS.lead != null && RS.lead !== L.i) add(90, `${nm(L.i)}超車了！現在以 $${L.cash} 排第一。`, L.i);
  if (L.cash > 0) RS.lead = L.i;
  const drops = st.ev.filter(e => e.type === 'drop').sort((a, b) => (b.pay || 0) - (a.pay || 0));
  for (const e of drops.slice(0, 2)) {
    if (e.kind === 'ok') add(55 + Math.min(20, (e.pay || 0) / 8), `${nm(e.who)}準時送達，進帳 $${e.pay}。`, e.who);
    else if (e.kind === 'late') add(58, `${nm(e.who)}超過期限才送到，這一單只拿到 $${e.pay}。`, e.who);
    else add(66, `${nm(e.who)}送得太晚，這一單白跑了，評價還被扣。`, e.who);
  }
  const lost = st.ev.filter(e => e.type === 'take_lost');
  if (lost.length) { const w = st.ev.find(e => e.type === 'take' && e.id === lost[0].id), ls = lost.filter(e => e.id === lost[0].id).map(e => nm(e.who));
    if (w) add(62, `${nm(w.who)}和${ls.join('、')}搶同一張單，${nm(w.who)}先拿到，${ls.length > 1 ? '其他人' : ls[0]}撲空。`, w.who); }
  const crowd = st.ev.filter(e => e.type === 'crowd'); if (crowd.length) add(64, crowd.length > 1 ? `${crowd.map(e => nm(e.who)).join('、')}擠在同一個路口，下一回合通通動不了。` : `${nm(crowd[0].who)}騎進一個擠滿車的路口，下一回合動不了。`, crowd[0].who, 'crowd');
  const slip = st.ev.find(e => e.type === 'slip'); if (slip) add(50, `${nm(slip.who)}在雨裡打滑，被耽擱了一下。`, slip.who);
  const wind = st.ev.find(e => e.type === 'wind'); if (wind) add(45, `${nm(wind.who)}頂著強風，只能慢慢騎。`, wind.who);
  const takes = st.ev.filter(e => e.type === 'take');
  for (const e of takes.slice(0, 2)) { const o = od[e.id]; add(35 + (e.who === RS.ctx.me ? 20 : 0) + (o ? Math.min(12, o[2] / 12) : 0), o ? `${nm(e.who)}在${o[0]}接到一張 $${o[2]} 的單。` : `${nm(e.who)}接到一張新的單。`, e.who); }
  if (k === Math.floor(T / 2) - 1 && S) add(85, `比賽過半，${nm(L.i)}以 $${L.cash} 領先，${nm(S.i)}落後 $${L.cash - S.cash}。`, L.i);
  if (k === T - 6) add(88, `最後 5 回合！手上還有單的騎士要趕快送。`);
  if (k === T - 1) add(99, `比賽結束！${nm(L.i)}以 $${L.cash} 拿下第一名。`, L.i);
  {                                                                    // 沒什麼大事的時候講的話，輪流換著講
    const me = RS.ctx.me, p = me != null ? st.p[me] : null, v = k % 3;
    if (p && p.bag.length) { const o = od[p.bag[0]], left = o ? o[3] - k - 1 : 0; if (o) add(12, left > 0 ? `${nm(me)}背著${o[0]}的餐點趕路，期限還剩 ${left} 回合。` : left === 0 ? `${nm(me)}背著${o[0]}的餐點，下一回合再不送到就超過期限了。` : `${nm(me)}這張${o[0]}的單已經超過期限，再拖下去會拿不到錢。`, me, 'bag'); }
    const top = st.open.slice().sort((a, b) => b[3] - a[3])[0];
    if (top) add(8 + (v === 1 ? 3 : 0), `現在有 ${st.open.length} 張單沒人接，最貴的一張在${rest.get(top[1]) || '餐廳'}，酬勞 $${top[3]}。`, null, 'open');
    if (L.cash > 0 && S) add(7 + (v === 2 ? 4 : 0), L.cash === S.cash ? `${nm(L.i)}和${nm(S.i)}同分，都是 $${L.cash}。` : `目前${nm(L.i)}領先，比第二名的${nm(S.i)}多 $${L.cash - S.cash}。`, L.i, 'rank');
    if (L.cash === 0) add(6 + (v === 0 ? 4 : 0), ['大家都還在往餐廳的路上，還沒有人開張。', '還沒有人賺到錢，起步的路線選得好不好很重要。', '餐廳的單已經出來了，就看誰先騎到。'][v], me != null ? me : 0, 'idle' + v);
  }
  out.sort((a, b) => b.pri - a.pri);
  const pick = out.slice(0, out[1] && out[1].pri >= 30 && out[0].text.length + out[1].text.length <= 42 ? 2 : 1);
  RS.castKinds = pick.map(x => x.kind).filter(Boolean);
  return { text: pick.map(x => x.text).join(''), who: (pick.find(x => x.who != null) || {}).who };
}
// 用一句話說出我的騎士這回合在做什麼
function mineText(k, st) {
  const me = RS.ctx.me; if (me == null) return '';
  const p = st.p[me], sc = replay.scene, rest = new Map(sc.rest.map(r => [r.node, r.name])), a = p.act, od = st.od || {};
  const moved = p.path && p.path.length;
  let s;
  if (!a || a[0] === 'wait') s = '停在原地等單';
  else if (a[0] === 'take') s = st.ev.some(e => e.type === 'take' && e.who === me) ? `在${rest.get(p.node) || '餐廳'}取餐` : st.ev.some(e => e.type === 'take_lost' && e.who === me) ? '想接的單被別人搶走了' : '想接單，但沒接成';
  else if (a[0] === 'go') {
    const tgt = a[1], mine = p.bag.map(id => od[id]).find(o => o && o[1] === tgt);
    const where = rest.has(tgt) ? `去${rest.get(tgt)}接單` : mine ? '去送餐' : '移動中';
    s = !moved ? (p.node === tgt ? '已經到目的地，停著' : '塞車，這回合動不了') : `騎車${where}`;
  } else s = '停著';
  const dropped = st.ev.filter(e => e.type === 'drop' && e.who === me);
  if (dropped.length) s += `，送達 ${dropped.length} 單`;
  const bag = p.bag.map(id => { const o = od[id]; if (!o) return ''; const left = o[3] - (k + 1); return `<div class="od"><span>第 ${id} 單・${esc(o[0])}</span><b class="${left < 0 ? 'late' : ''}">$${o[2]}・${left >= 0 ? `剩 ${left} 回合` : `晚了 ${-left} 回合`}</b></div>`; }).join('');
  return `<div class="mu" style="font-size:12px">我的騎士</div><div class="st">${s}</div>${bag || '<div class="mu" style="font-size:13px">背包是空的</div>'}`;
}
const WXI = { sun: '☀️ 晴天', hot: '🔥 大太陽', rain: '🌧️ 下雨', typhoon: '🌀 颱風' };
const WXS = { sun: '☀️', hot: '🔥', rain: '🌧️', typhoon: '🌀' };
function onTurn(k, st) {
  const sc = replay.scene, T = sc.turns;
  $('rTurn').textContent = `${k + 1} / ${T}`; $('rSeek').value = k;
  $('rPeriod').textContent = k >= 8 && k < 18 ? '午餐尖峰' : k >= 32 && k < 42 ? '晚餐尖峰' : '離峰';
  const wx = st.wx || { type: 'sun', zones: [] };
  $('rWx').innerHTML = `${WXI[wx.type]}${wx.zones.length && wx.zones.length < 4 ? `<span class="mu" style="font-size:13px">（${wx.zones.join('、')}）</span>` : ''}`;
  $('rFc').innerHTML = (sc.weather || []).slice(k + 1, k + 7).map(w => `<span>${WXS[w.type]}</span>`).join('');
  const rows = st.p.map((p, i) => ({ i, ...p })).sort((a, b) => b.cash - a.cash);
  $('rScore').innerHTML = '<div class="mu" style="font-size:13px;margin:0 4px 6px">點名字可以跟車</div>' + rows.map(p => `<div class="row ${p.i === RS.ctx.me ? 'me' : ''}" data-i="${p.i}"><span class="dot" style="background:#${TEAM[p.i % TEAM.length].toString(16).padStart(6, '0')}"></span><span>${esc(RS.names[p.i])}</span><span class="mu" style="font-size:12px">${'📦'.repeat(p.bag.length)} ★${p.rating}</span><span class="cash">$${p.cash}</span></div>`).join('');
  $('rScore').querySelectorAll('.row').forEach(d => d.onclick = () => city.focus(+d.dataset.i));
  $('rMine').innerHTML = mineText(k, st);
  const c = castLine(k, st); $('rCastTxt').textContent = c.text; $('rCast').classList.remove('in'); void $('rCast').offsetWidth; $('rCast').classList.add('in');
  if (c.who != null) { RS.castWho = c.who; if (RS.view === 'cast') city.focus(c.who); }
  const lines = [];
  for (const e of st.ev) {
    const n = esc(RS.names[e.who] || '');
    if (e.type === 'take') lines.push(`📦 ${n} 接到第 ${e.id} 單`);
    if (e.type === 'take_lost') lines.push(`💨 ${n} 慢了一步，第 ${e.id} 單被搶走`);
    if (e.type === 'drop') lines.push(e.kind === 'ok' ? `✅ ${n} 送達，賺 $${e.pay}` : e.kind === 'late' ? `⏰ ${n} 晚到，只拿 $${e.pay}` : `❌ ${n} 太晚送到，沒拿到錢`);
    if (e.type === 'slip') lines.push(`💧 ${n} 雨天打滑`);
    if (e.type === 'wind') lines.push(`🌀 ${n} 頂著強風慢慢騎`);
    if (e.type === 'crowd') lines.push(`🚧 ${n} 路口太擠，下回合塞住`);
  }
  if (lines.length) $('rFeed').innerHTML = `<div class="mu" style="font-size:12px">第 ${k + 1} 回合</div>` + lines.map(l => `<div>${l}</div>`).join('') + $('rFeed').innerHTML;
}
function showResult() {
  const res = RS.res, me = RS.ctx.me;
  const rows = res.players.map((p, i) => ({ i, ...p })).sort((a, b) => a.place - b.place);
  $('rrTitle').textContent = RS.ctx.title + '結束' + (me != null ? `：你是第 ${res.players[me].place} 名` : '');
  $('rrList').innerHTML = rows.map(p => `<div><b style="width:28px">${p.place}</b><span class="dot" style="background:#${TEAM[p.i % TEAM.length].toString(16).padStart(6, '0')}"></span><span>${esc(RS.names[p.i])}</span><span style="margin-left:auto;font-weight:900">$${p.score}</span></div>`).join('') +
    (RS.ctx.delta != null ? `<div class="mu">排位分 ${RS.ctx.delta >= 0 ? '+' : ''}${RS.ctx.delta}</div>` : '');
  const er = me != null ? res.players[me] : null;
  $('rrErr').innerHTML = er && (er.errors.length || er.build_error) ? `<h3 style="margin-top:10px">你的程式出了狀況</h3>${er.build_error ? `<div class="badc">戰術載入失敗，改用起始戰術：${esc(er.build_error)}</div>` : ''}${er.errors.slice(0, 8).map(e => `<div class="ex">第 ${e.t + 1} 回合：${esc(e.msg)}</div>`).join('')}` : (me != null ? `<div class="mu" style="margin-top:8px">平均每回合執行 ${er.avg_steps} 步</div>` : '');
  $('rResult').classList.add('on'); renderHome();
}
$('rPlay').onclick = () => { replay.playing = !replay.playing; $('rPlay').textContent = replay.playing ? '暫停' : '播放'; };
const SPEEDS = [[1, '正常速度'], [2, '2 倍速'], [4, '4 倍速'], [0.5, '慢動作']];
$('rSpeed').onclick = () => { RS.sp = ((RS.sp || 0) + 1) % SPEEDS.length; replay.speed = SPEEDS[RS.sp][0]; $('rSpeed').textContent = SPEEDS[RS.sp][1]; };
$('rSeek').oninput = () => { RS.lead = null; replay.seek(+$('rSeek').value); $('rFeed').innerHTML = ''; };
// 鏡頭三種：跟我的車、轉播（跟著主播正在講的那台）、全景
function setView(v) {
  const hasMe = RS.ctx.me != null; if (v === 'me' && !hasMe) v = 'cast'; RS.view = v;
  $('rView').textContent = '鏡頭：' + { me: '跟我的車', cast: '轉播', all: '全景' }[v];
  if (v === 'all') city.overview(); else city.focus(v === 'me' ? RS.ctx.me : (RS.castWho != null ? RS.castWho : 0));
}
$('rView').onclick = () => setView({ me: 'cast', cast: 'all', all: RS.ctx.me != null ? 'me' : 'cast' }[RS.view || 'me']);
$('rLeave').onclick = $('rrClose').onclick = () => { layer('race', false); $('rResult').classList.remove('on'); $('rBrief').classList.remove('on'); city.onFrame = null; city.setPlayers([]); city.setPins([]); city.overview(); city.idle = true; layer('home'); };
$('rrAgain').onclick = () => { $('rResult').classList.remove('on'); replay.seek(0); replay.playing = true; $('rFeed').innerHTML = ''; };
function closeAll() { ['home', 'term', 'tac', 'info'].forEach(k => layer(k, false)); }

// ---------- 其他頁面 ----------
function info(title, html) { $('iTitle').textContent = title; $('iBody').innerHTML = html; layer('info'); }
function openHelp() {
  info('玩法說明', `<div class="doc">${esc(META.rules)}

怎麼玩：
1. 左邊的「外送裝備」是 6 個 Python 函式。打開來寫程式、按「執行測試」，全部通過就能安裝。
2. 「戰術程式」裡的 decide(state, memory) 決定騎士每回合要做什麼，可以用 mods.函式名稱(...) 呼叫你裝好的裝備。
3. 「練習賽」和 5 位電腦騎士比；裝備全裝好、戰術儲存後，就能參加「排位賽」和同學比。
4. 老師開「正式比賽」時，每 6 人一組，前兩名晉級，最後決賽。

裝備等級：測試全過以後，跟參考寫法比執行步數和程式長短，給 S、A、B。等級越高，騎士的裝備越好（油箱、保溫箱、導航）。</div>
<h3 style="margin-top:20px">素材與授權</h3><div class="doc mu" style="font-size:13px">地圖資料 © OpenStreetMap contributors（ODbL），以 GeoData Downloader 下載國北教大周邊範圍。
機車模型：「Generic Scooter」by tonielpro520（Sketchfab，CC BY 4.0）。
安全帽模型：「Motorcycle Helmet」by XQCAD（Sketchfab，CC BY 4.0）。
騎士人物：MakeHuman／MPFB（CC0）。
店面圖：以 Google Gemini 繪製。
3D 引擎：three.js（MIT）；Python 執行環境：Pyodide（MPL 2.0）。</div>`);
}
$('bHelp').onclick = openHelp;
$('bAcct').onclick = () => {
  info('帳號', `<div style="max-width:380px;display:flex;flex-direction:column;gap:10px"><div>${esc(ME.name)}（${esc(ME.login)}）</div>
  <input id="acOld" type="password" placeholder="目前的密碼"><input id="acNew" type="password" placeholder="新密碼（至少 8 碼，英文加數字）">
  <button class="pri" id="acSave">更改密碼</button><div class="msg" id="acMsg"></div><button class="ghost" id="acOut">登出</button></div>`);
  $('acSave').onclick = async () => { try { await api('password', { old: $('acOld').value, pw: $('acNew').value }); $('acMsg').className = 'msg ok'; $('acMsg').textContent = '已更改'; } catch (e) { $('acMsg').className = 'msg'; $('acMsg').textContent = e.message; } };
  $('acOut').onclick = async () => { flushTel(); await api('logout', {}).catch(() => {}); token.set(null); location.reload(); };
};
$('bBoard').onclick = async () => {
  try {
    const r = await api('board');
    info('排行榜', `<div class="list">${r.rows.map((x, i) => `<div class="it" style="${x.id === r.me ? 'outline:1px solid var(--ac)' : ''}"><b style="width:32px">${i + 1}</b><span>${esc(x.name)}</span><span class="pill">${esc(x.grp || '')}</span><span class="mu" style="margin-left:auto">${x.games} 場・第一名 ${x.firsts} 次</span><b style="width:70px;text-align:right">${Math.round(x.rating)}</b></div>`).join('') || '<div class="mu">還沒有人參加排位賽</div>'}</div>`);
  } catch (e) { toast(e.message); }
};
$('bHist').onclick = async () => {
  try {
    const r = await api('pvp/history');
    info('我的比賽紀錄', `<div class="list">${r.rows.map(x => `<div class="it"><span>${new Date(x.done_at).toLocaleString('zh-TW', { hour12: false })}</span><span>第 ${x.result.places[0]} 名・$${x.result.scores[0]}</span><span class="mu">${x.players.slice(1).map(p => esc(p.name)).join('、')}</span><span style="margin-left:auto">${x.delta >= 0 ? '+' : ''}${x.delta}</span><button data-id="${x.id}">重播</button></div>`).join('') || '<div class="mu">還沒有排位賽紀錄</div>'}</div>`);
    $('iBody').querySelectorAll('button[data-id]').forEach(b => b.onclick = async () => {
      const m = await api('pvp/replay?id=' + b.dataset.id);
      const pl = m.players.map(p => p.npc ? { npc: p.npc, name: META.npcs[p.npc].name } : { name: p.name, ...p.spec });
      watch(runLocal(pl, m.seed), pl.map(p => p.name), { me: 0, title: '重播' });
    });
  } catch (e) { toast(e.message); }
};

// 正式比賽：每一場由大家的瀏覽器各自重算（結果一定一樣），照開始時間同步播放
let EV = null, evTimer = null;
$('bEvents').onclick = async () => {
  try {
    const r = await api('events');
    info('正式比賽', r.rows.length ? `<div class="list">${r.rows.map(e => `<div class="it"><b>${esc(e.name)}</b><span class="pill">${e.status === 'done' ? '已結束' : '進行中'}</span><button style="margin-left:auto" data-id="${e.id}">進入</button></div>`).join('')}</div>` : '<div class="mu">老師還沒有開比賽</div>');
    $('iBody').querySelectorAll('button[data-id]').forEach(b => b.onclick = () => openEvent(+b.dataset.id));
  } catch (e) { toast(e.message); }
};
async function openEvent(id) {
  const r = await api('event?id=' + id); EV = r;
  const rounds = {}; r.heats.forEach(h => (rounds[h.round] = rounds[h.round] || []).push(h));
  const t = serverNow();
  info(r.event.name, Object.entries(rounds).map(([k, hs]) => `<h3 style="margin:12px 0 6px">${hs[0].label.split('・')[0]}</h3><div class="list">${hs.map(h => {
    const st = !h.start_at ? '尚未排定' : t < h.start_at ? `${new Date(h.start_at).toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' })} 開始` : t < h.start_at + h.dur ? '比賽中' : '已結束';
    const names = h.players.map(p => esc(p.name)).join('、');
    const res = h.result ? `　晉級：${h.result.advance.map(i => esc(h.players[i].name)).join('、')}` : '';
    return `<div class="it"><b>${esc(h.label)}</b><span class="mu" style="font-size:13px">${names}${res}</span><span class="pill" style="margin-left:auto">${st}</span><button data-k="${h.hkey}" ${h.start_at && t >= h.start_at - 3000 ? '' : 'disabled'}>${st === '比賽中' ? '觀看直播' : '觀看'}</button></div>`;
  }).join('')}</div>`).join(''));
  $('iBody').querySelectorAll('button[data-k]').forEach(b => b.onclick = () => watchHeat(id, b.dataset.k));
  clearTimeout(evTimer); evTimer = setTimeout(() => { if ($('info').classList.contains('on') && $('iTitle').textContent === r.event.name) openEvent(id); }, 15000);
}
async function watchHeat(id, k) {
  try {
    const r = await api(`event/heat?id=${id}&k=${encodeURIComponent(k)}`), h = r.heat;
    const pl = h.players.map(p => p.npc ? { npc: p.npc, name: p.name || META.npcs[p.npc].name } : { name: p.name, ...p.spec });
    toast('比賽計算中…', 1200);
    setTimeout(() => {
      const res = runLocal(pl, h.seed, EV.event.data.opts || {});
      const me = h.players.findIndex(p => p.uid === ME.id);
      const off = Math.max(0, (serverNow() - h.start_at) / 1000);
      watch(res, pl.map(p => p.name), { me: me >= 0 ? me : null, title: h.label, offset: off < h.dur / 1000 ? off : 0 });
    }, 50);
  } catch (e) { toast(e.message); }
}
