import { $, html, put, toast, announce } from './dom.js';
import { store, saveItem, setPrefs, tally } from './store.js';
import { talk, sayBtn, findWord } from './words.js';
import { ruby } from './jp.js';
import { say, hush, speaking, onVoice } from './voice.js';
import { qView, newOrder } from './quiz.js';
import { AI, gistCheck, explain, aiError, noAI } from './ai.js';
import { feedback } from './feedback.js';
import { live, load } from './live.js';
import { cite, srcText } from './source.js';
// 精读：计时读完 → 设问 → 要約 → 点评

let list = null;
const need = async () => { list ||= await load('read.json'); };
const note = id => store.notes['read-' + id];
const surf = t => typeof t === 'string' ? t : t[0];
const text = a => a.p.map(p => p.map(surf).join('')).join('\n');
export const nextRead = async () => { await need(); return list.find(a => !note(a.id)) || null; };

export const read = {
  title: '精读', need,
  render: () => html`<div class="band"><header class="top2"><h1>精读</h1><a class="btn line" href="#practice">回到练习</a></header>
    <ul class="reads">${list.map(a => { const n = note(a.id); return html`<li><a href="#read-${a.id}"><h2 lang="ja">${a.t}</h2><p><span lang="ja">${a.src.w}</span>　<span lang="ja">${a.genre}</span>　${a.n} 字${n ? html`　<em>读过，${n.cpm ? `每分钟 ${n.cpm} 字，` : ''}答对 ${n.ok}/${n.n}</em>` : ''}</p></a></li>`; })}</ul></div>`,
  acts: {},
};

const cur = () => list.find(a => a.id === live.read?.id);
export const article = {
  title: '精读', need, leave: hush,
  enter(id) { if (live.read?.id !== id) { const a = list.find(x => x.id === id); if (a) live.read = { id, step: 0, from: 0, ans: {}, ord: a.q.map(newOrder), gist: note(id)?.gist || '', f: note(id)?.f || null }; else live.read = null; } },
  render() {
    const a = cur(); if (!a) return html`<div class="band"><p>没有这篇文章。</p><a class="btn" href="#read">看全部</a></div>`;
    const R = live.read, { vert, furi } = store.prefs, W = new Map(a.words.map(w => [w.w, w]));
    return html`<article class="band art">
      <header class="top2"><div><p class="kind"><a href="#read">精读</a>　<span lang="ja">${a.genre}</span>　${a.n} 字</p><h1 lang="ja" class="min">${a.t}</h1>${cite(a.src, true)}<p class="lead2">${talk(a.intro)}</p></div>
        <div class="row seg"><button data-act="vert" aria-pressed="${String(!!vert)}">竖排</button><button data-act="furi" aria-pressed="${String(!!furi)}">注音</button><button data-act="aloud" id="aloud" class="voice-only">朗读全文</button></div></header>
      ${R.from || R.step ? '' : html`<p class="row"><button class="btn main" data-act="begin">开始计时阅读</button><span class="note">不计时也可以直接往下读。点任意一个词看读音。</span></p>`}
      <div class="text ${vert ? 'vert' : ''} ${furi ? 'furi' : ''}" lang="ja" id="txt" tabindex="0">${a.p.map(p => html`<p>${p.map(t => typeof t === 'string' ? t : html`<span class="t ${W.has(t[2] || t[0]) ? 'k' : ''}" ${W.has(t[2] || t[0]) ? html`role="button" tabindex="0"` : ''} data-act="tok" data-arg="${t.join('|')}">${ruby(t[0], t[1])}</span>`)}</p>`)}</div>
      <div id="peek" class="peek" role="status" hidden></div>
      ${R.step === 0 ? html`<div class="row"><button class="btn main" data-act="finish">读完了，做题</button></div>` : html`
        ${R.cpm ? html`<p class="speed">用时 ${Math.floor(R.sec / 60)} 分 ${R.sec % 60} 秒，每分钟 <b>${R.cpm}</b> 字。<span class="note">日本成年人默读一般约 400–600 字。</span></p>` : ''}
        <h2>设问</h2>${a.q.map((q, i) => html`<section class="aq" id="aq${i}">${qView(q, R.ord[i], R.ans[i], 'ans' + i)}</section>`)}
        ${Object.keys(R.ans).length === a.q.length ? html`<h2>要約</h2><p>合上文章，用 80–120 字写下它在说什么。</p>
          <textarea id="gist" aria-label="你的要約" lang="ja" rows="5" class="gen" data-draft="gist-${a.id}">${live.drafts['gist-' + a.id] ?? R.gist}</textarea>
          <div class="row"><button class="btn main ai-only" data-act="gist">让 ${AI} 批改</button><button class="btn line" data-act="model">看参考要約</button><span class="note" data-count="gist"></span></div>${noAI}
          <div id="gOut">${R.f ? feedback(R.gist, R.f) : ''}</div>${R.model ? html`<h4>参考要約</h4><p class="better" lang="ja">${a.gist}</p>` : ''}
          <h2>写法上值得学的</h2><p class="lead2">${talk(a.note)}</p>
          <h2>生词</h2><ul class="gloss">${a.words.map(w => html`<li><b lang="ja">${w.w}</b><span lang="ja" class="r">${w.r}</span><span>${w.zh}</span><button class="lnk" data-act="keep" data-arg="${JSON.stringify({ w: w.w, r: w.r, zh: w.zh, ...sentence(a, w.w) })}">收进生词本</button></li>`)}</ul>` : html`<p class="note">答完全部设问后，写要約、看讲解。</p>`}`}
    </article>`;
  },
  acts: {
    vert: () => { setPrefs({ vert: !store.prefs.vert }); article.draw(); }, furi: () => { setPrefs({ furi: !store.prefs.furi }); $('#txt').classList.toggle('furi', store.prefs.furi); $('[data-act=furi]').setAttribute('aria-pressed', store.prefs.furi); },
    aloud() { if (speaking() === 'art') return hush(); say(cur().p.map(p => ({ j: p.map(surf).join('') })), { id: 'art' }).catch(e => { if (!['stopped', 'interrupted', 'canceled'].includes(e?.code)) toast('没能播放，换一种声音试试（设置里可以选）'); }); },
    begin: () => { live.read.from = Date.now(); article.draw(); $('#txt').focus(); },
    finish() {
      const R = live.read, a = cur(); R.step = 1;
      if (R.from) { R.sec = Math.round((Date.now() - R.from) / 1000); const c = Math.round(a.n / (R.sec / 60)); R.cpm = c > 40 && c < 2500 ? c : 0; }
      article.draw(); ($('.speed') || $('#aq0'))?.scrollIntoView({ block: 'start' });
    },
    tok(arg, el) {
      const [s, r, l, lr] = arg.split('|'), a = cur(), base = l || s, w = a.words.find(x => x.w === base || x.w === s), c = findWord(base), p = $('#peek'); article.tok = { base, sent: around(el) };
      p.hidden = false; put(p, html`<p><b lang="ja">${base}</b>　<span lang="ja" class="r">${w?.r || (c?.r) || (l && l !== s ? `${s}＝${r}` : r)}</span>${sayBtn(base, w?.r || c?.r || lr || (l && l !== s ? '' : r))}<button class="x" data-act="unpeek" aria-label="关闭">×</button></p><p id="pkz">${w?.zh || c?.zh || ''}</p>
        <p class="row">${c ? html`<button class="lnk" data-act="open" data-arg="${c.id}">看词条</button>` : ''}<button class="lnk ai-only" data-act="here">在这句里是什么意思？</button></p>`);
    },
    unpeek: () => { $('#peek').hidden = true; },
    async here(_, b) {
      const { base, sent } = article.tok, out = $('#pkz'); b.disabled = true; out.textContent = `${AI} 正在看……`;
      try { await explain(`文章里的句子（「${base}」用 {} 标出）：${sent}`, `「${base}」在这句里是什么意思？有什么语感？80 字以内。`, { onText: ({ text }) => put(out, talk(text)) }); } catch (e) { out.textContent = aiError(e); } finally { b.disabled = false; }
    },
    model: () => { live.read.model = true; article.draw(); },
    async gist(_, b) {
      const a = cur(), R = live.read, t = $('#gist').value.trim(); if (t.length < 20) return toast('先写几句再交');
      b.disabled = true; put($('#gOut'), html`<p class="think">${AI} 正在对照原文看你的要約……</p>`); $('#gOut').scrollIntoView({ block: 'center' });
      try { const f = await gistCheck({ body: text(a), gist: a.gist, text: t }); R.gist = t; R.f = f; R.model = true; record(a, R); if (live.read === R && $('#gOut')) { article.draw(); $('#gOut').scrollIntoView({ block: 'start' }); } }
      catch (e) { if ($('#gOut')) put($('#gOut'), html`<p class="note">${aiError(e)}</p>`); b.disabled = false; }
    },
  },
};
for (let i = 0; i < 5; i++) article.acts['ans' + i] = v => {
  const a = cur(), R = live.read; if (R.ans[i] != null) return; R.ans[i] = +v; const y = scrollY; tally({ q: { 读解: [+v === a.q[i].a ? 1 : 0, 1] } }); announce(+v === a.q[i].a ? '答对了' : `答错了，应是${a.q[i].o[a.q[i].a]}`);
  if (Object.keys(R.ans).length === a.q.length) { record(a, R); tally({ t: { 精读: [1, 1] } }); } article.draw(); scrollTo(0, y);
};
const record = (a, R) => { const o = note(a.id); saveItem('notes', 'read-' + a.id, { kind: 'read', ref: a.id, t: a.t, cpm: R.cpm || o?.cpm || 0, ok: a.q.filter((q, i) => R.ans[i] === q.a).length, n: a.q.length, gist: R.gist || o?.gist || '', f: R.f || o?.f || null, at: Date.now() }); };
/** 生词所在的句子：按分词边界圈出这个词（连活用一起），并给出圈住部分的读音 */
function sentence(a, w) {
  for (const p of a.p) {
    const b = p.map(surf).join(''), hit = [w, /[ぁ-ん]$/.test(w) && w.length > 1 ? w.slice(0, -1) : w, /する$/.test(w) ? w.slice(0, -2) : w].find(x => b.includes(x)); if (!hit) continue;
    const at = b.indexOf(hit), end = at + hit.length; let i = 0, from = at, to = end, yomi = '';
    for (const t of p) {
      const s = surf(t), j = i + s.length;
      if (j > at && i < end) { if (typeof t === 'string') yomi += s.slice(Math.max(0, at - i), end - i); else { from = Math.min(from, i); to = Math.max(to, j); yomi += t[1]; } }
      i = j;
    }
    return { ex: cut(b, from, to), a: yomi };
  }
  return { ex: '', a: '' };
}
function cut(b, from, to) { const s = b.lastIndexOf('。', from) + 1; let e = b.indexOf('。', to); if (e < 0) e = b.length - 1; return b.slice(s, from) + '{' + b.slice(from, to) + '}' + b.slice(to, e + 1); }
/** 被点的词所在的那一句 */
function around(el) {
  let b = '', at = 0; for (const n of el.closest('p').childNodes) { if (n === el) at = b.length; b += n.dataset?.arg ? n.dataset.arg.split('|')[0] : n.textContent; }
  return cut(b, at, at + el.dataset.arg.split('|')[0].length);
}
onVoice(() => { const b = $('#aloud'); if (b) b.textContent = speaking() === 'art' ? '停止朗读' : '朗读全文'; });
