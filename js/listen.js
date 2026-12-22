import { $, html, put, toast, announce } from './dom.js';
import { store, state, setCard, setPrefs, tally } from './store.js';
import { talk, sayBtn } from './words.js';
import { diff, same, norm, kanaize } from './jp.js';
import { qView, newOrder } from './quiz.js';
import { say, hush, canSpeak, voiceOff, speaking, onVoice, mic, pace } from './voice.js';
import { live, load } from './live.js';
import { cite, citeAll } from './source.js';
import { canRecord } from './record.js';
import { openShadow, shadowBtn } from './shadow.js';
// 听：听写、跟读、对话听解

let D = null;
const need = async () => { D ||= await load('listen.json'); };
const dict = () => D.filter(x => x.type === 'd'), conv = () => D.filter(x => x.type === 'c');
const passed = id => state(id)?.[0] === 8;
const L = () => live.listen ||= { tab: 'd', id: null, n: 0 };
const pickD = skip => { const l = dict().filter((x, _, a) => a.length < 2 || x.id !== skip), un = l.filter(x => !state(x.id)), bad = l.filter(x => state(x.id) && !passed(x.id)); const p = un.length ? un : bad.length ? bad : l; return p[Math.floor(Math.random() * p.length)].id; };

const speeds = () => html`<div class="row seg" role="group" aria-label="语速">${[0.75, 0.9, 1, 1.2].map(r => html`<button data-act="speed" data-arg="${r}" aria-pressed="${String(store.prefs.rate === r)}">${r}×</button>`)}</div>`;
const noVoice = html`<p class="note no-voice">声音还没有准备好。如果一直这样，检查一下网络再刷新。</p>`;

const dView = () => {
  const l = L(), x = D.find(y => y.id === l.id), done = l.res;
  return html`<div class="dict"><p class="note">${dict().filter(y => passed(y.id)).length} / ${dict().length} 句听对了</p>
    <div class="row play"><button class="btn main bigplay" data-act="play" id="play">播放</button>${speeds()}</div>${noVoice}
    ${done ? html`<div class="dres"><p class="verdict"><b aria-hidden="true">${l.pass ? '○' : l.score >= .75 ? '△' : '×'}</b><span><strong>${l.pass ? '听准了' : l.score >= .9 ? '差一点' : `${Math.round(l.score * 100)}% 一致`}</strong>${l.pass ? '一字不差。' : l.score < .5 ? '差得比较多，对照原文再听一遍。' : '标红的是漏掉或听错的地方。'}</span></p>
        <p class="pen" lang="ja">${l.score < .5 && l.wrote ? html`<span class="r">你写的是</span> ${l.wrote}` : l.res.map(p => p.t === '=' ? p.s : p.t === '-' ? html`<ins>${p.s}</ins>` : html`<del>${p.s}</del>`)}</p>
        ${!l.pass && l.score >= .75 ? html`<p><button class="lnk" data-act="okD">只是写法不同，算对</button></p>` : ''}<p class="ask1" lang="ja">${x.j}${sayBtn(x.j)}</p><p class="z">${x.z}</p>${cite(x.src, true)}<p class="nu">${talk(x.pt)}</p>
        <div class="row"><button class="btn main" data-act="nextD" id="nextQ">下一句</button><button class="btn line" data-act="redo">再听写一次</button><button class="btn line mic-only" data-act="shadow" id="shadow">跟读一遍</button></div><div id="shOut"></div></div>`
      : html`<form data-submit="checkD"><textarea id="dIn" lang="ja" rows="3" class="gen" data-draft="dict" placeholder="听到什么就写什么" autocomplete="off">${live.drafts.dict || ''}</textarea><div class="row"><button class="btn main">核对</button><button type="button" class="lnk" data-act="giveup">听不出来，看原文</button></div></form>`}</div>`;
};
const cView = () => {
  const l = L(), x = l.cid && D.find(y => y.id === l.cid);
  if (!x) return html`<ul class="reads">${conv().map(c => html`<li><button data-act="openC" data-arg="${c.id}"><h2 lang="ja">${c.t}</h2><p>${c.scene}${state(c.id) ? html`　<em>${passed(c.id) ? '都答对了' : '听过，有答错'}</em>` : ''}</p></button></li>`)}</ul>`;
  const all = Object.keys(l.ans).length === x.q.length, sp = Object.keys(x.sp);
  return html`<div class="conv"><button class="lnk" data-act="closeC">← 全部对话</button><h2 lang="ja" class="min">${x.t}</h2><p>${x.scene}</p><p class="note">${sp.map(s => html`${s}：<span lang="ja">${x.sp[s]}</span>　`)}</p>
    <div class="row play"><button class="btn main bigplay" data-act="playC" id="play">播放对话</button>${speeds()}</div>${noVoice}
    ${x.q.map((q, i) => qView(q, l.ord[i], l.ans[i], 'cans' + i))}
    ${all || l.script ? html`<h3>原文</h3><dl class="script" id="script">${x.lines.map((t, i) => html`<div data-l="${i}"><dt>${t.s}</dt><dd lang="ja">${t.j}${sayBtn(t.j)}${shadowBtn(t.j)}</dd></div>`)}</dl>${citeAll(x)}${all ? html`<p class="nu">${talk(x.pt)}</p>` : ''}` : html`<p><button class="lnk" data-act="script">听不清，先看原文</button></p>`}</div>`;
};
export const listen = {
  title: '听解', need,
  enter() { const l = L(); if (!D.some(x => x.id === l.id)) { l.id = pickD(); l.res = null; } if (l.cid && !D.some(x => x.id === l.cid)) l.cid = null; },
  render: () => html`<div class="band"><header class="top2"><h1>听</h1><div class="row seg"><button data-act="tab" data-arg="d" aria-pressed="${String(L().tab === 'd')}">听写</button><button data-act="tab" data-arg="c" aria-pressed="${String(L().tab === 'c')}">对话听解</button></div></header>${L().tab === 'd' ? dView() : cView()}</div>`,
  leave: () => { hush(); mic.stop(); },
  acts: {
    tab: t => { hush(); L().tab = t; listen.draw(); }, speed: r => { setPrefs({ rate: +r }); pace(); document.querySelectorAll('[data-act=speed]').forEach(b => b.setAttribute('aria-pressed', b.dataset.arg === r)); },
    play: () => speaking() === 'dict' ? hush() : say(D.find(x => x.id === L().id).j, { id: 'dict' }).catch(e => trouble(e)),
    playC() { const x = D.find(y => y.id === L().cid), sp = Object.keys(x.sp); speaking() === 'conv' ? hush() : say(x.lines.map(l => ({ j: l.j, who: sp.indexOf(l.s) })), { id: 'conv' }).catch(e => trouble(e)); },
    checkD() {
      const l = L(), x = D.find(y => y.id === l.id), v = $('#dIn').value.trim(); if (!v) return; hush();
      const strip = s => s.normalize('NFKC').replace(/[\s、。，．,.!！?？「」『』…]/g, ''), a = diff(strip(x.j), strip(v)), b = diff(norm(x.k), kanaize(v, x.y || []));
      // 漢字で書いても仮名で書いても、音が合っていれば正解とみなす
      const [res, sc] = same(a) >= same(b) ? [a, same(a)] : [b, same(b)]; l.res = res; l.score = sc; l.pass = res.every(p => p.t === '='); live.drafts.dict = ''; l.wrote = v; announce(l.pass ? '听准了' : '有出入，看标红处');
      setCard(x.id, [l.pass ? 8 : 2, 0, 0, 0, Date.now(), (state(x.id)?.[5] || 0) + 1, 0, 0]); tally({ t: { 听写: [1, 1] } }); listen.draw(); $('#nextQ')?.focus({ preventScroll: true });
    },
    okD() { const l = L(); l.pass = true; setCard(l.id, [8, ...state(l.id).slice(1)]); listen.draw(); },
    giveup() { const l = L(), x = D.find(y => y.id === l.id); l.res = [{ t: '-', s: x.j }]; l.score = 0; l.pass = false; l.wrote = ''; setCard(x.id, [2, 0, 0, 0, Date.now(), (state(x.id)?.[5] || 0) + 1, 0, 0]); listen.draw(); },
    nextD() { const l = L(); hush(); l.id = pickD(l.id); l.res = null; listen.draw(); listen.acts.play(); },
    redo() { L().res = null; listen.draw(); listen.acts.play(); },
    shadow(_, b) {
      if (canRecord) return openShadow(D.find(y => y.id === L().id).j);
      if (b.dataset.on) return mic.stop(); const x = D.find(y => y.id === L().id), out = $('#shOut'); let heard = '';
      b.dataset.on = 1; b.textContent = '说完了'; put(out, html`<p class="think">在听……</p>`);
      mic.start(t => { heard = t; put(out, html`<p lang="ja">${t}</p>`); }, why => {
        delete b.dataset.on; b.textContent = '再跟读一遍'; if (!heard) return put(out, html`<p class="note">${why === 'not_granted' ? '没有麦克风权限。' : '没有听到声音，再试一次。'}</p>`);
        const p = diff(norm(x.j), norm(heard)), p2 = diff(norm(x.k), kanaize(heard, x.y || [])), r = Math.max(same(p), same(p2)); put(out, html`<p>听成了：<span lang="ja">${heard}</span></p><p class="note">与原文 ${Math.round(r * 100)}% 一致。差别大的地方，多半是发音或长短音没到位，也可能只是识别选了不同的汉字。</p>`);
      }).catch(() => {});
    },
    openC: id => { const x = D.find(y => y.id === id); Object.assign(L(), { cid: id, ans: {}, ord: x.q.map(newOrder), script: false }); listen.draw(); scrollTo(0, 0); }, closeC: () => { hush(); L().cid = null; listen.draw(); }, script: () => { L().script = true; listen.draw(); },
  },
};
for (let i = 0; i < 3; i++) listen.acts['cans' + i] = v => {
  const l = L(), x = D.find(y => y.id === l.cid); if (l.ans[i] != null) return; l.ans[i] = +v; tally({ q: { 听解: [+v === x.q[i].a ? 1 : 0, 1] } });
  if (Object.keys(l.ans).length === x.q.length) { setCard(x.id, [x.q.every((q, k) => q.a === l.ans[k]) ? 8 : 2, 0, 0, 0, Date.now(), (state(x.id)?.[5] || 0) + 1, 0, 0]); tally({ t: { 听解: [1, 1] } }); }
  const y = scrollY; listen.draw(); scrollTo(0, y);
};
const trouble = e => { if (e?.code === 'stopped' || e?.code === 'interrupted' || e?.code === 'canceled') return; toast(voiceOff() ? '你关掉了这个页面的朗读。可以在权限菜单里重新打开，或在设置里改用内置录音' : e?.code === 'rate_limited' ? '朗读用得太频繁了，过一会儿再试' : canSpeak() ? '没能播放，换一种声音试试（设置里可以选）' : '这台设备上没有可用的日语声音'); };
onVoice(({ id, state: s, line }) => {
  const b = $('#play'); if (b) b.textContent = id === 'dict' || id === 'conv' ? (s === 'starting' ? '准备中……' : '停') : b.dataset.act === 'playC' ? '播放对话' : '播放';
  if (line != null || id === null) document.querySelectorAll('#script [data-l]').forEach(r => r.classList.toggle('on', id === 'conv' && +r.dataset.l === line));
});
