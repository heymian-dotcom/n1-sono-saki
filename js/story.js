import { canCloud } from './key.js';
import { $, html, put, shuffle } from './dom.js';
import { store, strength, tally } from './store.js';
import { get, sayBtn } from './words.js';
import { AI, weakStory, aiError, noAI } from './ai.js';
import { live } from './live.js';
// 弱词短文：挑最容易忘的词，让 AI 写成短文，再挖空填回
const weak = () => Object.entries(store.cards).filter(([id, a]) => a[0] < 8 && a[5] && !'qlc'.includes(id[0]) && get(id) && get(id).d !== 'bunpou')
  .map(([id, a]) => [id, a[6] * 2 + (a[0] === 1 ? 2 : 0) + a[2] / 5 + (1 - strength(id)) * 3]).sort((x, y) => y[1] - x[1]).slice(0, 16).map(x => get(x[0]));
export const story = {
  title: '弱词短文',
  render() {
    const s = live.story, l = weak();
    if (!s) return html`<div class="band narrow"><h1>弱词短文</h1>${l.length < 5 ? html`<p>复习过的词还不到 5 个，暂时挑不出弱词。先复习几天再来。</p><a class="btn main" href="#review">去复习</a>`
      : html`<p>这些是你最近最不稳的词。${AI} 会挑 7 个写进一篇短文。</p><ul class="chips">${l.map(c => html`<li><button class="lnk" lang="ja" data-act="open" data-arg="${c.id}">${c.w}</button></li>`)}</ul><button class="btn main ai-only" data-act="make" id="mkS">写一篇</button>${noAI}<p id="sMsg" class="note" aria-live="polite"></p>`}</div>`;
    let i = -1; const all = s.keys.every((_, k) => s.ans[k] != null), ok = s.keys.filter((k, n) => s.ans[n] === k).length;
    return html`<div class="band narrow"><h1 lang="ja" class="min">${s.title}</h1><div class="text story" lang="ja">${s.text.split('\n').filter(Boolean).map(p => html`<p>${p.split(/(\{[^{}]+\})/).map(x => { if (x[0] !== '{') return x; const k = ++i; return s.done ? html`<b class="${s.ans[k] === s.keys[k] ? 'key' : 'key bad'}">${s.keys[k]}</b>` : html`<select data-gap="${k}" aria-label="第 ${k + 1} 空"><option value="">　　　</option>${s.bank.map(b => html`<option ${s.ans[k] === b ? html`selected` : ''}>${b}</option>`)}</select>`; })}</p>`)}</div>
      ${s.done ? html`<p class="big"><b>${ok}</b> / ${s.keys.length}</p><p>${s.zh}</p><div class="row"><button class="btn main" data-act="fresh">换一批词再写</button>${sayBtn(s.text)}</div>` : html`<div class="row"><button class="btn main" data-act="checkS">核对</button><button class="btn line" data-act="fresh">不填了，换一篇</button></div>`}</div>`;
  },
  mount() { document.querySelectorAll('[data-gap]').forEach(e => { e.onchange = () => { live.story.ans[e.dataset.gap] = e.value || null; }; }); },
  acts: {
    async make(_, b) {
      const w = shuffle(weak()).slice(0, 7); b.disabled = true; $('#sMsg').textContent = `${AI} 正在构思……${canCloud ? '可能要一两分钟' : '大约半分钟'}。`;
      try { const r = await weakStory(w), text = String(r.text || ''), keys = [...text.matchAll(/\{([^{}]+)\}/g)].map(m => m[1]); if (keys.length < 3) throw { code: 'invalid_json' }; live.story = { title: String(r.title || ''), text, zh: String(r.zh || ''), keys, bank: shuffle([...new Set(keys)]), ans: keys.map(() => null) }; if (location.hash === '#story') story.draw(); }
      catch (e) { if ($('#sMsg')) { $('#sMsg').textContent = aiError(e); b.disabled = false; } }
    },
    checkS: () => { live.story.done = true; tally({ t: { 短文: [1, 1] } }); story.draw(); scrollTo(0, 0); }, fresh: () => { live.story = null; story.draw(); },
  },
};
