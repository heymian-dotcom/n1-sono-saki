import { dayOf, plusDays, dayDiff, hash, uid } from './dom.js';
import { next, interval, recall } from './fsrs.js';
// 学习记录。先写本机，再同步到你的私有数据库（data/users/<你的 id>/，别人读不到）。
//
// 卡片状态是一个数组：[st, S, D, due, last, reps, lapses, u]
//   st 1 学习中（今天答错过） 2 复习中 8 已掌握（不再出现） 9 搁置
//   due / last 毫秒；u 修改时间，多台设备合并时以新的为准
// 每天的计数按「这次打开」分开记（dev），合计时相加，所以多开几个页面也不会互相覆盖。

const KEY = 'n1-after.v1';
export const DEFAULTS = {
  newPerDay: 12, cap: 150, keep: 0.9, level: 'mix', input: 'type', def: 'zh', auto: false, voice: 'auto', rate: 1,
  furi: false, vert: false, decks: { wago: 2, kango: 2, katakana: 1, kanyou: 2, yoji: 1, keiyou: 2, onoma: 1, doukei: 2, nandoku: 1, bunpou: 2, own: 3 }, depth: 'max', u: 0, wipeAt: 0,
};
export const store = { prefs: structuredClone(DEFAULTS), cards: {}, log: {}, own: {}, notes: {}, pend: { own: {}, notes: {} }, gone: { own: {}, notes: {} }, seen: {}, base: {}, joined: 0, who: '', dev: uid(), sync: 'wait', why: '', lsBad: false };
const LISTS = ['own', 'notes'];

const subs = new Set();
export const onChange = f => { subs.add(f); return () => subs.delete(f); };
const emit = k => subs.forEach(f => f(k));
const mergePrefs = p => ({ ...structuredClone(DEFAULTS), ...p, decks: { ...DEFAULTS.decks, ...p?.decks } });

// —— 合并：来自云端、别的标签页或本机存档的任何一份记录，都走这里 ——
function takePrefs(p) {
  const wipeAt = Math.max(store.prefs.wipeAt || 0, p?.wipeAt || 0); let hit = false;
  if ((p?.u || 0) > (store.prefs.u || 0)) { store.prefs = mergePrefs(p); hit = true; }
  if (wipeAt > (takePrefs.at || 0)) { takePrefs.at = wipeAt; for (const [id, a] of Object.entries(store.cards)) if (a[7] < wipeAt) { delete store.cards[id]; hit = true; } }
  store.prefs.wipeAt = wipeAt; return hit;
}
/** first：第一次拿到云端内容。这次打开后抢在它前面评过分的卡，若云端其实更靠后，就取复习次数多的一方 */
function takeCard(id, a, first) {
  if (!Array.isArray(a) || a.length < 8 || a[7] < store.prefs.wipeAt) return false;
  const m = store.cards[id];
  const win = !m || (first && id in store.base && a[7] > store.base[id] ? a[5] >= m[5] : a[7] > m[7]);
  if (win) store.cards[id] = [...a]; return win;
}
function takeLog(day, dev, x) {
  const m = store.log[day]?.[dev]; if (m && (x.v || 0) <= (m.v || 0)) return false;
  (store.log[day] ||= {})[dev] = structuredClone(x); return true;
}
const acked = new Set(); // 本页已经传上去的改动，别的副本里还挂着的「待传」不再理会
function absorb(v) {
  const j = v.joined || 0; // 别的标签页已经接上了同步：清空的时刻以它的为准，别拿旧的去作废刚取回来的进度
  if (j > store.joined) { store.joined = j; store.prefs.wipeAt = takePrefs.at = v.prefs?.wipeAt || 0; store.seen = {}; }
  let hit = takePrefs(j < store.joined ? { ...v.prefs, wipeAt: 0 } : v.prefs);
  for (const [id, a] of Object.entries(v.cards || {})) hit = takeCard(id, a) || hit;
  for (const [day, devs] of Object.entries(v.log || {})) for (const [dev, x] of Object.entries(devs)) hit = takeLog(day, dev, x) || hit;
  for (const [id, u] of Object.entries(v.base || {})) if (!live) store.base[id] ??= u;
  for (const [id, u] of Object.entries(v.seen || {})) if (u > (store.seen[id] ?? -1)) store.seen[id] = u;
  for (const l of LISTS) for (const [id, t] of Object.entries(v.gone?.[l] || {})) if (t > (store.gone[l][id] || 0)) store.gone[l][id] = t;
  for (const l of LISTS) {
    const box = store[l], pend = store.pend[l], theirs = v[l] || {}, tp = v.pend?.[l] || {};
    for (const [id, x] of Object.entries(theirs)) if (pend[id] !== 'del' && !acked.has(l + id + 'del') && (x.u || 0) > (box[id]?.u || 0) && (!live || tp[id])) { box[id] = x; if (tp[id]) pend[id] = tp[id]; hit = true; }
    for (const [id, what] of Object.entries(tp)) if (what === 'del' && pend[id] !== 'set' && !acked.has(l + id + 'del')) { if (box[id]) { delete box[id]; hit = true; } pend[id] = 'del'; }
    for (const [id, t] of Object.entries(store.gone[l])) if (box[id] && (box[id].u || 0) <= t) { delete box[id]; pend[id] = 'del'; hit = true; }
  }
  return hit;
}

// —— 本机 ——
let loaded = false, lsTimer;
const read = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
export function saveLocal(now) {
  if (!loaded) return; clearTimeout(lsTimer);
  const go = () => { const v = read(KEY); if (v && (v.who || '') === store.who) absorb(v); write(); };
  now ? go() : lsTimer = setTimeout(go, 400);
}
function write() {
  const { prefs, cards, log, own, notes, pend, gone, seen, base, joined, who } = store;
  try { localStorage.setItem(KEY, JSON.stringify({ prefs, cards, log, own, notes, pend, gone, seen, base, joined, who })); store.lsBad = false; }
  catch { if (!store.lsBad) { store.lsBad = true; emit('sync'); } }
}
export function loadLocal() {
  const v = read(KEY); if (v) { store.who = v.who || ''; absorb(v); }
  try { store.dev = v && sessionStorage.getItem('n1-dev') || store.dev; sessionStorage.setItem('n1-dev', store.dev); } catch { /* 用临时的 */ }
  loaded = true;
}
addEventListener('storage', e => { if (e.key !== KEY || !loaded || !e.newValue) return; const v = read(KEY); if (v && (v.who || '') === store.who && absorb(v)) emit('data'); });
/** 同一个浏览器换了账号：各存各的，不混在一起 */
function signIn(id) {
  if (store.who && store.who !== id) {
    saveLocal(true); try { localStorage.setItem(KEY + '.' + store.who, localStorage.getItem(KEY)); localStorage.removeItem(KEY); } catch { /* 忽略 */ }
    Object.assign(store, { prefs: structuredClone(DEFAULTS), cards: {}, log: {}, own: {}, notes: {}, pend: { own: {}, notes: {} }, gone: { own: {}, notes: {} }, seen: {}, base: {}, dev: uid() }); takePrefs.at = 0;
    const v = read(KEY + '.' + id); if (v) absorb(v); emit('data');
  }
  store.who = id; saveLocal();
}
/** 新设备第一次打开：云端的进度还没取回来，先别排新词 */
export const waiting = () => store.sync === 'wait' && !Object.keys(store.cards).length;

// —— 数据库 ——
let db = null, root = '', live = false, dead = false, retryAt = 0, need = false, use = null, slow, offs = [];
let remote = new Set(), early = {};
const dirty = new Map(), busy = new Set(), again = new Set();
const shard = id => 'srs-' + hash(id) % 16;
const month = day => 'log-' + day.slice(0, 7);
export const setSync = (s, why = '') => { if (store.sync !== s || store.why !== why) { store.sync = s; store.why = why; emit('sync'); } };
const waitingItems = () => LISTS.some(l => Object.values(store.pend[l]).some(w => w !== 'big'));
const settle = () => { if (live && !dead) setSync(dirty.size || busy.size || waitingItems() ? 'busy' : 'ok'); };

export async function connect(u) {
  use = u; need = false; clearTimeout(slow);
  slow = setTimeout(() => { if (!live) { setSync('local', '暂时连不上云端，先存在这台设备上，连上后自动补传'); need = true; } }, 10000);
  const [d, user] = await Promise.all([use('db'), use('user')]);
  const id = user && await user.id().catch(() => null);
  if (!d || !id) { clearTimeout(slow); need = !!window.claude; setSync('local'); return; }
  db = d; root = `data/users/${id}`; signIn(id); subscribe();
}
function subscribe() {
  offs.forEach(f => f()); need = false;
  const lost = e => {
    clearTimeout(slow); live = false; const c = e?.code;
    if (['revoked', 'not_granted', 'invalid_argument', 'capability_disabled', 'capability_removed'].includes(c)) { dead = true; setSync('local', c === 'revoked' ? '云端连接断开，刷新页面可重连' : '云端在这里用不了，记录存在这台设备上'); }
    else { need = true; setSync('local', '云端暂时连不上，先存在这台设备上，连上后自动补传'); }
  };
  offs = [db.collection(root).onSnapshot(onMain, lost), ...LISTS.map(l => db.collection(`${root}/lists/${l}`).onSnapshot(s => onList(l, s), lost))];
}
const reconnect = () => { if (dead || !use || !need) return; if (db && root) subscribe(); else connect(use); };
setInterval(() => { if (!document.hidden) reconnect(); }, 30000);

function onMain(s) {
  const sure = !s.metadata.fromCache, firm = sure && !s.metadata.hasPendingWrites, first = sure && !live && !dead, at = {};
  let hit = false;
  for (const d of s.docs) at[d.id] = d.data() || {};
  if (at.prefs) hit = takePrefs(first && Object.keys(early).length ? { ...at.prefs, ...early, decks: { ...at.prefs.decks, ...early.decks }, u: Date.now() } : at.prefs) || hit;
  for (const [doc, v] of Object.entries(at)) {
    if (doc.startsWith('srs-')) for (const [id, a] of Object.entries(v.c || {})) hit = takeCard(id, a, first) || hit;
    else if (doc.startsWith('log-')) for (const [day, devs] of Object.entries(v.d || {})) for (const [dev, x] of Object.entries(devs)) hit = takeLog(day, dev, x) || hit;
  }
  if (firm) remote = new Set(s.docs.filter(d => !d.metadata?.hasPendingWrites).map(d => d.id));
  if (first) { clearTimeout(slow); live = true; reconcile(at); store.base = {}; early = {}; settle(); flushSoon(0); hit = true; }
  if (hit) { saveLocal(); emit('data'); }
}
/** 第一次拿到云端的确切内容后，把本机更新的部分补传上去 */
function reconcile(at) {
  for (const [id, a] of Object.entries(store.cards)) if (a[7] > (at[shard(id)]?.c?.[id]?.[7] ?? -1)) mark(shard(id), id);
  for (const [day, devs] of Object.entries(store.log)) for (const [dev, x] of Object.entries(devs)) if ((x.v || 0) > (at[month(day)]?.d?.[day]?.[dev]?.v ?? -1)) mark(month(day), day + '|' + dev);
  if (store.prefs.u > (at.prefs?.u || 0)) mark('prefs', 'all');
}
const ready = {};
function onList(list, s) {
  if (s.metadata.fromCache) return;
  const seen = new Set(), box = store[list], pend = store.pend[list]; let hit = false;
  for (const d of s.docs) {
    seen.add(d.id); if (pend[d.id] === 'del') continue;
    const v = d.data(); if ((v.u || 0) > (box[d.id]?.u || 0)) { box[d.id] = structuredClone(v); hit = true; }
  }
  for (const id of Object.keys(box)) if (!seen.has(id) && !pend[id]) { delete box[id]; hit = true; }
  if (hit) { saveLocal(); emit('data'); }
  if (!ready[list]) { ready[list] = true; pushPend(); }
}

function mark(doc, key) { if (!dirty.has(doc)) dirty.set(doc, new Set()); dirty.get(doc).add(key); }
let flushTimer;
function flushSoon(ms = 1200) { wrote(); if (!live) return; settle(); clearTimeout(flushTimer); flushTimer = setTimeout(() => [...dirty.keys()].forEach(flush), ms); }
export function flushNow() { saveLocal(true); if (live) { [...dirty.keys()].forEach(flush); pushPend(); } }

/** keys 为空时写出整份文档 */
function body(doc, keys) {
  if (doc === 'prefs') return structuredClone(store.prefs);
  if (doc.startsWith('srs-')) { const c = {}; for (const id of keys || Object.keys(store.cards)) if (shard(id) === doc && store.cards[id]) c[id] = store.cards[id]; return { c }; }
  const d = {}, all = keys ? [...keys].map(k => k.split('|')) : Object.entries(store.log).filter(([day]) => month(day) === doc).flatMap(([day, devs]) => Object.keys(devs).map(dev => [day, dev]));
  for (const [day, dev] of all) if (store.log[day]?.[dev]) (d[day] ||= {})[dev] = store.log[day][dev];
  return { d };
}
async function flush(doc) {
  if (busy.has(doc)) { again.add(doc); return; }
  const keys = dirty.get(doc); if (!keys?.size || !live || Date.now() < retryAt) return;
  dirty.delete(doc); busy.add(doc);
  const ref = db.doc(`${root}/${doc}`), whole = doc === 'prefs' || keys.has('*');
  try {
    if (whole) await ref.set(body(doc));
    else {
      // 只有确认过「存在」才 update；说不准就先读一次，免得整份覆盖别的设备刚写的内容
      let has = remote.has(doc) || (await ref.get()).exists;
      if (has) try { await ref.update(body(doc, keys)); } catch (e) { if (e?.code !== 'invalid_argument' || (await ref.get()).exists) throw e; has = false; }
      if (!has) await ref.set(body(doc));
    }
    remote.add(doc);
  } catch (e) { keys.forEach(k => mark(doc, k)); failed(e); }
  finally { busy.delete(doc); if (again.delete(doc) && Date.now() >= retryAt) flush(doc); else if (Date.now() >= retryAt) settle(); }
}
function failed(e) {
  const c = e?.code, stop = { quota_exceeded: '云端空间满了，记录先留在这台设备上', invalid_argument: '没有写入云端的权限，记录只存在这台设备上', revoked: '云端连接断开，刷新页面可重连', not_granted: '云端连接断开，刷新页面可重连' }[c];
  if (stop) { live = false; dead = true; setSync('local', stop); return; }
  retryAt = Date.now() + 8000; setSync('retry', '云端没有应答，稍后自动再试');
  clearTimeout(failed.t); failed.t = setTimeout(() => { retryAt = 0; flushSoon(0); pushPend(); }, 8000 + Math.random() * 3000);
}

// —— 自建词卡、写作记录：一条一个文档，排队一条条传 ——
const MAX = 240000;
function put(list, id, v) { store[list][id] = { ...v, u: Math.max(Date.now(), (store[list][id]?.u || 0) + 1, (store.gone[list][id] || 0) + 1) }; store.pend[list][id] = new Blob([JSON.stringify(v)]).size > MAX ? 'big' : 'set'; acked.delete(list + id + 'del'); return store.pend[list][id] !== 'big'; }
/** 返回 false 表示太长，只留在本机 */
export function saveItem(list, id, v) { const ok = put(list, id, v); saveLocal(); pushPend(); wrote(); emit('data'); return ok; }
export function saveItems(list, all) { for (const [id, v] of all) put(list, id, v); saveLocal(); pushPend(); wrote(); emit('data'); }
export function dropItem(list, id) { store.gone[list][id] = Math.max(Date.now(), (store[list][id]?.u || 0) + 1); delete store[list][id]; store.pend[list][id] = 'del'; saveLocal(); pushPend(); wrote(); emit('data'); }
let pushing = false;
async function pushPend() {
  if (pushing || !live) return; pushing = true;
  try {
    for (const list of LISTS) if (ready[list]) for (let id; live && (id = Object.keys(store.pend[list]).find(i => store.pend[list][i] !== 'big'));) {
      const what = store.pend[list][id], u = store[list][id]?.u, ref = db.doc(`${root}/lists/${list}/${id}`); settle();
      try { what === 'del' ? await ref.delete() : await ref.set(structuredClone(store[list][id])); }
      catch (e) { if (e?.code === 'invalid_argument' && what === 'set' && JSON.stringify(store[list][id]).length > 60000) { store.pend[list][id] = 'big'; continue; } failed(e); return; }
      if (store.pend[list][id] === what && store[list][id]?.u === u) { delete store.pend[list][id]; if (what === 'del') acked.add(list + id + 'del'); }
    }
    saveLocal();
  } finally { pushing = false; if (Date.now() >= retryAt) settle(); }
}

// —— 整份交换：网页版的 GitHub 同步用（见 sync.js）——
let wrote = () => {};
/** 本机每次有改动时通知 */
export const onWrite = f => { wrote = f; };
export const copy = () => { const { prefs, cards, log, own, notes, gone } = store; return structuredClone({ prefs: { ...prefs, voice: 'auto' }, cards, log, own, notes, gone }); }; // 用哪种声音各台设备自己定，不同步
/** t 之后的改动 */
export function recent(t) {
  const c = copy(), f = (o, ok) => Object.fromEntries(Object.entries(o).filter(([k, x]) => ok(x, k))), later = x => (x.u || 0) >= t;
  return { prefs: c.prefs, cards: f(c.cards, (a, id) => a[7] > (store.seen[id] ?? -1)), own: f(c.own, later), notes: f(c.notes, later),
    log: Object.fromEntries(Object.entries(c.log).map(([day, devs]) => [day, f(devs, x => (x.v || 0) >= t)]).filter(([, devs]) => Object.keys(devs).length)), gone: { own: f(c.gone.own, x => x >= t), notes: f(c.gone.notes, x => x >= t) } };
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** 刚接上一份记录（all 是里面已有的内容）。谁都不该因为接上而丢进度：
 *  本机以前清空过，不传给别人；对方以前清空过，也不作废本机的进度。设置以对方为准，对方没动过的项目才用本机的 */
export function joining(all) {
  const wipe = Math.max(0, ...all.map(v => v.prefs.wipeAt || 0)), p = all.map(v => v.prefs).filter(x => x.u).sort((a, b) => b.u - a.u)[0], m = store.prefs;
  for (const a of Object.values(store.cards)) if (a[7] <= wipe) a[7] = wipe + 1;
  const pick = (c, mine, d) => Object.fromEntries(Object.keys(d).map(k => [k, same(c[k] ?? d[k], d[k]) ? mine[k] : c[k]]));
  if (p) store.prefs = mergePrefs({ ...pick(p, m, DEFAULTS), decks: pick(p.decks || {}, m.decks, DEFAULTS.decks), voice: m.voice, u: Math.max(Date.now(), p.u + 1) });
  store.prefs.wipeAt = takePrefs.at = 0; store.seen = {}; store.joined = Math.max(Date.now(), store.joined + 1); write();
}
/** 另一个标签页刚接上或断开：清空的时刻以存档里的为准 */
export function rejoin() { const v = read(KEY); store.prefs.wipeAt = takePrefs.at = v?.prefs?.wipeAt || 0; if (v) { store.seen = v.seen || {}; absorb(v); } emit('data'); }

// 别处来的内容先过一遍：形状不对的丢掉，时间在明天以后的不认，免得一处坏数据弄坏整个页面
const bag = x => !!x && typeof x === 'object' && !Array.isArray(x), num = n => typeof n === 'number' && Number.isFinite(n), when = n => num(n) && n >= 0 && n < Date.now() + 86400000;
const each = (x, f) => { const o = {}; if (bag(x)) for (const [k, v] of Object.entries(x)) if (!(k in Object.prototype) && k.length < 100) { const y = f(v, k); if (y !== undefined) o[k] = y; } return o; };
const str = s => typeof s === 'string' ? s : '', list = (a, f) => Array.isArray(a) ? a.map(f).filter(x => x !== undefined) : [];
const texts = a => list(a, s => typeof s === 'string' ? s : undefined), rows = (a, blank = {}) => list(a, x => bag(x) ? { ...blank, ...each(x, v => typeof v === 'object' ? undefined : String(v)) } : undefined);
/** 结构不固定的内容：只留普通的值，层数有限 */
const deep = (x, n = 6) => typeof x === 'string' || num(x) || typeof x === 'boolean' ? x : !n ? undefined : Array.isArray(x) ? list(x, y => deep(y, n - 1)) : bag(x) ? each(x, y => deep(y, n - 1)) : undefined;
const kept = (x, o) => Object.fromEntries(Object.entries(o).filter(([k]) => k in x)); // 原来没有的栏位不添
const EDIT = { from: '', to: '', kind: '', type: '', why: '' }, WORD = { w: '', r: '', zh: '' };
export function tidy(v) {
  const stamp = x => bag(x) && when(x.u || 0);
  const p = each(v.prefs, (x, k) => k in DEFAULTS && k !== 'decks' && typeof x === typeof DEFAULTS[k] ? x : undefined);
  for (const k of ['u', 'wipeAt']) if (!when(p[k])) p[k] = 0;
  return {
    prefs: { ...p, decks: each(v.prefs?.decks, (x, k) => k in DEFAULTS.decks && num(x) ? x : undefined) },
    cards: each(v.cards, a => Array.isArray(a) && a.length === 8 && a.every(num) && when(a[7]) ? a : undefined),
    log: each(v.log, (devs, day) => /^\d{4}-\d\d-\d\d$/.test(day) && bag(devs) ? each(devs, x => bag(x) && when(x.v || 0) ? each(x, y => num(y) ? y : bag(y) ? each(y, a => Array.isArray(a) && a.every(num) ? a : undefined) : undefined) : undefined) : undefined),
    own: each(v.own, x => stamp(x) && str(x.w) ? { ...each(x, y => typeof y === 'object' ? undefined : y), ...kept(x, { ...Object.fromEntries(['w', 'r', 'pos', 'zh', 'ja', 'nu', 'src'].map(k => [k, str(x[k])])), col: texts(x.col), syn: texts(x.syn), ex: rows(x.ex).filter(e => str(e.j)) }) } : undefined),
    notes: each(v.notes, x => !stamp(x) ? undefined : ['mat', 'diag'].includes(x.kind) ? bag(x.d) ? { ...each(x, y => typeof y === 'object' ? undefined : y), t: str(x.t), at: num(x.at) ? x.at : 0, d: deep(x.d) } : undefined : ['write', 'read', 'talk'].includes(x.kind) ? { ...each(x, y => typeof y === 'object' ? undefined : y), t: str(x.t), ...(x.kind !== 'talk' && { [x.kind === 'read' ? 'gist' : 'text']: str(x[x.kind === 'read' ? 'gist' : 'text']) }), at: num(x.at) ? x.at : 0, ...(x.kind === 'talk' && { turns: list(x.turns, t => bag(t) ? { j: str(t.j), ...(t.me && { me: true }) } : undefined) }), ...(bag(x.v) && { v: deep(x.v) }), f: bag(x.f) ? { ...each(x.f, y => typeof y === 'object' ? undefined : String(y)), edits: rows(x.f.edits, EDIT), learn: rows(x.f.learn, WORD), ...(x.f.lines && { lines: rows(x.f.lines) }) } : null } : undefined),
    gone: Object.fromEntries(LISTS.map(l => [l, each(v.gone?.[l], t => when(t) ? t : undefined)])),
  };
}
const seeCard = (id, u) => { if (u > (store.seen[id] ?? -1)) store.seen[id] = u; };
/** 上传成功：记下这些卡别处已经看得到的版本 */
export function shared(v) { for (const [id, a] of Object.entries(v.cards)) seeCard(id, a[7]); saveLocal(); }
/** a 是否排在 b 后面。时间相同也要分出先后，否则两台设备会各持一份 */
const after = (a, b) => a[7] !== b[7] ? a[7] > b[7] : a[5] !== b[5] ? a[5] > b[5] : String(a) > String(b);
/** 合并各台设备的整份记录；返回本机是否有它们都没有的内容。合并与先后次序无关，各台设备最后会一致 */
export function merge(all) {
  let hit = false; const best = {}, { voice } = store.prefs;
  for (const v of all) hit = takePrefs(v.prefs) || hit;
  store.prefs.voice = voice;
  for (const v of all) for (const [id, a] of Object.entries(v.cards || {})) if (Array.isArray(a) && a.length >= 8 && a[7] >= store.prefs.wipeAt && (!best[id] || after(a, best[id]))) best[id] = a;
  for (const [id, a] of Object.entries(best)) {
    const m = store.cards[id], u = store.seen[id] ?? -1;
    if (m && a[7] !== m[7] && a[7] > u && m[7] > u) { // 上次同步之后两边都动过。标了「已掌握」「搁置」的优先，否则取复习次数多的一方；时间推后一点，让它在各处都算新
      const set = +(a[0] >= 8) - +(m[0] >= 8), w = (set || a[5] - m[5] || a[7] - m[7]) > 0 ? a : m;
      if (w === a || a[7] > m[7]) { store.cards[id] = [...w.slice(0, 7), Math.max(a[7], m[7]) + 1]; hit = true; }
    } else if (!m || after(a, m)) { store.cards[id] = [...a]; hit = true; }
    seeCard(id, a[7]);
  }
  for (const v of all) {
    for (const [day, devs] of Object.entries(v.log || {})) for (const [dev, x] of Object.entries(devs)) hit = takeLog(day, dev, x) || hit;
    for (const l of LISTS) {
      const box = store[l], gone = store.gone[l], pend = store.pend[l];
      for (const [id, t] of Object.entries(v.gone?.[l] || {})) if (t > (gone[id] || 0)) { gone[id] = t; if (box[id] && (box[id].u || 0) <= t) { delete box[id]; pend[id] = 'del'; hit = true; } }
      for (const [id, x] of Object.entries(v[l] || {})) if ((x.u || 0) > (gone[id] || 0) && (x.u || 0) > (box[id]?.u || 0)) { box[id] = structuredClone(x); pend[id] = 'set'; hit = true; }
    }
  }
  if (hit) { saveLocal(); emit('data'); }
  const has = (f, u) => all.some(v => (f(v) ?? -1) >= u);
  return !has(v => v.prefs?.u, store.prefs.u || 0) || !has(v => v.prefs?.wipeAt, store.prefs.wipeAt || 0)
    || Object.entries(store.cards).some(([id, a]) => !has(v => v.cards?.[id]?.[7], a[7]))
    || Object.entries(store.log).some(([day, devs]) => Object.entries(devs).some(([dev, x]) => !has(v => v.log?.[day]?.[dev]?.v, x.v || 0)))
    || LISTS.some(l => Object.entries(store[l]).some(([id, x]) => !has(v => v[l]?.[id]?.u, x.u || 0)) || Object.entries(store.gone[l]).some(([id, t]) => !has(v => v.gone?.[l]?.[id], t)));
}

// —— 写入口 ——
export function setPrefs(p) {
  if (!live) early = { ...early, ...p, decks: { ...early.decks, ...p.decks } };
  store.prefs = mergePrefs({ ...store.prefs, ...p, decks: { ...store.prefs.decks, ...p.decks }, u: Math.max(Date.now(), (store.prefs.u || 0) + 1) }); saveLocal(); mark('prefs', 'all'); flushSoon(); emit('prefs');
}
export function setCard(id, a) {
  if (!live) store.base[id] ??= store.cards[id]?.[7] ?? -1;
  store.cards[id] = [...a.slice(0, 7), Math.max(Date.now(), (store.cards[id]?.[7] || 0) + 1, (store.prefs.wipeAt || 0) + 1)]; saveLocal(); mark(shard(id), id); flushSoon();
}
/** 今天的计数。o 例：{r:1,ok:1} 或 {q:{语法:[1,1]}}；sign=-1 用于撤销 */
export function tally(o, sign = 1) {
  const day = dayOf(), me = (store.log[day] ||= {})[store.dev] ||= {};
  for (const [k, x] of Object.entries(o)) {
    if (typeof x === 'number') me[k] = (me[k] || 0) + sign * x;
    else { const box = me[k] ||= {}; for (const [c, arr] of Object.entries(x)) box[c] = arr.map((n, i) => (box[c]?.[i] || 0) + sign * n); }
  }
  me.v = Math.max(Date.now(), (me.v || 0) + 1); saveLocal(); mark(month(day), day + '|' + store.dev); flushSoon();
}
/** 某天所有设备合计。r 词卡次数 ok 记得 n 新词 rr/rk 隔天复习的次数/记住 s 秒 e 错题重做 q 做题 t 其他练习 */
export function dayTotal(day) {
  const t = { r: 0, ok: 0, n: 0, rr: 0, rk: 0, s: 0, e: 0, q: {}, t: {} };
  for (const x of Object.values(store.log[day] || {})) for (const [k, v] of Object.entries(x)) {
    if (k === 'v') continue;
    if (typeof v === 'number') t[k] = Math.max(0, (t[k] || 0) + v);
    else for (const [c, a] of Object.entries(v)) t[k][c] = a.map((n, i) => n + (t[k][c]?.[i] || 0));
  }
  return t;
}
export const active = day => { const t = dayTotal(day); return t.r + Object.values(t.q).reduce((a, x) => a + x[1], 0) + Object.values(t.t).reduce((a, x) => a + x[0], 0); };
export function streak() { let n = 0, i = active(dayOf()) ? 0 : -1; while (active(dayOf(plusDays(i) + 1))) { n++; i--; } return n; }

// —— 调度 ——
const BLANK = [0, 0, 0, 0, 0, 0, 0, 0];
export const state = id => store.cards[id];
export const isNew = id => !store.cards[id] || !store.cards[id][5] && store.cards[id][0] < 8;
export const isDue = (id, end = plusDays(1)) => { const a = store.cards[id]; return !!a && a[0] < 8 && a[5] > 0 && a[3] < end; };
/** 预告四个按钮各自的下次间隔（天）；0 = 忘了，今天还会再出现。今天忘过的，明天一定再考 */
export function preview(id) {
  const a = store.cards[id] || BLANK, t = a[4] ? Math.max(0, dayDiff(a[4], Date.now())) : 0;
  const iv = [1, 2, 3, 4].map(g => { const n = next(a[1], a[2], g, t); return { ...n, iv: g === 1 ? 0 : interval(n.S, store.prefs.keep) }; });
  for (let g = 2; g < 4; g++) if (iv[g].iv <= iv[g - 1].iv && iv[g].iv < 3650) iv[g].iv = iv[g - 1].iv + 1;
  if (a[0] === 1 && t < 1) { iv[1].iv = iv[2].iv = 1; iv[3].iv = 2; }
  return iv;
}
/** 评分并排下一次；返回撤销所需的旧状态 */
export function grade(id, g) {
  const prev = store.cards[id] ? [...store.cards[id]] : null, a = prev || BLANK, p = preview(id)[g - 1], now = Date.now();
  let iv = p.iv; if (iv > 6) iv += hash(id + a[5]) % Math.max(1, Math.round(iv * 0.08)); // 错开同一天的扎堆
  const fresh = !a[5], old = !fresh && dayDiff(a[4], now) >= 1;
  setCard(id, [g === 1 ? 1 : 2, +p.S.toFixed(4), +p.D.toFixed(3), g === 1 ? now : plusDays(iv), now, a[5] + 1, a[6] + (g === 1 && old ? 1 : 0)]);
  return { prev, t: { r: 1, ok: g > 1 ? 1 : 0, n: fresh ? 1 : 0, rr: old ? 1 : 0, rk: old && g > 1 ? 1 : 0 } };
}
export const putBack = (id, prev) => setCard(id, prev || BLANK);
export const strength = id => { const a = store.cards[id]; return a && a[5] ? recall((Date.now() - a[4]) / 86400000, a[1]) : 0; };
export function stage(id) {
  const a = store.cards[id]; if (!a || !a[5] && a[0] < 8) return 'new';
  return a[0] === 8 ? 'done' : a[0] === 9 ? 'off' : a[1] >= 21 ? 'firm' : 'learn';
}
export const STAGE = { new: '没学过', learn: '学习中', firm: '记牢了', done: '已掌握', off: '搁置' };

// —— 备份 ——
export const exportAll = () => JSON.stringify({ app: 'n1-after', at: new Date().toISOString(), prefs: store.prefs, cards: store.cards, log: store.log, own: store.own, notes: store.notes });
export function importAll(text) {
  const v = JSON.parse(text); if (v.app !== 'n1-after') throw new Error('不是本软件导出的备份');
  let n = 0; const now = Date.now();
  for (const [id, a] of Object.entries(v.cards || {})) {
    const m = store.cards[id]; if (!Array.isArray(a) || a.length !== 8 || !a[5] && a[0] < 8) continue;
    if (!m || !m[5] && m[0] < 8 || a[7] > m[7]) { store.cards[id] = [...a.slice(0, 7), now]; mark(shard(id), id); n++; }
  }
  for (const [day, devs] of Object.entries(v.log || {})) for (const [dev, x] of Object.entries(devs)) if (takeLog(day, dev, x)) mark(month(day), day + '|' + dev);
  for (const list of LISTS) for (const [id, x] of Object.entries(v[list] || {})) if (!store[list][id] || (x.u || 0) > (store[list][id].u || 0)) { put(list, id, x); n++; }
  if ((v.prefs?.u || 0) > (store.prefs.u || 0)) { store.prefs = mergePrefs({ ...v.prefs, wipeAt: store.prefs.wipeAt }); mark('prefs', 'all'); }
  saveLocal(true); flushSoon(0); pushPend(); emit('data'); return n;
}
/** 清空复习进度（自建词卡和写作记录保留）。记下清空的时刻，别的设备上更早的进度也随之作废 */
export function resetProgress() {
  const docs = new Set([...Object.keys(store.cards).map(shard), ...[...remote].filter(d => d.startsWith('srs-'))]);
  const end = Math.max(Date.now(), ...Object.values(store.cards).map(a => a[7] + 1));
  store.cards = {}; store.base = {}; store.prefs = { ...store.prefs, wipeAt: end, u: Math.max(end, (store.prefs.u || 0) + 1) }; takePrefs.at = store.prefs.wipeAt;
  mark('prefs', 'all'); docs.forEach(d => mark(d, '*')); saveLocal(true); flushSoon(0); emit('data');
}

addEventListener('pagehide', flushNow);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushNow(); else reconnect(); });
addEventListener('online', () => { retryAt = 0; reconnect(); flushSoon(0); pushPend(); });
