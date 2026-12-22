import { html } from './dom.js';
import { talk } from './words.js';
// 红笔批改：原文上直接划掉、补写，下面逐条讲原因
export function redPen(text, edits) {
  const spots = [];
  for (const [i, e] of edits.entries()) {
    if (!e.from) continue;
    const at = text.indexOf(e.from); // 同样的字出现不止一处时，不猜是哪一处，只在下面列出
    if (at < 0 || text.indexOf(e.from, at + 1) >= 0 || spots.some(s => at < s.b && at + e.from.length > s.a)) continue;
    spots.push({ a: at, b: at + e.from.length, i, e });
  }
  spots.sort((x, y) => x.a - y.a); let p = 0; const out = [];
  for (const s of spots) { out.push(text.slice(p, s.a), html`<span class="fix ${s.e.kind === '错误' ? '' : 'soft'}"><del>${s.e.from}</del>${s.e.to ? html`<ins>${s.e.to}</ins>` : ''}<sup>${s.i + 1}</sup></span>`); p = s.b; }
  return html`${out}${text.slice(p)}`;
}
/** 逐条原因。「更地道」的原句没错，不划掉 */
export const reasons = l => html`<ol class="why">${l.map(e => html`<li class="${e.kind === '错误' ? '' : 'soft'}"><p><span lang="ja"><del>${e.from}</del> → <ins>${e.to || '（删去）'}</ins></span> <em>${e.kind === '错误' ? e.type : `没有错，更地道的说法・${e.type}`}</em></p><p>${talk(e.why)}</p></li>`)}</ol>`;
const GRADE = { '◎': '母语者水准', '○': '自然通顺', '△': '看得懂，但不自然', '×': '有明显问题' };
export const feedback = (text, f) => html`<div class="fb">
  <p class="verdict"><b aria-hidden="true">${f.grade}</b><span><strong>${GRADE[f.grade]}</strong>${talk(f.sum)}</span></p>
  ${f.edits.length ? html`<p class="pen" lang="ja">${redPen(text, f.edits)}</p>
  ${reasons(f.edits)}` : ''}
  ${f.better && f.better !== text ? html`<h4>可以这样写</h4><p class="better" lang="ja">${f.better}</p>` : ''}
  ${f.learn?.length ? html`<h4>值得记住</h4><ul class="learn">${f.learn.map(x => html`<li><span><b lang="ja">${x.w}</b> <span lang="ja" class="r">${x.r}</span>　${x.zh}</span><button class="btn line" data-act="keep" data-arg="${JSON.stringify(x)}">收进生词本</button></li>`)}</ul>` : ''}
</div>`;
