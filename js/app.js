import { $, html, put, toast, dayOf, announce } from './dom.js';
import { loadLocal, connect, onChange, store } from './store.js';
import { setCards, words, sheetActs, formActs } from './words.js';
import { initVoice, say, hush, pace, speaking, onVoice, paint, covered, canSpeak, voiceOff } from './voice.js';
import { initAI } from './ai.js';
import { quiz, compare } from './quiz.js';
import { review } from './review.js';
import { today, practice } from './today.js';
import { read, article } from './read.js';
import { listen } from './listen.js';
import { write, conv } from './write.js';
import { story } from './story.js';
import { log, noteActs } from './log.js';
import { prefs, initPrefs } from './prefs.js';
import { boot, canSync, grab, linked } from './sync.js';
import { material } from './material.js';
import { shadowActs } from './shadow.js';
import { evidenceActs } from './evidence.js';
import { bootKey, canCloud, grabKey, onCloud } from './key.js';
import { live, load } from './live.js';

const VIEWS = { today, review, practice, quiz, compare, read, article, listen, write, talk: conv, story, words, log, prefs, material };
const NAV = { today: 'today', review: 'review', words: 'words', log: 'log', prefs: 'prefs' };
for (const v of Object.values(VIEWS)) v.draw = () => { if (view === v) paintView(); };
let view = null, name = '', turn = 0, pending = false;

function parse() { const h = location.hash.slice(1); if (h.startsWith('read-')) return ['article', h.slice(5)]; return [VIEWS[h] && h !== 'article' ? h : 'today', '']; }
function paintView() {
  const x = $('#txt')?.scrollLeft, had = $('#main').contains(document.activeElement);
  put($('#main'), view.render()); if (x && $('#txt')) $('#txt').scrollLeft = x; // 竖排正文重画后留在原处
  view.mount?.(); counts(); mark(); if (had && document.activeElement === document.body) $('#main').focus({ preventScroll: true });
}
async function route() {
  const scanned = grab() || grabKey() || pending; pending = false;
  const [n, arg] = parse(), v = VIEWS[n], t = ++turn;
  if (view && view !== v) { view.leave?.(); hush(); }
  document.querySelectorAll('dialog[open]').forEach(d => d.close());
  $('#peek')?.remove();
  try {
    const w = v.need?.(); if (w) { put($('#main'), html`<div class="band"><p class="think">正在取出内容……</p></div>`); await w; } if (t !== turn) return; await v.enter?.(arg); if (t !== turn) return;
    const moved = view !== v || arg || scanned; view = v; name = n; paintView(); if (moved) scrollTo(0, 0);
  } catch (e) { console.error(e); if (t !== turn) return; view = v; name = n; put($('#main'), html`<div class="band"><h1>这一页没有打开</h1><p>检查一下网络，再试一次。</p><p class="row"><button class="btn main" data-act="retry">再试一次</button><a class="btn line" href="#today">回首页</a></p></div>`); }
  document.body.classList.toggle('focus', !!v.focus);
  document.querySelectorAll('[data-nav]').forEach(a => { const on = a.dataset.nav === (NAV[n] || 'practice'); a.toggleAttribute('aria-current', on); if (on) a.setAttribute('aria-current', 'page'); });
}
const GLOBAL = {
  ...sheetActs, ...formActs, ...noteActs, ...shadowActs, ...evidenceActs, retry: route,
  say: (t, b) => { const id = 'b:' + t; if (speaking() === id) return hush(); say(t, { id, alt: b.dataset.alt }).catch(e => { if (!['stopped', 'interrupted', 'canceled'].includes(e?.code)) toast(voiceOff() ? '你关掉了这个页面的朗读，可以在权限菜单里重新打开' : e?.code === 'rate_limited' ? '朗读用得太频繁了，过一会儿再试' : '没能播放。检查一下网络，或到设置里换一种声音'); }); },
};
const run = (act, arg, el, e) => { const f = view?.acts?.[act] || GLOBAL[act]; if (f) Promise.resolve(f(arg, el, e)).catch(x => console.error(act, x)); };
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]'); if (b) { if (b.disabled) return; if (b.closest('summary')) e.preventDefault(); return run(b.dataset.act, b.dataset.arg, b, e); }
  if (e.target === $('#sheet')) $('#sheet').close(); // 点弹层外面关闭
});
// 打字时按旁边的按钮：不让输入框失去焦点，否则底部菜单弹回来，按钮移位，这一下就按空了
document.addEventListener('mousedown', e => { if (e.target.closest('.composer button')) e.preventDefault(); });
document.addEventListener('submit', e => { e.preventDefault(); const s = e.target.dataset.submit; if (s) run(s, '', e.target, e); });
document.addEventListener('input', e => { const d = e.target.dataset?.draft; if (d) live.drafts[d] = e.target.value; counts(); });
const counts = () => document.querySelectorAll('[data-count]').forEach(s => { const t = $('#' + s.dataset.count); if (t) s.textContent = `${[...t.value.replace(/\s/g, '')].length} 字`; });
document.addEventListener('keydown', e => {
  if (e.isComposing || e.keyCode === 229) return;
  if (e.key === 'Enter' && e.target.matches?.('.ask input')) { e.preventDefault(); e.target.closest('.ask').querySelector('button').click(); return; }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.matches?.('textarea')) { const f = e.target.form; if (f) f.requestSubmit(); else $('#wGo:not(:disabled)')?.click(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey || $('dialog[open]') || e.target.matches?.('input,textarea,select')) return;
  if (e.key === 'Enter' && e.target.matches?.('[role=button][data-act]')) return e.target.click();
  if (view?.keys?.(e)) e.preventDefault();
});
const mark = () => { document.body.classList.toggle('voice-off', !canSpeak()); const id = speaking(); document.querySelectorAll('.say').forEach(b => { b.classList.toggle('on', id === 'b:' + b.dataset.arg); b.hidden = !covered(b.dataset.arg, b.dataset.alt); }); };
onVoice(mark); new MutationObserver(() => { cancelAnimationFrame(mark.f); mark.f = requestAnimationFrame(mark); }).observe(document.body, { childList: true, subtree: true });
const SYNC = { ok: '已同步', busy: '同步中', soon: '待同步', wait: '连接中', retry: '等待重试', local: '只存在本机' };
const word = () => store.lsBad && store.sync !== 'ok' ? '没有存下来' : canSync && store.sync === 'local' ? linked() || store.why ? '同步已停' : '开启同步' : SYNC[store.sync];
onChange(k => { const s = $('#sync'); s.textContent = word(); s.title = store.why; s.dataset.s = store.sync; if (k === 'sync' && canSync && (linked()?.stop || store.sync === 'local' && store.why)) announce('同步已停，请到设置里看看'); if (k === 'sync') view?.onSync?.(); if (k === 'data' && !document.activeElement?.matches?.('main input,main textarea,main select')) view?.onData?.(); });

// 过了凌晨 4 点，或从后台回来已是新的一天，刷新首页
let day = dayOf(); document.addEventListener('visibilitychange', () => { if (!document.hidden && day !== dayOf()) { day = dayOf(); if (name === 'today' || name === 'log') view.draw(); } });

const use = n => { try { return window.claude?.use ? Promise.resolve(window.claude.use(n)).catch(() => null) : Promise.resolve(null); } catch { return Promise.resolve(null); } };
async function start(kept) {
  $('#sync').addEventListener('click', () => { if (name === 'prefs') scrollTo(0, 0); }); $('#sheet').addEventListener('close', () => hush());
  pending = grab() || grabKey(); // 趁词库还没下载，先把地址栏里的连接码收起来
  document.body.classList.toggle('cloud', canCloud);
  let s = kept && kept.drafts ? kept : null; try { s ||= JSON.parse(sessionStorage.getItem('n1-live') || 'null'); } catch { /* 没有就从头来 */ }
  Object.assign(live, structuredClone(s || {})); live.drafts ||= {};
  loadLocal(); onCloud(paint); const ready = Promise.race([bootKey(), new Promise(r => setTimeout(r, 1500))]); // 个别浏览器打开存储会卡住，不能一直等
  try { setCards(await load('cards.json', n => { const p = $('#boot'); if (p) p.textContent = `正在打开词库，已收到 ${Math.round(n / 1024)} KB`; })); }
  catch (e) { console.error(e); put($('#main'), html`<div class="band"><h1>词库没有加载出来</h1><p>检查一下网络，再刷新页面。</p></div>`); return; }
  await ready; addEventListener('hashchange', route); if (!boot()) connect(use); initVoice(use); initAI(use); initPrefs(use); paint(); // 先连上云端，某一页出错也不影响同步
  await route();
}
const keep = () => { try { sessionStorage.setItem('n1-live', JSON.stringify(live)); } catch { /* 存不下就算了 */ } };
addEventListener('pagehide', keep); document.addEventListener('visibilitychange', () => { if (document.hidden) keep(); });
const hot = window.claude?.hot; hot?.snapshot?.(() => JSON.parse(JSON.stringify(live)));
hot?.ready ? hot.ready(start) : start(hot?.data);
