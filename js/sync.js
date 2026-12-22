import { store, onWrite, merge, copy, recent, shared, joining, rejoin, tidy, setSync, saveLocal } from './store.js';
import { uid } from './dom.js';
import { call as cloud, signedIn, server, onCloud, dropped } from './cloud.js';
// 网页版的多设备同步，两条路：登录了自己的 AI 服务器，记录就存在那里，不用再设别的；
// 不用服务器的，记录放进你自己 GitHub 账号里的一个 gist（GitHub 里放小文件的地方；不公开列出，知道网址的人才看得到）。
// 每台设备只写自己的文件：n1-<设备>.json 是整份，n1-<设备>x.json 是关页面时赶着传的最近改动。
// 读的时候把所有文件合在一起，所以两台同时写也不会互相覆盖。claude.ai 里的版本用平台自带的数据库同步，不走这里。
const API = 'https://api.github.com/gists', CK = 'n1-after.gh', JK = 'n1-after.cs', FILE = /^n1-[a-z0-9]+\.json$/, TITLE = 'N1 之后 学习记录（自动同步，请勿手动修改）';
export const KEY_URL = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'N1 sync', description: 'N1 之后：在自己的设备之间同步学习记录，只能读写 gist', expires_in: 'none', gists: 'write' });
export const canSync = !window.claude;

let cfg = null; // { t 钥匙, g gist 编号, d 这台设备 }；经自己的服务器时 { k: true, g 域名, d }
const LOST = '登录过期了，同步先停下，新的进度存在这台设备上。到设置里重新登录，就会接着同步。', OLD = 90 * 86400000;
let old = []; // 很久没更新的设备文件，内容并进自己这份之后删掉
let etag = '', dirty = 0, busy = false, again = false, stop = false, fails = 0, retryAt = 0, timer = 0, last = 0, writes = 0, sentAt = 0, extra = false;
const mine = (x = '') => `n1-${cfg.d}${x}.json`;
const read = () => { try { const c = JSON.parse(localStorage.getItem(CK)); return c?.t && c.g && c.d ? c : null; } catch { return null; } };
export const linked = () => cfg && { cloud: !!cfg.k, gist: cfg.g, last, stop, code: cfg.k ? '' : `${cfg.g}.${cfg.t}` };

class Fail extends Error { constructor(kind, msg) { super(msg); this.kind = kind; } }
// 后台同步时的说法 / 正在接上时的说法
const SAY = {
  net: ['连不上 GitHub，先存在这台设备上，稍后自动再试。', '没接上：连不上 GitHub。检查一下网络，再点一次「接上」。'],
  rate: ['GitHub 暂时没有应答，稍后自动再试。', '没接上：GitHub 暂时没有应答，过一会儿再点一次「接上」。'],
  401: ['同步停了：GitHub 不认这把钥匙了，可能已被删除。新的进度先存在这台设备上。照下面重新接一次就好。', '没接上：GitHub 不认这把钥匙，可能没有复制完整。回到 GitHub 整段复制，再贴一次。'],
  403: ['同步停了：这把钥匙缺少 Gists 的写入权限。照下面重新生成一把。', '没接上：这把钥匙缺少 Gists 的写入权限。请用上面第 1 步的链接重新生成一把。'],
  404: ['同步停了：在 GitHub 上找不到学习记录，可能已被删除。照下面重新接一次，本机的进度不会丢。', '没接上：找不到那份学习记录。请在另一台设备上重新显示二维码，或重新复制连接码。'],
};
async function call(path, { method = 'GET', body, tag, key, keep } = {}) {
  if (cfg?.k && !key) return cloud('/sync', { method, body, tag, keep, signal: AbortSignal.timeout?.(30000) }).catch(e => { throw e.code === 'signed_out' && !signedIn() ? new Fail('stop', LOST) : new Fail(e.code === 'net' ? 'net' : 'rate', e.code === 'net' ? '连不上你的服务器，先存在这台设备上，稍后自动再试。' : '服务器暂时没有应答，稍后自动再试。'); });
  const at = key ? 1 : 0, c = new AbortController(), t = setTimeout(() => c.abort(), 20000); let r;
  try {
    r = await fetch(API + path, { method, cache: 'no-store', signal: c.signal, keepalive: !!keep, body,
      headers: { Authorization: `Bearer ${key || cfg.t}`, Accept: 'application/vnd.github+json', ...(body && { 'Content-Type': 'application/json' }), ...(tag && { 'If-None-Match': tag }) } });
  } catch { throw new Fail('net', SAY.net[at]); } finally { clearTimeout(t); }
  if (r.ok || r.status === 304) return r;
  const why = await r.json().then(j => String(j.message || ''), () => ''), no = r.status === 403 && !/not accessible|scope/i.test(why) ? 'rate' : r.status;
  if (SAY[no] && no !== 'rate') throw new Fail('stop', SAY[no][at]);
  throw new Fail('rate', SAY.rate[at]);
}
/** 取出 gist 里每台设备的记录 */
async function parts(gist, at = 0) {
  const out = [];
  for (const [name, f] of Object.entries(gist.files || {})) {
    if (!FILE.test(name)) continue;
    let text = f.content;
    if (f.truncated) text = await fetch(f.raw_url, { cache: 'no-store' }).then(r => { if (!r.ok) throw 0; return r.text(); }).catch(() => { throw new Fail('net', SAY.net[at]); });
    try { const v = JSON.parse(text); if (v?.app === 'n1-after') { out.push(tidy(v)); if (Date.parse(v.at) < Date.now() - OLD) (out.old ||= []).push(name); } } catch { /* 坏掉的文件跳过，那台设备下次会重写 */ }
  }
  return out;
}
const pack = v => JSON.stringify({ app: 'n1-after', at: new Date().toISOString(), ...v });
const files = o => JSON.stringify({ files: Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && { content: v }])) });

async function pull() {
  const c = cfg, t = Date.now(), r = await call('/' + c.g, { tag: etag }); if (r.status === 304) return;
  const g = await r.json(), all = await parts(g); if (cfg !== c) return;
  extra = !!g.files?.[mine('x')];
  old = c.k ? (all.old || []).filter(n => n !== mine() && n !== mine('x')) : [];
  if (merge(all) || old.length) dirty ||= Date.now(); // 本机有云端没有的内容，要补传
  else if (!dirty) sentAt = Math.max(sentAt, t); // 云端什么都不缺，之后只需要传新的
  etag = r.headers.get('ETag') || '';
}
async function push() {
  const c = cfg, n = writes, t = Date.now(), sent = copy();
  await call('/' + c.g, { method: 'PATCH', body: files({ [mine()]: pack(sent), ...(extra && { [mine('x')]: null }), ...Object.fromEntries(old.slice(0, 2).map(n => [n, null])) }) });
  if (cfg !== c) return; old = old.slice(2); shared(sent); sentAt = t; extra = false; if (writes === n) dirty = 0;
}
/** 离开页面：只传上次之后的改动，体积小，关掉标签页也能传完。回来后再补传整份 */
function leave() {
  if (!cfg || stop || !dirty) return;
  const body = files({ [mine('x')]: pack(recent(sentAt)) });
  call('/' + cfg.g, { method: 'PATCH', body, keep: new Blob([body]).size < 60000 }).then(() => { extra = true; }, () => {});
}
async function run() {
  if (!cfg || stop) return; if (busy) { again = true; return; }
  busy = true; clearTimeout(timer); const c = cfg;
  try {
    if (dirty && store.sync === 'soon') setSync('busy');
    await pull();
    if (cfg === c && dirty) { setSync('busy'); await push(); }
    if (cfg === c) { fails = 0; last = Date.now(); setSync(dirty ? 'soon' : 'ok'); }
  } catch (e) {
    if (cfg === c) {
      if (e.kind === 'stop') { stop = true; setSync('local', e.message); }
      else { fails++; retryAt = Date.now() + Math.min(300000, 8000 * 2 ** Math.min(fails - 1, 6)); setSync('retry', e instanceof Fail ? e.message : SAY.rate[0]); if (!(e instanceof Fail)) console.error(e); }
    }
  } finally { busy = false; if (again) { again = false; run(); } else plan(); }
}
/** 停手 8 秒就上传，一直在学也至多隔 60 秒；失败后按固定时刻重试；没有改动时每 45 秒看一眼别的设备 */
function plan() {
  clearTimeout(timer); if (!cfg || stop || document.hidden) return;
  timer = setTimeout(run, fails ? Math.max(0, retryAt - Date.now()) : dirty ? Math.max(0, Math.min(8000, dirty + 60000 - Date.now())) : 45000);
}
onWrite(() => { writes++; if (!cfg) return; dirty ||= Date.now(); if (stop || busy) return; if (!fails) setSync('soon'); plan(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) leave(); else if (cfg) run(); });
addEventListener('online', () => { fails = 0; run(); });
addEventListener('storage', e => { if (e.key === CK || e.key === JK) { rejoin(); boot(); } }); // 另一个标签页接上或断开了

function reset(c) { cfg = c; etag = ''; old = []; stop = extra = false; fails = dirty = last = sentAt = 0; clearTimeout(timer); }
/** 第一次登录这台服务器：先取回已有的记录，和本机的合好，再开始同步 */
let joiningNow = false;
const saved = g => { try { const j = JSON.parse(localStorage.getItem(JK)); return j?.g === g && j.d || ''; } catch { return ''; } }; // 这台设备在这台服务器上用的编号
async function joinCloud(g) {
  if (joiningNow) return; joiningNow = true; const d = uid(), still = () => signedIn() && server() === g && !read() && !cfg;
  try {
    const all = await parts(await cloud('/sync', { method: 'GET' }).then(r => r.json())); if (!still()) return;
    if (saved(g)) { rejoin(); reset({ k: true, g, d: saved(g) }); return run(); } // 等的时候，另一个标签页已经接好了
    joining(all); try { localStorage.setItem(JK, JSON.stringify({ g, d })); } catch { /* 只在这次打开时有效 */ }
    reset({ k: true, g, d }); dirty = Date.now(); run();
  } catch (e) { if (!e?.code) console.error(e); if (still()) { setSync('retry', '连不上你的服务器，先存在这台设备上，稍后自动再试。'); setTimeout(() => { if (!cfg) boot(); }, 15000); } }
  finally { joiningNow = false; if (!cfg && signedIn() && server() !== g) boot(); } // 等的时候换了服务器
}
/** 登录了服务器、又没有接 GitHub 时，经服务器同步 */
function bootCloud() {
  if (!canSync || !signedIn() || read()) return false; const g = server(); if (cfg?.k && cfg.g === g) { if (stop) syncNow(); return true; }
  setSync('wait'); if (saved(g)) { reset({ k: true, g, d: saved(g) }); run(); } else joinCloud(g); return true;
}
const idle = () => setSync('local', dropped() ? LOST : '');
onCloud(() => { if (!canSync || bootCloud() || read()) return; if (cfg?.k) reset(null); idle(); });
/** 没有在同步时清空了进度：只清这台。下次登录当作第一次接上，其他设备的进度会合回来，不会跟着被清空 */
export function wiped() { if (!cfg) try { localStorage.removeItem(JK); } catch { /* 忽略 */ } }
/** 打开页面时调用；没有接上过就返回 false */
export function boot() {
  if (bootCloud()) return true;
  const c = canSync && read(); if (!c) { if (cfg) reset(null); if (canSync) idle(); return false; }
  if (cfg?.t === c.t && cfg.g === c.g) return true;
  reset(c); setSync('wait'); run(); return true;
}
export const syncNow = () => { stop = false; fails = 0; return run(); };
export function unlink() { try { localStorage.removeItem(CK); localStorage.removeItem(JK); } catch { /* 忽略 */ } reset(null); if (!bootCloud()) idle(); }

// —— 接上 ——
let offered = ''; // 扫二维码带进来的连接码，等人点头才用
export const offer = () => offered && { code: offered, same: !stop && offered === linked()?.code, other: !!cfg && split(offered).g !== cfg.g };
export const refuse = () => { offered = ''; };
/** 网址里带着连接码时取出来，并立刻从地址栏和历史里抹掉 */
export function grab() {
  const m = /^#link=([\w.]+)$/.exec(location.hash); if (!m) return false;
  if (canSync && split(m[1])?.g) offered = m[1];
  history.replaceState(null, '', location.pathname + location.search + '#prefs'); return true;
}
export const linkUrl = () => `${location.origin}${location.pathname}#link=${linked().code}`;
function split(text) {
  const s = text.trim().replace(/^.*#link=/, ''), m = /^(?:([0-9a-f]{20,40})\.)?((?:github_pat_|gh[a-z]_)\w{20,})$/.exec(s);
  return m && { g: m[1] || '', t: m[2] };
}
/** 用钥匙或连接码接上。返回 { made: 新建了一份, ok: 进度已经合好 } */
export async function link(text) {
  const c = split(text); if (!c) throw new Fail('stop', /^\s*$/.test(text) ? '先把钥匙或连接码贴进来。' : '这不像是 GitHub 的钥匙，也不像连接码。钥匙以 github_pat_ 开头，要整段复制。');
  const key = c.t, was = read(), open = async g => { const x = await (await call('/' + g, { key })).json(); return Object.keys(x.files || {}).some(f => FILE.test(f)) ? x : null; };
  let g = null, made = false;
  if (c.g) { g = await open(c.g); if (!g) throw new Fail('stop', '没接上：那里面没有学习记录。请在另一台设备上重新显示二维码。'); }
  else {
    if (was) g = await open(was.g).catch(e => { if (e.message === SAY[404][1]) return null; throw e; }); // 只是换一把钥匙，记录还是原来那份
    if (!g) { const l = await (await call('?per_page=100', { key })).json(), f = l.find(x => Object.keys(x.files || {}).some(k => FILE.test(k))); if (f) g = await open(f.id); }
  }
  const d = was?.d || uid();
  if (g) { if (g.id !== was?.g) joining(await parts(g, 1)); }
  else {
    if (!was) joining([]);
    g = await (await call('', { method: 'POST', key, body: JSON.stringify({ description: TITLE, public: false, files: { [`n1-${d}.json`]: { content: pack(copy()) } } }) })).json(); made = true;
  }
  const next = { t: c.t, g: g.id, d };
  try { localStorage.setItem(CK, JSON.stringify(next)); } catch { throw new Fail('stop', '没接上：这个浏览器不让保存资料，可能开着无痕模式。请换成普通窗口再试。'); }
  offered = ''; reset(next); setSync('busy'); dirty = Date.now(); await run(); saveLocal(true);
  if (stop) throw new Fail('stop', store.why); return { made, ok: store.sync === 'ok' };
}
