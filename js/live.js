// 正在进行的事（做到一半的题、草稿、对话）和读取数据文件。
// live 只放纯数据：页面更新或误刷新后可以原样接上。
export const live = { drafts: {} };
export const go = r => { const h = '#' + r; if (location.hash === h) dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = h; };

const cache = {};
/** 读取 data/ 下的一个 JSON 文件；onBytes(已收到的字节数) */
export function load(file, onBytes) {
  return cache[file] ||= (async () => {
    const r = await fetch('data/' + file); if (!r.ok) throw new Error(`${file}: ${r.status}`);
    if (!r.body?.getReader || !onBytes) return r.json();
    const rd = r.body.getReader(), dec = new TextDecoder(); let s = '', n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; s += dec.decode(value, { stream: true }); onBytes(n); }
    return JSON.parse(s + dec.decode());
  })().catch(e => { delete cache[file]; throw e; });
}
