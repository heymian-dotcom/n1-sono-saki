import { AI, diagnose, aiError } from './ai.js';
import { matView } from './material.js';
import { voiceView } from './write.js';
import { cutIn } from './review.js';
import { $, html, put, dayOf, plusDays, ago, toast, uid } from './dom.js';
import { store, dayTotal, active, streak, stage, isDue, dropItem, saveItem, setCard, state } from './store.js';
import { all, DECKS, talk, setFilter, findWord } from './words.js';
import { CATS, accuracy } from './quiz.js';
import { feedback, reasons } from './feedback.js';
import { go } from './live.js';
// 记录：复习量、到期预告、各类进度、正确率、写作里常犯的错

const md = day => { const [, m, d] = day.split('-').map(Number); return `${m} 月 ${d} 日`; };
const bars = (id, rows, unit) => { const m = Math.max(1, ...rows.map(r => r.n)); return html`<figure class="chart" id="${id}"><figcaption aria-live="off">${rows.some(r => r.n) ? `最多一天 ${m} ${unit}` : '还没有数据'}</figcaption><div class="cols" role="img" aria-label="${rows.map(r => `${r.t} ${r.n}`).join('，')}">${rows.map(r => html`<button tabindex="-1" data-tip="${r.t}：${r.n} ${unit}"><i class="${r.n ? '' : 'nil'}" style="height:${r.n ? Math.max(3, r.n / m * 100) : 1.5}%"></i></button>`)}</div><p class="ax"><span>${rows[0].t}</span><span>${rows[rows.length - 1].t}</span></p></figure>`; };
// —— 弱点诊断：把学习记录整理成文字，交给 AI 看 ——
let asking = false, askErr = '';
function facts() {
  const cards = all(), bad = cards.map(c => [c, store.cards[c.id]]).filter(([, a]) => a?.[6] > 0 && a[0] < 8).sort((x, y) => y[1][6] - x[1][6] || x[1][1] - y[1][1]).slice(0, 40), T = Array.from({ length: 30 }, (_, i) => dayTotal(dayOf(plusDays(i - 29) + 1)));
  const sum = k => T.reduce((a, x) => a + (x[k] || 0), 0), kinds = {}; for (const t of T) for (const [k, v] of Object.entries(t.t)) kinds[k] = (kinds[k] || 0) + v[0];
  const edits = Object.values(store.notes).sort((a, b) => b.at - a.at).slice(0, 25).flatMap(n => (n.f?.edits || []).slice(0, 4).map(e => `[${e.type}・${e.kind}] ${e.from} → ${e.to}：${e.why}`)).slice(0, 50), voice = Object.values(store.notes).filter(n => n.v).sort((a, b) => b.at - a.at).slice(0, 5).map(n => `拍${n.v.beat} 声调${n.v.pitch} 音色${n.v.sound} 停顿${n.v.flow}：${n.v.habit}`);
  return [`最近 30 天：有练习的天数 ${T.filter(x => x.r || Object.keys(x.q).length || Object.keys(x.t).length).length}，复习 ${sum('r')} 次，隔天记住率 ${sum('rr') ? Math.round(sum('rk') / sum('rr') * 100) + '%' : '没有数据'}，学新词 ${sum('n')} 个`,
    `各类练习次数：${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join('、') || '没有'}`,
    `做题正确率：${Object.keys(CATS).concat('读解', '听解').map(c => [c, accuracy(c)]).filter(x => x[1].n).map(([c, a]) => `${CATS[c] || c} ${Math.round(a.ok / a.n * 100)}%（${a.n} 题）`).join('、') || '还没做过'}`,
    `最不稳的词（忘记次数）：${bad.map(([c, a]) => `${c.w}（${DECKS[c.d]?.[0] || '自建'}，忘 ${a[6]} 次）`).join('、') || '没有'}`,
    `写作和对话里被改过的地方：\n${edits.join('\n') || '没有'}`, `语音对话的讲评：\n${voice.join('\n') || '没有'}`].join('\n');
}
const diagView = (id, d) => html`<div class="diag"><p class="lead2">${talk(d.sum)}</p><p class="nu"><b>这一周只盯一件事：</b>${talk(d.focus)}</p>
  <ol class="why">${(d.weak || []).map(w => html`<li><p><b>${w.t}</b></p><p>${talk(w.proof)}</p><p>${talk(w.why)}</p><p>${talk(w.fix)}</p></li>`)}</ol>
  ${d.words?.length ? html`<h4>今天就该重看的词</h4><ul class="chips">${d.words.map(w => { const c = findWord(w); return c ? html`<li><button class="lnk" lang="ja" data-act="open" data-arg="${c.id}">${w}</button></li>` : ''; })}</ul><p><button class="btn" data-act="diagWords" data-arg="${id}">排进今天的复习</button></p>` : ''}
  <h4>七天计划</h4><ol class="days">${(d.week || []).map(x => html`<li>${talk(x)}</li>`)}</ol></div>`;
const lastDiag = () => { const l = Object.entries(store.notes).filter(([, n]) => n.kind === 'diag').sort((a, b) => b[1].at - a[1].at)[0]; return html`<section class="offer cloud-only"><h2>学习诊断</h2>${l ? html`<p class="note">${ago(l[1].at)}</p>${diagView(l[0], l[1].d)}` : html`<p>让 AI 看一遍你的学习记录：卡在哪里，为什么，这一周该怎么练。</p>`}<div class="row"><button class="btn ${l ? 'line' : 'main'} ai-only" data-act="diag" ${asking ? html`disabled` : ''}>${asking ? 'AI 正在翻你的记录……大约一分钟' : l ? '重新诊断' : '帮我诊断'}</button></div><p class="note no-ai-only">先到<a href="#prefs">设置</a>里登录 AI 服务器。</p><p class="err" id="diagE" role="alert">${askErr}</p></section>`; };
export const log = {
  title: '记录',
  render() {
    const past = Array.from({ length: 30 }, (_, i) => { const d = dayOf(plusDays(i - 29) + 1); return { t: i === 29 ? '今天' : md(d), n: active(d), x: dayTotal(d) }; });
    const rr = past.reduce((a, p) => a + p.x.rr, 0), rk = past.reduce((a, p) => a + p.x.rk, 0), cards = all(), st = {}; for (const c of cards) { const s = stage(c.id); (st[c.d] ||= { n: 0, firm: 0, learn: 0 }).n++; if (s === 'firm' || s === 'done') st[c.d].firm++; else if (s === 'learn') st[c.d].learn++; }
    const seen = Object.values(st).reduce((a, x) => a + x.firm + x.learn, 0), firm = Object.values(st).reduce((a, x) => a + x.firm, 0);
    const next = Array.from({ length: 14 }, (_, i) => ({ t: i ? md(dayOf(plusDays(i) + 1)) : '今天', n: 0 })), end = Array.from({ length: 14 }, (_, i) => plusDays(i + 1));
    for (const [id, a] of Object.entries(store.cards)) if (a[5] && a[0] < 8 && !'lc'.includes(id[0])) { const i = end.findIndex(e => a[3] < e); if (i >= 0) next[i].n++; }
    const notes = Object.entries(store.notes).sort((a, b) => b[1].at - a[1].at), err = {}; for (const [, n] of notes) for (const e of n.f?.edits || []) if (e.kind !== '更地道') err[e.type] = (err[e.type] || 0) + 1;
    const errs = Object.entries(err).sort((a, b) => b[1] - a[1]).slice(0, 6), acc = Object.keys(CATS).concat('读解', '听解').map(c => [c, accuracy(c)]).filter(x => x[1].n).sort((a, b) => a[1].ok / a[1].n - b[1].ok / b[1].n);
    return html`<div class="band"><h1>记录</h1>
      <dl class="figs"><div><dt>连续学习</dt><dd>${streak()}<small>天</small></dd></div><div><dt>学过的词</dt><dd>${seen}<small>个</small></dd></div><div><dt>已经记牢</dt><dd>${firm}<small>个</small></dd></div><div><dt>30 天记住率</dt><dd>${rr ? html`${Math.round(rk / rr * 100)}<small>%</small>` : html`<small>复习过几天后显示</small>`}</dd></div></dl>
      ${lastDiag()}
      <div class="duo eq"><section><h2>最近 30 天练了多少</h2>${bars('c1', past, '次')}</section><section><h2>接下来两周到期多少</h2>${bars('c2', next, '张')}</section></div>
      <h2>各类词的进度</h2><p class="key2"><span><i class="s1"></i>记牢了</span><span><i class="s2"></i>学习中</span><span><i class="s3"></i>没学过</span></p>
      <div class="bars deckb">${Object.entries(DECKS).filter(([d]) => st[d]).map(([d, [t]]) => html`<button data-act="deck" data-arg="${d}"><span>${t}</span><i class="stack"><b class="s1" style="width:${st[d].firm / st[d].n * 100}%"></b><b class="s2" style="width:${st[d].learn / st[d].n * 100}%"></b></i><span>${st[d].firm + st[d].learn}/${st[d].n}</span></button>`)}</div>
      <div class="duo eq"><section><h2>做题正确率</h2>${acc.length ? html`<div class="bars">${acc.map(([c, a]) => html`<div><span>${CATS[c] || c}</span><i><b style="width:${a.ok / a.n * 100}%"></b></i><span>${Math.round(a.ok / a.n * 100)}%<small>（${a.n} 题）</small></span></div>`)}</div>` : html`<p class="note">做过题之后，这里会按正确率从低到高排，一眼看出短板。</p>`}</section>
        <section><h2>写作里常犯的错</h2>${errs.length ? html`<div class="bars">${errs.map(([t, n]) => html`<div><span>${t}</span><i><b style="width:${n / errs[0][1] * 100}%"></b></i><span>${n} 处</span></div>`)}</div>` : html`<p class="note">让 ${AI} 批改过几次后，这里会统计你最常错在哪一类。</p>`}</section></div>
      <h2>写过的东西</h2>${notes.length ? html`<ul class="notes" id="nl">${notes.slice(0, 80).map(([id, n]) => html`<li><button data-act="note" data-arg="${id}"><b>${{ write: '写', read: '读', talk: '说', mat: '材', diag: '诊' }[n.kind]}</b><span>${n.t}</span><small>${n.f?.grade || ''}　${ago(n.at)}</small></button></li>`)}</ul>` : html`<p class="note">写作、要約和对话的复盘都会留在这里。</p>`}</div>`;
  },
  onData: () => log.draw(),
  mount() { for (const f of document.querySelectorAll('.chart')) { const c = f.querySelector('figcaption'), was = c.textContent; f.onpointerover = f.onclick = e => { const t = e.target.closest('[data-tip]'); if (t) c.textContent = t.dataset.tip; }; f.onpointerleave = () => { c.textContent = was; }; } },
  acts: {
    async diag() {
      if (asking) return; asking = true; askErr = ''; log.draw();
      try { const d = await diagnose(facts()); asking = false; saveItem('notes', 'g' + uid(), { kind: 'diag', ref: 'diag', t: '学习诊断', at: Date.now(), d }); if (location.hash !== '#log') toast('诊断写好了，到记录页看'); }
      catch (e) { askErr = aiError(e); } asking = false; if (location.hash === '#log') log.draw();
    },
    diagWords(id) { const l = (store.notes[id]?.d?.words || []).map(findWord).filter(Boolean); for (const c of l) { const a = state(c.id); setCard(c.id, a?.[5] ? [a[0] >= 8 ? 2 : a[0], a[1], a[2], Date.now(), ...a.slice(4)] : [2, 0, 0, Date.now(), 0, 0, 0, 0]); cutIn(c.id); } toast(l.length ? `${l.length} 个词排进今天的复习了` : '这些词不在词库里'); },
    deck: d => { setFilter({ d }); go('words'); },
    note(id) {
      const n = store.notes[id], d = $('#sheet'); if (!n) return; d.dataset.note = id;
      put(d, html`<div class="sheet-in"><button class="x" data-act="close" aria-label="关闭">×</button><h2>${n.t}</h2><p class="note">${new Date(n.at).toLocaleString('zh-CN')}</p>
        ${n.kind === 'mat' ? matView(n.d, true) : n.kind === 'diag' ? diagView(id, n.d) : n.kind === 'talk' ? html`<ol class="turns">${n.turns.map(t => html`<li class="${t.me ? 'me' : ''}" lang="ja">${t.j}</li>`)}</ol>${n.f ? html`<p class="lead2">${talk(n.f.sum)}</p>${reasons(n.f.edits || [])}` : html`<p class="note">这段对话没有复盘。</p>`}${n.v ? voiceView({ vr: n.v }) : ''}`
          : html`${n.kind === 'read' ? html`<p>答对 ${n.ok}/${n.n}${n.cpm ? `，每分钟 ${n.cpm} 字` : ''}</p>` : ''}${n.f ? feedback(n.text || n.gist || '', n.f) : html`<p lang="ja" class="better">${n.text || n.gist || ''}</p>`}`}
        <footer class="foot"><button class="btn line warn" data-act="delNote">删除这条</button></footer></div>`); if (!d.open) d.showModal(); d.scrollTop = 0;
    },
  },
};
export const noteActs = { delNote: () => { const d = $('#sheet'); dropItem('notes', d.dataset.note); d.close(); } };
