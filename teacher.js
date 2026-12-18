import { api, token, serverNow } from './api.js';
import { startPython } from './pyboot.js';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const SLOTS = ['dist', 'pay_rate', 'best_order', 'late_list', 'route', 'zone_heat'];
const SNAME = { dist: '測距儀', pay_rate: '時薪計', best_order: '挑單雷達', late_list: '逾時清單', route: '路線規劃', zone_heat: '熱區分析' };
const TURN_SEC = 1.6, TURNS = 50, MATCH_MS = (TURNS * TURN_SEC + 15) * 1000;
let ME = null, PY = null;
const fmt = t => t ? new Date(t).toLocaleString('zh-TW', { hour12: false, month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
const mins = ms => Math.round((ms || 0) / 60000);

async function start() {
  if (!token.get()) return showLogin();
  try { ME = (await api('me')).user; } catch (e) { token.set(null); return showLogin(); }
  if (ME.must_change) return showLogin(true);
  if (ME.role === 'student') { location.href = '/'; return; }
  $('login').hidden = true; $('app').hidden = false; $('who').textContent = ME.name + (ME.role === 'admin' ? '（系統管理員）' : '');
  $('navAdm').hidden = ME.role !== 'admin';
  loadStudents();
}
function showLogin(pw) { $('login').hidden = false; $('app').hidden = true; $('pwBox').hidden = !pw; }
$('lgBtn').onclick = async () => { try { const r = await api('login', { login: $('lgId').value.trim(), pw: $('lgPw').value }); token.set(r.token); start(); } catch (e) { $('lgMsg').textContent = e.message; } };
$('pwBtn').onclick = async () => { try { await api('password', { pw: $('pwNew').value }); start(); } catch (e) { $('lgMsg').textContent = e.message; } };
$('out').onclick = async () => { await api('logout', {}).catch(() => {}); token.set(null); location.reload(); };
document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x === b));
  ['stu', 'ev', 'imp', 'adm'].forEach(k => $('p_' + k).hidden = k !== b.dataset.p);
  if (b.dataset.p === 'ev') loadEvents(); if (b.dataset.p === 'adm') loadTeachers();
});

// ---------- 學生與成績 ----------
let ROWS = [], SORT = 'login';
async function loadStudents() {
  const r = await api('t/students');
  const by = (arr, k = 'user_id') => Object.fromEntries(arr.map(x => [x[k], x]));
  const tel = by(r.tel), ver = by(r.ver), lo = by(r.lo); const mods = {};
  r.mods.forEach(m => (mods[m.user_id] = mods[m.user_id] || {})[m.slot] = m);
  ROWS = r.users.map(u => {
    const t = tel[u.id] || {}, m = mods[u.id] || {}, l = lo[u.id] || {};
    const pts = SLOTS.reduce((s, k) => s + ({ S: 3, A: 2, B: 1 }[m[k] && m[k].rank] || 0), 0);
    const typed = t.typed || 0, pasted = t.pasted || 0;
    return { ...u, m, pts, ms: t.ms || 0, typed, pasted, pe: t.pe || 0, tests: t.tests || 0, paste: typed + pasted ? Math.round(pasted / (typed + pasted) * 100) : 0,
      vers: (ver[u.id] || {}).n || 0, ready: l.ready, rating: l.rating, games: l.games || 0, firsts: l.firsts || 0 };
  });
  renderStudents();
}
function renderStudents() {
  const q = $('stuQ').value.trim();
  const rows = ROWS.filter(r => !q || r.login.includes(q) || (r.name || '').includes(q)).sort((a, b) => (typeof a[SORT] === 'number' ? (b[SORT] || 0) - (a[SORT] || 0) : String(a[SORT] || '').localeCompare(String(b[SORT] || ''))));
  $('stuSum').textContent = `共 ${ROWS.length} 人，${ROWS.filter(r => r.ready).length} 人已上場`;
  const H = [['login', '學號'], ['name', '姓名'], ['grp', '組別'], ...SLOTS.map(s => [s, SNAME[s]]), ['pts', '裝備分'], ['ms', '專心分鐘'], ['tests', '測試次數'], ['paste', '貼上比例'], ['vers', '版本數'], ['rating', '排位分'], ['games', '場數'], ['last_seen', '最後上線'], ['', '']];
  $('stuT').innerHTML = '<tr>' + H.map(([k, n]) => `<th data-k="${k}">${n}</th>`).join('') + '</tr>' + rows.map(r => `<tr>
    <td>${esc(r.login)}</td><td><a href="#" data-id="${r.id}" style="color:var(--tx)">${esc(r.name)}</a>${r.active ? '' : ' <span class="mu">停用</span>'}</td><td>${esc(r.grp)}</td>
    ${SLOTS.map(s => `<td>${r.m[s] ? `<span class="rk ${r.m[s].rank}">${r.m[s].rank}</span>` : '<span class="mu">—</span>'}</td>`).join('')}
    <td>${r.pts}</td><td>${mins(r.ms)}</td><td>${r.tests}</td><td class="${r.paste > 60 ? 'warn' : ''}">${r.paste}%</td><td>${r.vers}</td><td>${r.rating != null ? Math.round(r.rating) : '—'}${r.ready ? '' : ' <span class="mu">未上場</span>'}</td><td>${r.games}</td><td class="mu">${fmt(r.last_seen)}</td>
    <td><button data-reset="${r.id}">重設密碼</button></td></tr>`).join('');
  $('stuT').querySelectorAll('th').forEach(th => th.onclick = () => { if (th.dataset.k) { SORT = th.dataset.k; renderStudents(); } });
  $('stuT').querySelectorAll('a[data-id]').forEach(a => a.onclick = e => { e.preventDefault(); showStudent(+a.dataset.id); });
  $('stuT').querySelectorAll('button[data-reset]').forEach(b => b.onclick = async () => { if (!confirm('把這位學生的密碼重設成學號？')) return; await api('t/resetpw', { id: +b.dataset.reset }); alert('已重設，學生下次用學號登入後要改密碼。'); });
}
$('stuQ').oninput = renderStudents; $('reload').onclick = loadStudents;
async function showStudent(id) {
  const r = await api('t/student?id=' + id), u = r.user;
  const bySlot = {}; r.versions.forEach(v => (bySlot[v.slot] = bySlot[v.slot] || []).push(v));
  const telBy = {}; r.telemetry.forEach(t => { const x = telBy[t.slot] = telBy[t.slot] || { ms: 0, typed: 0, pasted: 0 }; x.ms += t.active_ms; x.typed += t.typed; x.pasted += t.pasted; });
  $('stuD').hidden = false;
  $('stuD').innerHTML = `<div class="row"><b>${esc(u.name)}（${esc(u.login)}）</b><span class="mu">最後上線 ${fmt(u.last_seen)}</span><div style="flex:1"></div><button id="dClose">收起</button></div>` +
    [...SLOTS, 'tactic'].map(s => { const vs = bySlot[s] || [], t = telBy[s] || { ms: 0, typed: 0, pasted: 0 };
      return `<h3 style="margin:14px 0 4px">${s === 'tactic' ? '戰術程式' : SNAME[s]}　<span class="mu" style="font-size:13px;font-weight:400">${vs.length} 個版本・專心 ${mins(t.ms)} 分鐘・打字 ${t.typed} 字・貼上 ${t.pasted} 字</span></h3>` +
        (vs.length ? `<select data-s="${s}">${vs.map((v, i) => `<option value="${i}" ${i === vs.length - 1 ? 'selected' : ''}>${fmt(v.created_at)}　${v.kind === 'install' ? '安裝' : '測試'}　${v.total ? v.passed + '/' + v.total : ''}　${v.rank || ''}</option>`).join('')}</select><pre data-p="${s}">${esc(vs[vs.length - 1].src)}</pre>` : '<div class="mu">還沒有紀錄</div>'); }).join('');
  $('stuD').querySelectorAll('select[data-s]').forEach(sel => sel.onchange = () => { const vs = bySlot[sel.dataset.s]; $('stuD').querySelector(`pre[data-p="${sel.dataset.s}"]`).textContent = vs[+sel.value].src; });
  $('dClose').onclick = () => $('stuD').hidden = true; $('stuD').scrollIntoView({ behavior: 'smooth' });
}
$('csv').onclick = () => {
  const H = ['學號', '姓名', '組別', ...SLOTS.map(s => SNAME[s]), '裝備分(滿分18)', '專心分鐘', '測試次數', '打字字數', '貼上字數', '貼上比例%', '版本數', '排位分', '排位場數', '第一名次數'];
  const L = ROWS.map(r => [r.login, r.name, r.grp, ...SLOTS.map(s => r.m[s] ? r.m[s].rank : ''), r.pts, mins(r.ms), r.tests, r.typed, r.pasted, r.paste, r.vers, r.rating != null ? Math.round(r.rating) : '', r.games, r.firsts]);
  const csv = '\ufeff' + [H, ...L].map(a => a.map(x => `"${String(x ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = 'Python外送大戰_成績.csv'; a.click();
};

// ---------- 匯入 ----------
$('impBtn').onclick = async () => {
  const rows = $('impT').value.split('\n').map(l => l.trim()).filter(Boolean).map(l => { const p = l.split(/[\t,，\s]+/); return { login: p[0], name: p[1] || p[0], grp: p[2] || '' }; });
  try { const r = await api('t/import', { rows }); $('impMsg').className = 'msg ok'; $('impMsg').textContent = `匯入 ${r.n} 位`; loadStudents(); } catch (e) { $('impMsg').className = 'msg'; $('impMsg').textContent = e.message; }
};

// ---------- 老師帳號 ----------
async function loadTeachers() {
  const r = await api('a/teachers');
  $('tT').innerHTML = '<tr><th>帳號</th><th>姓名</th><th>身分</th><th>最後上線</th><th></th></tr>' + r.rows.map(t => `<tr><td>${esc(t.login)}</td><td>${esc(t.name)}</td><td>${t.role === 'admin' ? '系統管理員' : '老師'}</td><td class="mu">${fmt(t.last_seen)}</td><td>${t.role === 'teacher' ? `<button data-id="${t.id}" data-a="${t.active ? 0 : 1}">${t.active ? '停用' : '啟用'}</button>` : ''}</td></tr>`).join('');
  $('tT').querySelectorAll('button[data-id]').forEach(b => b.onclick = async () => { await api('a/teacher/active', { id: +b.dataset.id, active: +b.dataset.a }); loadTeachers(); });
}
$('tAdd').onclick = async () => { try { await api('a/teacher', { login: $('tLogin').value.trim(), name: $('tName').value.trim() }); $('tMsg').className = 'msg ok'; $('tMsg').textContent = '已新增，初始密碼和帳號相同'; loadTeachers(); } catch (e) { $('tMsg').className = 'msg'; $('tMsg').textContent = e.message; } };

// ---------- 正式比賽 ----------
let EVR = null;
async function loadEvents() {
  const r = await api('t/events');
  $('evSel').innerHTML = r.rows.map(e => `<option value="${e.id}">${esc(e.name)}（${fmt(e.created_at)}）</option>`).join('');
}
// 估算總共幾輪，用上課時間算出每輪之間的準備時間
function plan(n, size, adv, classMin) {
  let rounds = 0, k = n; while (k > size) { k = Math.ceil(k / size) * adv; rounds++; } rounds++;
  const usable = classMin * 60000 - 10 * 60000;
  const prep = Math.max(60000, Math.min(15 * 60000, (usable - rounds * MATCH_MS) / rounds));
  return { rounds, prep };
}
function groups(players, size) {                                 // 依排位分蛇形分組，讓每組實力平均
  const g = Math.ceil(players.length / size), out = Array.from({ length: g }, () => []);
  [...players].sort((a, b) => (b.rating || 0) - (a.rating || 0)).forEach((p, i) => { const r = Math.floor(i / g), c = r % 2 ? g - 1 - (i % g) : i % g; out[c].push(p); });
  return out;
}
const ROUND_NAME = (r, last) => last ? '決賽' : `第 ${r} 輪`;
async function makeRound(eid, data, players, round, startAt) {
  const gs = groups(players, data.size), last = gs.length === 1;
  const rows = gs.map((g, i) => ({ hkey: `r${round}h${i + 1}`, label: last ? '決賽' : `${ROUND_NAME(round)}・第 ${i + 1} 組`, round, players: g.map(p => ({ uid: p.uid, ver: p.ver, name: p.name, rating: p.rating })), seed: 1 + Math.floor(Math.random() * 99999), start_at: startAt, dur: MATCH_MS }));
  await api('t/heats', { event: eid, rows });
}
$('evNew').onclick = async () => {
  try {
    const ready = (await api('t/ready')).rows;
    if (ready.length < 2) { $('evMsg').textContent = '至少要 2 位學生已上場'; return; }
    const data = { opts: { weather: $('evWx').value }, size: Math.max(3, Math.min(8, +$('evSize').value || 6)), adv: Math.max(1, Math.min(3, +$('evAdv').value || 2)), classMin: +$('evMin').value || 120 };
    const pl = plan(ready.length, data.size, data.adv, data.classMin); data.prep = pl.prep; data.rounds = pl.rounds;
    const r = await api('t/event', { name: $('evName').value || '外送大賽', data });
    await api('t/event', { id: r.id, name: $('evName').value || '外送大賽', status: 'live', data });
    await makeRound(r.id, data, ready.map(x => ({ uid: x.id, ver: x.ver, name: x.name, rating: x.rating })), 1, serverNow() + pl.prep);
    $('evMsg').className = 'msg ok'; $('evMsg').textContent = `已建立：${ready.length} 人，預計 ${pl.rounds} 輪，每輪前準備 ${Math.round(pl.prep / 60000)} 分鐘`;
    await loadEvents(); $('evSel').value = r.id; openEvent(r.id);
  } catch (e) { $('evMsg').className = 'msg'; $('evMsg').textContent = e.message; }
};
$('evOpen').onclick = () => openEvent(+$('evSel').value);
async function openEvent(id) {
  const r = EVR = await api('event?id=' + id), t = serverNow();
  const rounds = {}; r.heats.forEach(h => (rounds[h.round] = rounds[h.round] || []).push(h));
  const keys = Object.keys(rounds).map(Number).sort((a, b) => a - b), lastR = keys[keys.length - 1];
  const cur = rounds[lastR] || [], allDone = cur.length && cur.every(h => h.result);
  $('evBox').innerHTML = `<div class="row"><b>${esc(r.event.name)}</b><span class="mu">每組 ${r.event.data.size} 人、晉級 ${r.event.data.adv} 人・每輪準備 ${Math.round((r.event.data.prep || 0) / 60000)} 分鐘・狀態 ${r.event.status === 'done' ? '已結束' : '進行中'}</span><div style="flex:1"></div><button id="evDel">刪除這場比賽</button></div>` +
    keys.map(k => `<h3 style="margin:14px 0 4px">${rounds[k][0].label.split('・')[0]}　<span class="mu" style="font-size:13px;font-weight:400">開始時間 ${fmt(rounds[k][0].start_at)}</span></h3>` + rounds[k].map(h => `<div class="heat"><div class="row"><b>${esc(h.label)}</b><span class="mu">${h.players.map(p => esc(p.name)).join('、')}</span><div style="flex:1"></div>
      ${h.result ? `<span>名次：${h.result.places.map((pl, i) => [pl, i]).sort((a, b) => a[0] - b[0]).map(([pl, i]) => `${pl}. ${esc(h.players[i].name)} $${h.result.scores[i]}`).join('　')}</span>` : '<span class="mu">尚未計算</span>'}
      <a href="/?watch=${r.event.id}:${h.hkey}" target="_blank" style="color:var(--ac)">投影這一場</a></div></div>`).join('')).join('') +
    `<div class="row" style="margin-top:12px">
      <button id="evNow">${cur.length ? '這一輪改成 30 秒後開始' : ''}</button>
      <button class="pri" id="evCalc" ${cur.length && !allDone ? '' : 'disabled'}>計算這一輪的結果</button>
      <button class="pri" id="evNext" ${allDone && cur.length > 1 ? '' : 'disabled'}>排下一輪</button>
      <button id="evEnd" ${allDone && cur.length === 1 && r.event.status !== 'done' ? '' : 'disabled'}>宣布比賽結束</button>
      <span class="msg" id="evMsg2"></span></div><div class="mu" style="font-size:13px;margin-top:6px">每一場會在開始時間在大家的畫面同步播放。開始前先按「計算這一輪的結果」；學生要等那一場播完才看得到名次。</div>`;
  $('evDel').onclick = async () => { if (!confirm('確定刪除這場比賽？')) return; await api('t/event/delete', { id }); $('evBox').innerHTML = ''; loadEvents(); };
  $('evNow').onclick = async () => { await api('t/heats', { event: id, rows: cur.map(h => ({ ...h, start_at: serverNow() + 30000, result: null })) }); openEvent(id); };
  $('evCalc').onclick = () => calcRound(id, cur);
  $('evNext').onclick = async () => {
    const adv = []; cur.forEach(h => h.result.advance.forEach(i => adv.push(h.players[i])));
    await makeRound(id, r.event.data, adv, lastR + 1, serverNow() + (r.event.data.prep || 180000)); openEvent(id);
  };
  $('evEnd').onclick = async () => { await api('t/event', { id, name: r.event.name, status: 'done', data: r.event.data }); openEvent(id); };
}
async function calcRound(id, heats) {
  $('evMsg2').className = 'msg ok'; $('evMsg2').textContent = '準備 Python…';
  if (!PY) { const mapText = await (await fetch('./assets/map.json')).text(); PY = await startPython(mapText); }
  const rows = [];
  for (const h0 of heats) {
    $('evMsg2').textContent = `計算 ${h0.label}…`; await new Promise(r => setTimeout(r, 30));
    const h = (await api(`event/heat?id=${id}&k=${h0.hkey}`)).heat;
    const pl = h.players.map(p => p.spec ? { name: p.name, ...p.spec } : { npc: p.npc, name: p.name });
    const res = PY.call('run_match', JSON.stringify(pl), h.seed, JSON.stringify(EVR.event.data.opts || {}));
    const places = res.players.map(p => p.place), scores = res.players.map(p => p.score);
    const advance = places.map((p, i) => [p, i]).sort((a, b) => a[0] - b[0]).slice(0, heats.length === 1 ? places.length : EVR.event.data.adv).map(x => x[1]);
    rows.push({ ...h0, result: { places, scores, advance } });
  }
  await api('t/heats', { event: id, rows });
  $('evMsg2').textContent = '完成'; openEvent(id);
}
start();
