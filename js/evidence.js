import { $, html, put, toast } from './dom.js';
import { findUses, copyUses, openPages, byClaude, PRESS, aiError } from './ai.js';
import { recall, keep } from './memo.js';
import { get, talk, sayBtn } from './words.js';
// 真实用例：上网找到用了这个词的句子，再另外打开原网页抄一遍；两次抄的一字不差、网址也确实打开过，才给看
const flat = s => s.normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/g, ''), bare = u => { try { const x = new URL(u); return x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, ''); } catch { return ''; } };
const press = u => { try { const x = new URL(u); return x.protocol === 'https:' && PRESS.some(d => x.hostname === d || x.hostname.endsWith('.' + d)); } catch { return false; } };
export async function verify(items, seen, copy = copyUses) {
  const opened = new Set(seen.map(bare)), had = new Set(), l = items.filter(x => { const k = flat(x.j || ''), ok = press(x.url) && opened.has(bare(x.url)) && x.word && x.j.includes(x.word) && !had.has(k); had.add(k); return ok; });
  if (!l.length) return { ok: [], bad: items.length };
  const again = [], r = await copy(l, { onSeen: u => again.push(...u) }), went = new Set(again.map(bare)), ok = l.filter((x, i) => went.has(bare(x.url)) && r.pages.some(p => p.n === i + 1 && p.lines.some(t => flat(t).includes(flat(x.j)))));
  return { ok, bad: items.length - ok.length };
}
/** Claude 会把网页原文交回来：直接拿原文逐字比对。没打开过的再开一次 */
const page = s => flat(s.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|\\]/g, ''));
export async function compare(items, pages, open = openPages) {
  const had = new Set(), text = new Map(), add = l => l.forEach(p => text.set(bare(p.url), (text.get(bare(p.url)) || '') + page(p.text))); add(pages);
  const l = items.filter(x => { const k = flat(x.j || ''), ok = press(x.url) && x.word && x.j.includes(x.word) && !had.has(k); had.add(k); return ok; }), more = [...new Set(l.filter(x => !text.has(bare(x.url))).map(x => x.url))];
  if (more.length) add(await open(more).catch(e => { if (e?.code === 'cancelled') throw e; return []; }));
  const ok = l.filter(x => text.get(bare(x.url))?.includes(page(x.j))); return { ok, bad: items.length - ok.length, strict: true };
}
/** 点开就跳到网页里那一句，并标出来 */
const enc = s => encodeURIComponent(s).replace(/-/g, '%2D');
export const jump = (url, j) => url + (url.includes('#') ? '' : '#') + ':~:text=' + (j.length > 50 ? enc(j.slice(0, 14)) + ',' + enc(j.slice(-14)) : enc(j));
const list = (items, bad, strict) => html`<ul class="ex">${items.map(x => { const i = x.j.indexOf(x.word); return html`<li><p lang="ja">${x.j.slice(0, i)}<b class="key">${x.word}</b>${x.j.slice(i + x.word.length)}${sayBtn(x.j)}</p><p class="z">${x.z}</p>
  <p class="src"><a href="${jump(x.url, x.j)}" target="_blank" rel="noopener"><span lang="ja">${x.site}「${x.title}」</span></a>${x.date ? html`<span>${x.date}</span>` : ''}</p>${x.note ? html`<p class="note">${talk(x.note)}</p>` : ''}</li>`; })}</ul><p class="note">${strict ? '每句都和取回来的网页原文逐字比对过。点标题会跳到网页里那一句。' : '这些句子由 AI 分两次打开原网页抄录，两次一字不差。点标题会跳到网页里那一句，可以自己核对。'}</p>${bad ? html`<p class="note">另有 ${bad} 句在原网页上对不上，或网页没能打开，没有列出来。</p>` : ''}`;
export const evidenceBox = html`<section class="tryit cloud-only ai-only"><h3>网上的真实用例</h3><p class="note">从报纸、杂志、官方网站里找，附上原网页，点开就跳到那一句。</p><div class="row"><button class="btn" data-act="evidence">查一查</button></div><div id="evOut"></div></section>`;
/** 以前查过的直接显示 */
const busy = new Set(), WAIT = html`<p class="think">正在翻报纸和网站……要几分钟。可以先看别的词，查到会留在这里。</p>`;
export async function showEvidence(id) { if (busy.has(id)) { $('[data-act=evidence]').disabled = true; put($('#evOut'), WAIT); return; } const m = await recall('uses:' + id); if (m && $('#sheet').dataset.id === id && $('#evOut')) { const j = await m.json(); put($('#evOut'), list(j.ok, 0, j.strict)); const b = $('[data-act=evidence]'); if (b) b.textContent = '再查一批'; } }
export const evidenceActs = {
  async evidence(_, b) {
    const id = $('#sheet').dataset.id, c = get(id), here = () => $('#sheet').open && $('#sheet').dataset.id === id && $('#evOut'); if (busy.has(id)) return; busy.add(id); b.disabled = true; put($('#evOut'), WAIT);
    try {
      const seen = [], pages = [], own = byClaude(), r = await findUses(c, { onSeen: u => seen.push(...u), onPages: l => pages.push(...l) }); if (here()) put(here(), html`<p class="think">找到 ${r.items.length} 句，正在重新打开原网页核对……</p>`);
      const v = await (own ? compare(r.items, pages) : verify(r.items, seen)); if (v.ok.length) await keep('uses:' + id, JSON.stringify(v), 'application/json');
      if (here()) { put(here(), v.ok.length ? list(v.ok, v.bad, v.strict) : html`<p class="note">找到了 ${r.items.length} 句，但都没能在原网页上核对到，所以没有列出来。可以再查一次。</p>`); $('[data-act=evidence]').textContent = '再查一批'; } else toast(v.ok.length ? `「${c.w}」查到 ${v.ok.length} 句真实用例` : `「${c.w}」没有查到能核对的用例`);
    } catch (e) { if (here()) put(here(), html`<p class="note">${aiError(e)}</p>`); } finally { busy.delete(id); if (here()) $('[data-act=evidence]').disabled = false; }
  },
};
