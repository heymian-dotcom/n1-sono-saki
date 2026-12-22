import { $, html, put, toast, hideToast, uid, span, hash, seeded, dayDiff, dayOf, raw } from './dom.js';
import { store, state, stage, STAGE, setCard, saveItem, saveItems, dropItem, isNew, isDue, tally } from './store.js';
import { pitch, pitchName, marked, plain, cloze, hasKanji, norm, ruby } from './jp.js';
import { shadowBtn } from './shadow.js';
import { evidenceBox, showEvidence } from './evidence.js';
import { AI, aiError, correct, explain, fillCard } from './ai.js';
import { feedback } from './feedback.js';
import { cite, inDict, srcText } from './source.js';
import { live } from './live.js';
import { cutIn } from './review.js';
// 词条数据、词条详情、词库页

export const DECKS = {
  wago: ['和语动词', '動'], kango: ['书面汉语词', '漢'], katakana: ['外来语', 'カ'], kanyou: ['惯用句・谚语', '慣'], yoji: ['四字熟语', '四'],
  keiyou: ['形容・副词', '形'], onoma: ['拟声拟态', '擬'], doukei: ['中日同形异义', '同'], nandoku: ['难读词', '読'], bunpou: ['语法', '文'], own: ['我的生词', '私'],
};
export const REG = { 中: '通用', 書: '书面', 口: '口语', 硬: '正式', 俗: '俗语' };
export const LV = { 1: 'N1 巩固', 2: 'N1 之上', 3: '书面・文学' };

export const data = { cards: [], byId: new Map(), quiz: null, qById: new Map() };
export function setCards(list) { data.cards = list; list.forEach(c => data.byId.set(c.id, c)); }
export const own = () => Object.entries(store.own).map(([id, c]) => ({ ...c, id, d: 'own' }));
export const get = id => data.byId.get(id) || (store.own[id] && { ...store.own[id], id, d: 'own' }) || null;
export const all = () => [...own(), ...data.cards];
export const findWord = w => { const n = norm(w); return all().find(c => c.w === w || norm(c.w) === n); };

const say = (t, alt) => html`<button class="say" data-act="say" data-arg="${t}" ${alt ? html`data-alt="${alt}"` : ''} aria-label="朗读"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="w" d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg></button>`;
export { say as sayBtn };

/** 词头：写法、声调、词性 */
export const head = (c, big) => html`<header class="hw ${big ? 'xl' : ''}">
  <h2 lang="ja">${c.w}</h2>
  <p class="yomi">${c.d === 'bunpou' ? html`<span lang="ja">${c.form}</span>` : pitch(c.r, c.ac?.[0])}${say(c.d === 'bunpou' ? plain(c.ex[0].j) : c.w, c.d === 'nandoku' ? c.r : '')}
    ${c.ac?.length ? html`<small>${c.ac.map(n => `${n} ${pitchName(n, c.r)}`).join('・')}</small>` : ''}</p>
  <p class="tags">${c.d !== 'bunpou' && c.pos ? html`<span lang="ja">${c.pos}</span>` : ''}<span>${REG[c.reg] || ''}</span><span>${LV[c.lv] || ''}</span>${c.r2?.length ? html`<span>也读 <b lang="ja">${c.r2.join('・')}</b></span>` : ''}</p>
</header>`;

const link = w => { const c = findWord(w); return c ? html`<button class="lnk" lang="ja" data-act="open" data-arg="${c.id}">${w}</button>` : html`<span lang="ja">${w}</span>`; };

/** 词条正文 */
export const bodyView = (c, { skipEx } = {}) => {
  const jaFirst = store.prefs.def === 'ja' && c.ja;
  return html`
  <div class="def">${jaFirst ? html`<p lang="ja" class="lead">${c.ja}</p><details class="zh"><summary>中文释义</summary><p>${c.zh}</p></details>` : html`<p class="lead">${c.zh}</p>${c.ja ? html`<p lang="ja" class="ja">${c.ja}</p>` : ''}`}</div>
  ${c.cn ? html`<dl class="cn"><dt>中文里</dt><dd>${talk(c.cn)}</dd><dt>想说中文那个意思</dt><dd>${talk(c.eq)}</dd></dl>` : ''}
  ${c.nu ? html`<p class="nu">${talk(c.nu)}</p>` : ''}${c.poll ? cite(c.poll) : ''}
  ${c.cmp?.length ? html`<dl class="cmp">${c.cmp.map(x => html`<dt lang="ja">${link(x.g)}</dt><dd>${talk(x.d)}</dd>`)}</dl>` : ''}
  ${c.col?.length ? html`<ul class="col" lang="ja">${c.col.map(x => html`<li>${x}</li>`)}</ul>` : ''}
  <ul class="ex">${(c.ex || []).filter((_, i) => i !== skipEx).map(e => html`<li><p lang="ja">${marked(e.j)}${say(e.j)}${shadowBtn(plain(e.j), e.a)}</p>${e.z ? html`<p class="z">${e.z}</p>` : ''}${cite(e.src, true)}</li>`)}</ul>
  ${c.syn?.length ? html`<p class="syn">相关　${c.syn.map((w, i) => html`${i ? '、' : ''}${link(w)}`)}</p>` : ''}
  ${c.src ? html`<p class="syn">遇到它的句子　<span lang="ja">${c.src}</span></p>` : ''}${inDict(c.dict)}`;
};
/** 中文说明里，「」中的日语换成明朝体 */
export const talk = s => html`${String(s || '').split(/(「[^」]*」|『[^』]*』)/).map(x => /^[「『]/.test(x) && (/[ぁ-ヺ]/.test(x) || !/[，。；：]/.test(x)) ? html`<span lang="ja">${x}</span>` : x)}`;

// —— 词条弹层 ——
export function openWord(id) {
  const c = get(id); if (!c) return;
  const d = $('#sheet'); put(d, sheet(c)); d.dataset.id = id; if (!d.open) d.showModal(); d.scrollTop = 0; showEvidence(id);
}
const status = c => {
  const a = state(c.id), s = stage(c.id);
  if (s === 'new') return '还没学过';
  if (s === 'done' || s === 'off') return STAGE[s];
  const n = dayDiff(Date.now(), a[3]); return `${STAGE[s]}・复习过 ${a[5]} 次・${n <= 0 ? '今天该复习' : `${span(n)}后再见`}${a[6] ? `・忘过 ${a[6]} 次` : ''}`;
};
const sheet = c => html`<div class="sheet-in">
  <button class="x" data-act="close" aria-label="关闭">×</button>
  ${head(c, true)}${bodyView(c)}
  <section class="tryit"><h3>用它造一句</h3>
    <textarea id="mk" lang="ja" rows="2" data-draft="mk-${c.id}" placeholder="${c.w}　を使って一文">${live.drafts['mk-' + c.id] || ''}</textarea>
    <div class="row"><button class="btn" data-act="mkCheck">让 ${AI} 看看</button></div><div id="mkOut"></div></section>
  <section class="tryit ai-only"><h3>问 ${AI}</h3>
    <div class="row ask"><input id="askQ" placeholder="例如：能对上司说吗？" autocomplete="off"><button class="btn" data-act="askWord">问</button></div><p id="askOut" class="answer" aria-live="polite"></p></section>
  ${evidenceBox}
  <footer class="foot"><span class="note">${status(c)}</span><span class="row">
    ${stage(c.id) === 'new' ? html`<button class="btn line" data-act="learnNow">今天就学</button>` : ''}
    ${['new', 'learn', 'firm'].includes(stage(c.id)) ? html`<button class="btn line" data-act="markDone">已掌握</button><button class="btn line" data-act="markOff">搁置</button>` : html`<button class="btn line" data-act="restore">重新加入复习</button>`}
    ${c.d === 'own' ? html`<button class="btn line" data-act="editOwn">编辑</button><button class="btn line warn" data-act="delOwn">删除</button>` : ''}</span></footer>
</div>`;
const cur = () => get($('#sheet').dataset.id);
const mark = (st, msg) => { const c = cur(), a = state(c.id) || [0, 0, 0, 0, 0, 0, 0, 0], was = [...a]; setCard(c.id, st == null ? (a[5] ? [2, ...a.slice(1)] : [0, 0, 0, 0, 0, 0, 0, 0]) : [st, ...a.slice(1)]); mark.undo = () => { setCard(c.id, was); refresh(); }; openWord(c.id); refresh(); toast(msg, { act: 'undoMark', label: '撤销' }); };
const refresh = () => { if (location.hash === '#words') drawList(); };

export const sheetActs = {
  open: id => openWord(id), close: () => $('#sheet').close(),
  markDone: () => mark(8, '标为已掌握，不再出现在复习里'), markOff: () => mark(9, '先搁置，不会出现在复习里'), restore: () => mark(null, '已放回复习'),
  undoMark: () => { mark.undo?.(); hideToast(); if ($('#sheet').open) openWord(cur().id); },
  learnNow: () => { const c = cur(); setCard(c.id, [2, 0, 0, Date.now(), 0, 0, 0, 0]); cutIn(c.id); // 复习次数为 0 又有到期时间 = 插队的新词
    $('#sheet').close(); toast('排在今天新词的最前面了'); refresh(); },
  editOwn: () => editForm(structuredClone(cur())), delOwn: () => { const c = cur(), bak = store.own[c.id]; dropItem('own', c.id); $('#sheet').close(); refresh(); mark.undo = () => { saveItem('own', c.id, bak); refresh(); }; toast(`删除了「${c.w}」`, { act: 'undoMark', label: '撤销' }); },
  async mkCheck(_, btn) {
    const c = cur(), text = $('#mk').value.trim(), out = $('#mkOut'); if (!text) return $('#mk').focus();
    btn.disabled = true; put(out, html`<p class="think">${AI} 正在看……</p>`);
    try { const f = await correct({ task: `用「${c.w}」（${c.zh}）造一个自然的句子，判断这个词用得对不对、搭配和语域是否合适。`, text }); put(out, feedback(text, f)); tally({ t: { 造句: [1, 1] } }); }
    catch (e) { put(out, html`<p class="note">${aiError(e)}</p>`); } finally { btn.disabled = false; }
  },
  async askWord(_, btn) {
    const c = cur(), q = $('#askQ').value.trim(), out = $('#askOut'); if (!q) return $('#askQ').focus();
    btn.disabled = true; out.textContent = `${AI} 正在想……`;
    try { await explain(`${c.w}（${c.r}）${c.zh}\n${c.nu || ''}\n${(c.ex || []).map(e => plain(e.j)).join('\n')}`, q, { onText: ({ text }) => put(out, talk(text)) }); }
    catch (e) { out.textContent = aiError(e) || e.text || ''; } finally { btn.disabled = false; }
  },
  addOwn: () => editForm(null),
  /** 把批改里学到的表达收进生词本 */
  keep: (arg, btn) => {
    const x = JSON.parse(arg); if (findWord(x.w)) { toast(`「${x.w}」已经在词库里`); return openWord(findWord(x.w).id); }
    saveItem('own', 'u' + uid(), blank({ w: x.w, r: x.r, zh: x.zh, ex: x.ex ? [{ j: x.ex, a: x.a || '', z: x.z || '' }] : [] }));
    btn.disabled = true; btn.textContent = '已收进生词本';
  },
};
const blank = o => ({ w: '', r: '', pos: '', zh: '', ja: '', nu: '', col: [], ex: [], syn: [], lv: 2, reg: '中', at: Date.now(), ...o });

// —— 自建词卡 ——
const FIELDS = { oW: 'w', oC: 'src', oR: 'r', oZ: 'zh', oJ: 'ja', oN: 'nu', oE: 'ex' };
const draftKey = i => `own-${editForm.id || 'new'}-${i}`;
const dropDrafts = () => { for (const k of Object.keys(live.drafts)) if (k.startsWith(`own-${editForm.id || 'new'}-`)) delete live.drafts[k]; live.fill = null; };
function editForm(c) {
  const d = $('#sheet'), v = c || blank({}); editForm.id = c?.id || ''; if (!c && live.fill) Object.assign(v, live.fill); editForm.v = v;
  const val = i => live.drafts[draftKey(i)] ?? (i === 'oE' ? v.ex.map(e => e.j).join('\n') : v[FIELDS[i]] || '');
  const box = (i, ja, rows, req) => rows ? html`<textarea id="${i}" ${ja ? html`lang="ja"` : ''} rows="${rows}" data-draft="${draftKey(i)}">${val(i)}</textarea>` : html`<input id="${i}" ${ja ? html`lang="ja"` : ''} value="${val(i)}" data-draft="${draftKey(i)}" autocomplete="off" ${req ? html`required` : ''}>`;
  put(d, html`<form class="sheet-in form" data-submit="saveOwn"><button type="button" class="x" data-act="close" aria-label="关闭">×</button>
    <h2>${c ? '编辑生词' : '收一个生词'}</h2>
    <label>词${box('oW', 1, 0, 1)}</label>
    <label>遇到它的句子（可不填）${box('oC', 1, 2)}</label>
    <div class="row ai-only"><button type="button" class="btn" data-act="fillOwn">让 ${AI} 补全下面各项</button><span id="fillMsg" class="note" aria-live="polite"></span></div>
    <label>读音${box('oR', 1)}</label>
    <label>中文意思${box('oZ', 0, 0, 1)}</label>
    <label>日语释义${box('oJ', 1)}</label>
    <label>语感・注意点${box('oN', 0, 3)}</label>
    <label>例句，一行一句（用 {} 圈出这个词，才能出填空题）${box('oE', 1, 3)}</label>
    <div class="row"><button class="btn main">保存</button></div>
    ${c ? '' : html`<details><summary>一次导入很多</summary><p class="note">每行一个词：词、读音、意思，用 Tab、逗号或全角空格隔开；没有读音就写词和意思。从 Anki 导出的文本可以直接贴。</p>${box('oB', 1, 5)}<button type="button" class="btn line" data-act="bulkOwn">导入</button></details>`}
  </form>`); if (!d.open) d.showModal(); d.scrollTop = 0; $('#oW').focus();
}
export const formActs = {
  async fillOwn(_, btn) {
    const w = $('#oW').value.trim(), v = editForm.v, msg = $('#fillMsg'); if (!w) return $('#oW').focus();
    btn.disabled = true; msg.textContent = '正在查……';
    const here = () => editForm.v === v && btn.isConnected; // 等的时候可能已经关掉或换了别的词
    try {
      const f = await fillCard({ w, ctx: $('#oC').value.trim() }); if (!here()) return;
      if (f.error) { msg.textContent = String(f.error); return; }
      const S = x => typeof x === 'string' ? x : ''; const L = x => Array.isArray(x) ? x.filter(y => typeof y === 'string') : [];
      const more = { pos: S(f.pos), col: L(f.col), syn: L(f.syn), reg: REG[f.reg] ? f.reg : '中', ex: (Array.isArray(f.ex) ? f.ex : []).filter(e => e?.j).map(e => ({ j: S(e.j), a: S(e.a), z: S(e.z) })) };
      Object.assign(v, more); if (!editForm.id) live.fill = more;
      for (const [i, x] of Object.entries({ oW: S(f.w) || w, oR: S(f.r), oZ: S(f.zh), oJ: S(f.ja), oN: S(f.nu), oE: more.ex.map(e => e.j).join('\n') })) { $('#' + i).value = x; live.drafts[draftKey(i)] = x; }
      msg.textContent = '补好了，看一眼再保存';
    } catch (e) { if (here()) msg.textContent = aiError(e); } finally { btn.disabled = false; }
  },
  saveOwn() {
    const v = editForm.v, g = i => $('#' + i).value.trim(), w = g('oW'), r = g('oR'), id = editForm.id || 'u' + uid();
    const ex = g('oE').split('\n').map(s => s.trim()).filter(Boolean).map(j => v.ex.find(e => e.j === j) || { j, a: cloze(j)?.key === w ? r : '', z: '' });
    const { id: _i, d: _d, ...rest } = v; const ok = saveItem('own', id, { ...rest, w, r, zh: g('oZ'), ja: g('oJ'), nu: g('oN'), src: g('oC'), ex });
    dropDrafts(); $('#sheet').close(); toast(ok ? '收好了，会排进新词' : '这条太长，只能存在这台设备上'); refresh();
  },
  bulkOwn() {
    const out = []; let skip = 0; const seen = new Set();
    for (const l of $('#oB').value.split('\n')) {
      if (!l.trim() || l.startsWith('#')) continue; // Anki 导出文件开头的说明行
      const raw3 = l.includes('\t') ? l.split('\t') : l.split(/[,，]|　+/), p = [raw3[0], raw3[1], raw3.slice(2).join(l.includes('\t') ? ' ' : '，')].map(s => (s || '').replace(/<[^>]*>/g, ' ').trim().replace(/^"(.*)"$/s, '$1').replace(/""/g, '"').trim());
      if (!p[0]) continue; if (seen.has(p[0]) || findWord(p[0])) { skip++; continue; } seen.add(p[0]);
      const kana = /^[ぁ-ゖァ-ヺー・\s]+$/.test(p[1]);
      out.push(['u' + uid() + out.length, blank({ w: p[0], r: kana ? p[1] : hasKanji(p[0]) ? '' : p[0], zh: kana ? p[2] : [p[1], p[2]].filter(Boolean).join('；'), at: Date.now() + out.length })]);
    }
    if (!out.length) return toast(skip ? '这些词都已经有了' : '没有读到词');
    saveItems('own', out); dropDrafts(); $('#sheet').close(); toast(`导入 ${out.length} 个${skip ? `，${skip} 个已有，跳过了` : ''}`); refresh();
  },
};

// —— 新词的出场顺序 ——
export function newQueue(limit) {
  const { decks, level } = store.prefs, lanes = [];
  const want = Object.entries(store.cards).filter(([id, a]) => a[0] === 2 && !a[5] && a[3] && get(id)).sort((a, b) => b[1][3] - a[1][3]).map(x => x[0]);
  for (const [d, n] of Object.entries(decks)) {
    if (!n) continue;
    let l = (d === 'own' ? own() : data.cards.filter(c => c.d === d)).filter(c => isNew(c.id) && !want.includes(c.id));
    l = d === 'own' ? l.sort((a, b) => (a.at || 0) - (b.at || 0)) : seeded(l, 'n1', c => c.id);
    if (level !== 'mix' && d !== 'own') l.sort((a, b) => Math.abs(a.lv - level) - Math.abs(b.lv - level) || a.lv - b.lv);
    if (l.length) lanes.push({ l, n, i: 0, got: hash(dayOf() + d) / 2 ** 32 }); // 每天换个起点，新词少的时候各类也轮得到
  }
  const out = [...want]; // 点过「今天就学」的，超出每日新词数也放行
  while (out.length < limit) { // 按权重轮流取，各类均匀掺着来
    const s = lanes.filter(x => x.i < x.l.length).sort((a, b) => a.got / a.n - b.got / b.n)[0]; if (!s) break;
    out.push(s.l[s.i++].id); s.got++;
  }
  return out;
}

// —— 词库页 ——
const F = { q: '', d: '', s: '', lv: '', n: 60 };
const match = c => {
  if (F.d && c.d !== F.d) return false;
  if (F.lv && c.lv !== +F.lv) return false;
  const st = stage(c.id); if (F.s && (F.s === 'due' ? !isDue(c.id) : F.s === 'hard' ? !((state(c.id)?.[6] || 0) >= 2) : st !== F.s)) return false;
  if (!F.q) return true;
  const q = F.q.trim(), n = norm(q); return c.w.includes(q) || c.zh.includes(q) || (n && (norm(c.r).includes(n) || norm(c.w).includes(n))) || (c.syn || []).some(s => s.includes(q)) || (q.length > 1 && (c.nu || '').includes(q));
};
const row = c => html`<li><button data-act="open" data-arg="${c.id}"><b lang="ja">${c.w}</b><span class="r" lang="ja">${c.d === 'bunpou' || !hasKanji(c.w) ? '' : c.r}</span><span class="z">${c.zh}</span><i class="st ${stage(c.id)}">${STAGE[stage(c.id)]}</i></button></li>`;
function drawList() {
  const el = $('#wl'); if (!el) return; const l = all().filter(match);
  drawList.rows = l; put(el, html`${l.slice(0, F.n).map(row)}`);
  $('#wn').textContent = l.length ? `${l.length} 条` : ''; put($('#wmore'), l.length > F.n ? html`<button class="btn line" data-act="more">再显示 60 条</button>` : l.length ? '' : html`<p class="note">没有符合条件的词。换个关键词，或者把它收进生词本。</p>`);
}
export const words = {
  title: '词库',
  render: () => html`<div class="band"><header class="top2"><h1>词库</h1><button class="btn main" data-act="addOwn">收一个生词</button></header>
    <div class="filters"><input id="wq" type="search" placeholder="日语、读音、罗马字或中文" value="${F.q}" autocomplete="off" aria-label="搜索词库">
      <select id="wd" aria-label="分类"><option value="">全部分类</option>${Object.entries(DECKS).map(([k, v]) => html`<option value="${k}" ${raw(F.d === k ? 'selected' : '')}>${v[0]}</option>`)}</select>
      <select id="ws" aria-label="状态"><option value="">全部状态</option>${Object.entries({ due: '今天该复习', hard: '老是忘', ...STAGE }).map(([k, v]) => html`<option value="${k}" ${raw(F.s === k ? 'selected' : '')}>${v}</option>`)}</select>
      <select id="wv" aria-label="难度"><option value="">全部难度</option>${Object.entries(LV).map(([k, v]) => html`<option value="${k}" ${raw(F.lv === k ? 'selected' : '')}>${v}</option>`)}</select></div>
    <p class="note" id="wn" aria-live="polite"></p><ul class="words" id="wl"></ul><div id="wmore"></div></div>`,
  mount() {
    drawList(); let t;
    $('#wq').oninput = e => { F.q = e.target.value; F.n = 60; clearTimeout(t); t = setTimeout(drawList, 120); };
    for (const [i, k] of [['wd', 'd'], ['ws', 's'], ['wv', 'lv']]) $('#' + i).onchange = e => { F[k] = e.target.value; F.n = 60; drawList(); };
  },
  onData: drawList,
  acts: { more: () => { F.n += 60; drawList(); } },
};
export const setFilter = o => Object.assign(F, { q: '', d: '', s: '', lv: '', n: 60 }, o);
addEventListener('claude:export', e => { if ($('#wl')) e.detail.setRows('#wl', all().filter(match).map(c => ({ 词: c.w, 读音: c.r, 意思: c.zh, 语感: c.nu || '', 例句: (c.ex || []).map(x => plain(x.j) + (x.src ? `（${srcText(x.src)}）` : '')).join(' / '), 状态: STAGE[stage(c.id)] }))); });
