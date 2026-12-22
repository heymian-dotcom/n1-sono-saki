import { $, html, put, toast, uid, ago } from './dom.js';
import { store, saveItem, tally } from './store.js';
import { talk, sayBtn, findWord } from './words.js';
import { studyText, explain, aiError, noAI } from './ai.js';
import { readPage } from './openai.js';
import { shadowBtn } from './shadow.js';
import { live } from './live.js';
// 读自己的：贴一段文字、一个网址，或拍一张照片，让 AI 带着精读
const M = () => live.mat ||= { tab: 'text' };
let pics = [], ctl = null, busy = false; // 照片只留在内存里，不存不传到别处
const TAB = { text: '贴文字', url: '网址', photo: '照片' };
const mats = () => Object.entries(store.notes).filter(([, n]) => n.kind === 'mat').sort((a, b) => b[1].at - a[1].at);
/** 照片缩到合适大小再传：太大又慢又没有好处 */
async function shrink(file) {
  const u = URL.createObjectURL(file); try {
    const i = new Image(); i.src = u; await i.decode(); const k = Math.min(1, 2000 / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(i.naturalWidth * k); c.height = Math.round(i.naturalHeight * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .85);
  } finally { URL.revokeObjectURL(u); }
}
export const matView = (d, bare) => html`<div class="mat"><p class="kind">${d.kind}</p>${bare ? '' : html`<h2 lang="ja" class="min">${d.title}</h2>`}${/^https:\/\//.test(d.url || '') ? html`<p class="src"><a href="${d.url}" target="_blank" rel="noopener">打开原网页</a></p>` : ''}
  <p class="lead2">${talk(d.gist)}</p>
  ${d.text ? html`<details class="old"><summary>材料原文</summary><p lang="ja" class="better">${d.text}</p></details>` : ''}
  <h3>值得学的地方</h3><ol class="why">${(d.points || []).map(p => html`<li><p lang="ja">${p.j}${sayBtn(p.j)}${shadowBtn(p.j)}</p><p class="z">${p.zh}</p><p>${talk(p.why)}</p></li>`)}</ol>
  <h3>生词</h3><ul class="gloss">${(d.words || []).map(w => html`<li><b lang="ja">${w.w}</b><span lang="ja" class="r">${w.r}</span><span>${w.zh}</span>${findWord(w.w) ? html`<button class="lnk" data-act="open" data-arg="${findWord(w.w).id}">看词条</button>` : html`<button class="lnk" data-act="keep" data-arg="${JSON.stringify({ w: w.w, r: w.r, zh: w.zh, ex: w.ctx || '', a: '', z: '' })}">收进生词本</button>`}</li>`)}</ul>
  ${d.asks?.length ? html`<h3>想一想</h3>${d.asks.map(q => html`<details class="grp"><summary><b>${talk(q.q)}</b></summary><p>${talk(q.a)}</p></details>`)}` : ''}
  ${d.reply ? html`<h3>可以这样回复</h3><p class="note">AI 起草的，寄出前自己再读一遍。</p><p class="better" lang="ja">${d.reply}</p>` : ''}</div>`;
export const material = {
  title: '读自己的',
  render() {
    const m = M(), l = mats(), d = m.id && store.notes[m.id]?.d;
    return html`<div class="band narrow"><header class="top2"><h1>读自己的</h1>${d ? html`<button class="btn line" data-act="matNew">换一份材料</button>` : html`<div class="row seg">${Object.entries(TAB).map(([k, v]) => html`<button data-act="matTab" data-arg="${k}" aria-pressed="${String(m.tab === k)}">${v}</button>`)}</div>`}</header>
      ${d ? html`${matView(d)}<section class="tryit ai-only"><h3>接着问</h3><div class="row ask"><input id="matQ" placeholder="例如：这封信到底是不是在拒绝？" autocomplete="off"><button class="btn" data-act="matAsk">问</button></div><p id="matA" class="answer" aria-live="polite"></p></section>`
      : html`<p class="lead2">工作邮件、新闻、小说的一页、店门口的告示都行。${noAI}</p>
      ${m.tab === 'text' ? html`<textarea id="matT" class="gen tall" lang="ja" rows="10" data-draft="mat" placeholder="把日语贴在这里" aria-label="日语材料">${live.drafts.mat || ''}</textarea>`
      : m.tab === 'url' ? html`<input id="matU" type="url" inputmode="url" data-draft="matU" value="${live.drafts.matU || ''}" placeholder="https://" aria-label="网址" autocomplete="off"><p class="note">要登录或付费才看得到全文的网页取不到，可以改成贴文字或拍照。</p>`
      : html`<div class="pics" id="pics">${pics.map((p, i) => html`<figure><img src="${p}" alt="第 ${i + 1} 张照片"><button class="x" data-act="matDrop" data-arg="${i}" aria-label="去掉这张">×</button></figure>`)}<label class="btn line file">${pics.length ? '再加一张' : '拍照或选照片'}<input type="file" id="matF" accept="image/*" multiple></label></div><p class="note">最多 6 张。照片只在这次用，不会存进学习记录。</p>`}
      <div class="row"><button class="btn main ai-only" data-act="matGo" id="matGo" ${busy ? html`disabled` : ''}>${busy ? 'AI 正在读……' : '带我精读'}</button>${busy ? html`<button class="btn line" data-act="matStop">停</button>` : ''}</div><p class="err" id="matE" role="alert"></p>
      ${l.length ? html`<h2>读过的材料</h2><ul class="notes">${l.slice(0, 30).map(([id, n]) => html`<li><button data-act="matOpen" data-arg="${id}"><b>材</b><span lang="ja">${n.t}</span><small>${ago(n.at)}</small></button></li>`)}</ul>` : ''}`}</div>`;
  },
  mount() { const f = $('#matF'); if (f) f.onchange = async () => { for (const x of [...f.files].slice(0, 6 - pics.length)) try { pics.push(await shrink(x)); } catch { toast('有一张照片打不开'); } material.draw(); }; },
  acts: {
    matTab: t => { M().tab = t; material.draw(); }, matNew: () => { M().id = null; material.draw(); scrollTo(0, 0); }, matOpen: id => { M().id = id; material.draw(); scrollTo(0, 0); }, matDrop: i => { pics.splice(+i, 1); material.draw(); }, matStop: () => ctl?.abort(),
    async matGo() {
      if (busy) return; const m = M(), bad = t => { const e = $('#matE'); if (e) e.textContent = t; }; let text = '', url = '', images = [];
      if (m.tab === 'text') { text = $('#matT').value.trim(); if (text.length < 8) return bad('先贴一段日语。'); if (text.length > 20000) return bad('太长了，一次不要超过两万字。'); }
      else if (m.tab === 'url') { url = $('#matU').value.trim(); if (!/^https?:\/\/\S+\.\S+/.test(url)) return bad('先贴一个完整的网址。'); url = url.replace(/^http:/, 'https:'); }
      else { images = pics; if (!images.length) return bad('先拍一张或选一张照片。'); }
      ctl = new AbortController(); busy = true; material.draw(); let err = '', ok = false;
      try {
        if (url) { let p; try { p = await readPage(url, ctl.signal); } catch (e) { throw e.code === 'bad_url' || /^page_/.test(e.code || '') ? { say: '这个网页取不到内容，可能要登录，或者网站不让读。可以改成贴文字或拍照。' } : e; } text = p.text.slice(0, 20000); if (text.length < 60 || !/[ぁ-ん]/.test(text)) throw { say: '这个网页里没有找到日语正文。可以改成贴文字或拍照。' }; }
        const d = await studyText({ text, images, signal: ctl.signal }), id = 'm' + uid(); saveItem('notes', id, { kind: 'mat', ref: 'mat', t: d.title || '材料', at: Date.now(), d: { ...d, text: (images.length ? d.text : text).slice(0, 8000), url } });
        tally({ t: { 材料: [1, 1] } }); m.id = id; pics = []; live.drafts.mat = live.drafts.matU = ''; ok = true;
      } catch (e) { err = e?.say ?? aiError(e); }
      busy = false; ctl = null; if (location.hash === '#material') { material.draw(); if (ok) scrollTo(0, 0); else bad(err); } else if (ok || err) toast(ok ? '材料读好了，回到「读自己的」看' : `材料没有读成：${err}`);
    },
    async matAsk(_, b) {
      const q = $('#matQ').value.trim(), d = store.notes[M().id]?.d, out = $('#matA'); if (!q) return $('#matQ').focus(); b.disabled = true; out.textContent = 'AI 正在想……';
      try { await explain(`${d.title}\n${d.text}\n${d.gist}`, q, { effort: 'medium', onText: ({ text }) => put(out, talk(text)) }); } catch (e) { out.textContent = aiError(e); } finally { b.disabled = false; }
    },
  },
};
