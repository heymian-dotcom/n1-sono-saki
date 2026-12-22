import { $, html, put, toast } from './dom.js';
import { findUses, aiError } from './ai.js';
import { readPage } from './openai.js';
import { recall, keep } from './memo.js';
import { get, talk, sayBtn } from './words.js';
// 真实用例：上网找到用了这个词的句子，再把原网页取回来，逐字对得上的才给看
const flat = s => s.normalize('NFKC').replace(/[\s\u200b-\u200d\ufeff]/g, '');
export async function verify(items, signal, page = readPage) {
  const pages = new Map(), out = { ok: [], bad: 0 }, seen = new Set();
  await Promise.all(items.map(async x => {
    if (!/^https:\/\//.test(x.url || '') || !x.j || !x.word || !x.j.includes(x.word) || seen.has(flat(x.j))) { out.bad++; return; } seen.add(flat(x.j));
    if (!pages.has(x.url)) pages.set(x.url, page(x.url, signal).catch(e => { if (e?.code === 'cancelled' || e?.code === 'signed_out') throw e; return null; }));
    const p = await pages.get(x.url); if (p && flat(p.all).includes(flat(x.j))) out.ok.push({ ...x, title: p.title || x.title }); else out.bad++;
  }));
  return out;
}
const list = (items, bad) => html`<ul class="ex">${items.map(x => { const i = x.j.indexOf(x.word); return html`<li><p lang="ja">${x.j.slice(0, i)}<b class="key">${x.word}</b>${x.j.slice(i + x.word.length)}${sayBtn(x.j)}</p><p class="z">${x.z}</p>
  <p class="src"><a href="${x.url}" target="_blank" rel="noopener"><span lang="ja">${x.site}「${x.title}」</span></a>${x.date ? html`<span>${x.date}</span>` : ''}<span>已逐字核对原网页</span></p>${x.note ? html`<p class="note">${talk(x.note)}</p>` : ''}</li>`; })}</ul>${bad ? html`<p class="note">另有 ${bad} 句在原网页上对不上，或那个网站不让核对，没有列出来。</p>` : ''}`;
export const evidenceBox = html`<section class="tryit cloud-only ai-only"><h3>网上的真实用例</h3><p class="note">从报纸、杂志、官方网站里找，并回原网页逐字核对。</p><div class="row"><button class="btn" data-act="evidence">查一查</button></div><div id="evOut"></div></section>`;
/** 以前查过的直接显示 */
const busy = new Set(), WAIT = html`<p class="think">正在翻报纸和网站……大约要一分钟。可以先看别的词，查到会留在这里。</p>`;
export async function showEvidence(id) { if (busy.has(id)) { $('[data-act=evidence]').disabled = true; put($('#evOut'), WAIT); return; } const m = await recall('uses:' + id); if (m && $('#sheet').dataset.id === id && $('#evOut')) { const j = await m.json(); put($('#evOut'), list(j.ok, 0)); const b = $('[data-act=evidence]'); if (b) b.textContent = '再查一批'; } }
export const evidenceActs = {
  async evidence(_, b) {
    const id = $('#sheet').dataset.id, c = get(id), here = () => $('#sheet').open && $('#sheet').dataset.id === id && $('#evOut'); if (busy.has(id)) return; busy.add(id); b.disabled = true; put($('#evOut'), WAIT);
    try {
      const r = await findUses(c); if (here()) put(here(), html`<p class="think">找到 ${r.items.length} 句，正在回原网页核对……</p>`);
      const v = await verify(r.items); if (v.ok.length) await keep('uses:' + id, JSON.stringify(v), 'application/json');
      if (here()) { put(here(), v.ok.length ? list(v.ok, v.bad) : html`<p class="note">找到了 ${r.items.length} 句，但都没能在原网页上核对到，所以没有列出来。可以再查一次。</p>`); $('[data-act=evidence]').textContent = '再查一批'; } else toast(v.ok.length ? `「${c.w}」查到 ${v.ok.length} 句真实用例` : `「${c.w}」没有查到能核对的用例`);
    } catch (e) { if (here()) put(here(), html`<p class="note">${aiError(e)}</p>`); } finally { busy.delete(id); if (here()) $('[data-act=evidence]').disabled = false; }
  },
};
