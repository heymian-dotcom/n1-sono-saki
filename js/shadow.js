import { $, html, put, toast } from './dom.js';
import { pronounce, aiError, earReady } from './ai.js';
import { canRecord, record, micError } from './record.js';
import { say, hush, clipOf, speaking } from './voice.js';
import { talk } from './words.js';
import { tally } from './store.js';
// 跟读：念一句，让 AI 听着录音指出拍数、声调、音色的问题
export const shadowBtn = (t, kana) => canRecord ? html`<button class="mike ear-only" data-act="shadowOpen" data-arg="${t}" ${kana ? html`data-kana="${kana}"` : ''} aria-label="跟读，听发音讲评"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3z"/><path class="w" d="M6 11.5a6 6 0 0 0 12 0M12 17.5V21M9 21h6"/></svg></button>` : '';
let st = null; // { text, kana, rec, mine, url, res, busy }
const box = () => $('#shadow') || document.body.appendChild(Object.assign(document.createElement('dialog'), { id: 'shadow', ariaLabel: '跟读' }));
const SCORE = [['beat', '拍'], ['pitch', '声调'], ['sound', '音色'], ['flow', '停顿语调']];
export const scores = r => html`<dl class="sc">${SCORE.map(([k, t]) => { const n = Math.max(1, Math.min(5, Math.round(+r[k] || 0))); return html`<div><dt>${t}</dt><dd aria-label="${n} 分，满分 5 分">${Array.from({ length: 5 }, (_, i) => html`<i class="${i < n ? 'on' : ''}"></i>`)}</dd></div>`; })}</dl>`;
/** 在原句里标出有问题的地方 */
const marks = (text, issues) => { const hit = issues.map((x, i) => [text.indexOf(x.where), x.where?.length || 0, i + 1]).filter(h => h[0] >= 0 && h[1]).sort((a, b) => a[0] - b[0]); let at = 0; const out = []; for (const [i, n, k] of hit) { if (i < at) continue; out.push(text.slice(at, i), html`<mark>${text.slice(i, i + n)}<sup>${k}</sup></mark>`); at = i + n; } return html`${out}${text.slice(at)}`; };
const view = () => {
  const r = st.res;
  return html`<div class="sheet-in shw"><button class="x" data-act="shadowClose" aria-label="关闭">×</button><h2>跟读</h2>
    <p class="stem" lang="ja">${r?.issues?.length ? marks(st.text, r.issues) : st.text}</p>
    <div class="row"><button class="btn line" data-act="shadowRef" id="shRef" ${st.rec || st.opening ? html`disabled` : ''}>听示范</button>${st.url && !st.rec && !st.opening ? html`<button class="btn line" data-act="shadowMine">听我的</button>` : ''}
      <button class="btn main" data-act="shadowRec" id="shRec" ${st.busy || st.opening ? html`disabled` : ''}>${st.rec ? '念完了' : st.opening ? '正在打开麦克风……' : st.busy ? 'AI 正在听……' : r ? '再念一遍' : '开始录音'}</button></div>
    ${st.rec ? html`<div class="meter" aria-hidden="true"><i id="shLv"></i></div><p class="note">在录，念完点「念完了」。</p>` : ''}
    <p class="err" role="alert" id="shErr">${st.err || ''}</p>
    ${r ? html`<div class="shr">${r.heard ? '' : html`<p>没有听到人声，靠近一点再念一遍。</p>`}${scores(r)}<p class="lead2">${talk(r.sum)}</p>
      ${r.issues.length ? html`<ol class="why">${r.issues.map(x => html`<li><p><span lang="ja"><b>${x.where}</b>　<del>${x.got}</del> → <ins>${x.want}</ins></span> <em>${x.type}</em></p><p>${talk(x.how)}</p></li>`)}</ol>` : html`<p>没有听出问题。</p>`}
      <p class="nu">${talk(r.next)}</p><p class="note">分数和声调判断是 AI 听出来的，会有误差，拿不准时对照示范再听一遍。</p></div>` : st.busy || st.rec ? '' : html`<p class="note">先听示范，再照着念。长音、促音要足拍，声调从哪里落下来最值得留意。</p>`}</div>`;
};
const draw = () => { const d = box(), had = !d.open || d.contains(document.activeElement) || document.activeElement === document.body; put(d, view()); if (!d.open) d.showModal(); if (had) $('#shRec').focus({ preventScroll: true }); };
const drop = () => { st?.rec?.stop(); if (st?.url) URL.revokeObjectURL(st.url); st?.ctl?.abort(); st = null; hush(); shadowActs.el?.pause(); };
export function openShadow(text, kana = '') { if (!earReady()) return toast('跟读要听声音：先到设置里登录，并加上 OpenAI 钥匙'); drop(); st = { text: text.replace(/[{}]/g, ''), kana }; box().onclose = drop; draw(); }
export const shadowActs = {
  shadowOpen: (t, b) => openShadow(t, b.dataset.kana), shadowClose: () => box().close(),
  shadowRef: () => { shadowActs.el?.pause(); return speaking() === 'ref' ? hush() : say(st.text, { id: 'ref' }).catch(e => { if (e?.code !== 'stopped') toast('没能播放示范'); }); },
  shadowMine() { hush(); const a = shadowActs.el ||= new Audio(); a.src = st.url; a.play().catch(() => toast('没能播放')); },
  async shadowRec() {
    const s = st; if (s.busy || s.opening) return; s.err = '';
    if (!s.rec) {
      hush(); shadowActs.el?.pause();
      s.opening = true; draw();
      try { s.rec = await record({ max: 45, onMax: () => { if (st === s && s.rec) shadowActs.shadowRec(); } }); } catch (e) { s.err = micError(e) || '麦克风打不开。'; }
      s.opening = false; if (st !== s) return s.rec?.stop(); draw(); if (!s.rec) return;
      const lv = () => { const i = $('#shLv'); if (!i || !s.rec) return; i.style.transform = `scaleX(${s.rec.level()})`; requestAnimationFrame(lv); }; return lv();
    }
    const r = s.rec; s.rec = null; s.busy = true; draw(); const mine = await r.stop(); if (st !== s) return;
    if (s.url) URL.revokeObjectURL(s.url); s.url = URL.createObjectURL(mine); s.ctl = new AbortController();
    try { const x = await pronounce({ text: s.text, kana: s.kana, mine, ref: await clipOf(s.text), signal: s.ctl.signal }); s.res = { ...x, issues: Array.isArray(x.issues) ? x.issues : [] }; tally({ t: { 跟读: [1, 1] } }); } catch (e) { s.err = aiError(e); }
    s.busy = false; if (st === s) draw();
  },
};
