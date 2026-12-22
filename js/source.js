import { html } from './dom.js';
// 出处：每句例文出自哪里，点开就是原文所在的网页
const link = s => s.k === 'a' ? `https://www.aozora.gr.jp/cards/${s.u.replace('/', '/card')}.html` : s.k === 'd' ? 'https://kokkai.ndl.go.jp/txt/' + s.u : s.u;
const label = s => s.k === 'a' ? `${s.w}『${s.h}』` : s.k === 'd' ? `${s.w}　${s.y}　${s.h}` : `${s.h}　第 ${s.p} 页`;
const WHERE = { a: '青空文库', d: '国会会议录', g: '文化厅' };
/** 一行出处；long 时连初出与底本一起写 */
export const cite = (s, long) => s ? html`<p class="src"><a href="${link(s)}" target="_blank" rel="noopener"><span lang="ja">${label(s)}</span></a>${s.f ? html`<span>初出 <span lang="ja">${s.f}</span></span>` : ''}${long && s.b ? html`<span>底本 <span lang="ja">${s.b}</span></span>` : ''}<span>${WHERE[s.k]}</span></p>` : '';
/** 词典收录情况，链接到コトバンク的词条页 */
export const inDict = d => d ? html`<p class="src indict"><span>词典收录</span><a href="${d.url}" target="_blank" rel="noopener"><span lang="ja">${d.in.join('、')}</span></a>${d.first ? html`<span>已知较早用例 <span lang="ja">${d.first.ti}${d.first.y ? `（${d.first.y}）` : ''}</span></span>` : ''}<span>コトバンク</span></p>` : '';
/** 一段对话取自几条发言时，把各自的出处都列出来 */
export const citeAll = x => x.src ? cite(x.src, true) : html`${[...new Map((x.lines || []).filter(l => l.src).map(l => [l.src.u, l.src])).values()].map(s => cite(s, true))}`;
export const srcText = s => s ? label(s) : '';
