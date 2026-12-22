import { $, html, put, toast, hideToast, uid, ago } from './dom.js';
import { store, saveItem, dropItem, tally } from './store.js';
import { talk, sayBtn } from './words.js';
import { correct, chat, opening, debrief, aiError, noAI } from './ai.js';
import { feedback, reasons } from './feedback.js';
import { mic, say, hush } from './voice.js';
import { live, load } from './live.js';
import { cite, srcText } from './source.js';
// 写与说：译回原文、敬语改写、作文、角色扮演

let D = null;
const need = async () => { D ||= await load('output.json'); };
const TAB = { h: '译回原文', k: '敬语改写', s: '作文' };
const of = t => D.filter(x => x.type === t), byId = id => D.find(x => x.id === id);
const notesOf = ref => Object.entries(store.notes).filter(([, n]) => n.ref === ref).sort((a, b) => b[1].at - a[1].at);
const W = () => live.write ||= { tab: 'h', id: {}, open: {}, f: {} };
const pickNext = t => { const l = of(t), un = l.filter(x => !notesOf(x.id).length); return (un.length ? un : l)[Math.floor(Math.random() * (un.length || l.length))].id; };
const micBtn = target => html`<button type="button" class="btn line mic-only" data-act="talkIn" data-arg="${target}">口述</button>`;

const task = x => x.type === 'h' ? html`<p class="kind">${x.tag}</p><p class="zhq">${x.zh}</p>`
  : x.type === 'k' ? html`<p class="kind">情境</p><p class="zhq sm">${x.sit}</p><p class="rawq" lang="ja">${x.raw}</p><p class="note">把上面这句改得体。</p>`
  : html`<p class="kind"><span lang="ja">${x.t2}</span>・约 ${x.len} 字</p><h2 lang="ja" class="min">${x.t}</h2><p>${x.zh}</p>${x.quote ? html`<blockquote lang="ja">${x.quote.j}</blockquote><p class="z">${x.quote.z}</p>${cite(x.quote.src, true)}` : ''}${x.p ? html`<blockquote lang="ja">${x.p.join('\n')}</blockquote>${cite(x.src, true)}` : ''}<p class="hintl">可以用上：${x.hint.map((h, i) => html`${i ? '、' : ''}<span lang="ja">${h}</span>`)}</p>`;
const answer = x => x.type === 'h' ? html`<h4>原文</h4><p class="better" lang="ja">${x.orig}${sayBtn(x.orig)}</p>${cite(x.src, true)}${x.alt ? html`<h4>今天更常见的说法</h4><p class="better" lang="ja">${x.alt}</p>` : ''}<h4>值得学的表达</h4><ul class="col" lang="ja">${x.key.map(k => html`<li>${k}</li>`)}</ul><h4>和你的译文比一比</h4><p class="nu">${talk(x.trap)}</p>`
  : x.type === 'k' ? html`<h4>得体的说法</h4>${x.good.map(r => html`<p class="better" lang="ja">${r}</p>`)}<p class="nu">${talk(x.pt)}</p>${x.rule ? html`<h4>官方依据</h4><p lang="ja">${x.rule.j}</p><p class="z">${x.rule.z}</p>${cite(x.rule.src)}` : ''}<h4>真实用例</h4><ul class="ex">${x.phr.map(p => html`<li><p><b lang="ja">${p.w}</b>　${p.zh}</p>${p.ex ? html`<p lang="ja">${p.ex.j}${sayBtn(p.ex.j)}</p><p class="z">${p.ex.z}</p>${cite(p.ex.src)}` : ''}</li>`)}</ul>`
  : html`<h4>自查</h4><ul class="chk">${x.check.map(c => html`<li>${talk(c)}</li>`)}</ul>`;
const brief = x => x.type === 'h' ? `把这句中文译成自然的日语：${x.zh}\n日语原句（${srcText(x.src)}，仅供你对照；学习者的译法不同，只要自然也算对）：${x.orig}`
  : x.type === 'k' ? `情境：${x.sit}\n把这句话改成得体的说法：${x.raw}\n参考：${x.good.join(' / ')}`
  : `写作题（${x.t2}，约 ${x.len} 字）：${x.t}\n说明：${x.zh}${x.quote ? `\n引文：${x.quote.j}` : ''}${x.p ? `\n要概括的原文：${x.p.join('\n')}` : ''}`;

export const write = {
  title: '写作', need,
  enter() { const w = W(); for (const t of 'hks') if (!byId(w.id[t])) w.id[t] = pickNext(t); },
  render() {
    const w = W(), t = w.tab, x = byId(w.id[t]), f = w.f[x.id], old = notesOf(x.id);
    return html`<div class="band"><header class="top2"><h1>写</h1><div class="row seg">${Object.entries(TAB).map(([k, v]) => html`<button data-act="tab" data-arg="${k}" aria-pressed="${String(t === k)}">${v}</button>`)}</div></header>
      <div class="two"><section class="taskc">${task(x)}<p class="row"><button class="lnk" data-act="other">换一题</button><span class="note">${of(t).filter(y => notesOf(y.id).length).length} / ${of(t).length} 题写过</span></p></section>
      <section><textarea id="wIn" class="gen ${t === 's' ? 'tall' : ''}" lang="ja" rows="${t === 's' ? 11 : 4}" data-draft="w-${x.id}" aria-label="你的日语" placeholder="ここに書く">${live.drafts['w-' + x.id] || ''}</textarea>
        <div class="row"><button class="btn main ai-only" data-act="submit" id="wGo">让 Claude 批改</button><button class="btn line" data-act="show">${t === 's' ? '看自查点' : '看参考答案'}</button>${micBtn('wIn')}<span class="note" data-count="wIn"></span></div>${noAI}
        <div id="wOut">${f ? feedback(f.text, f.f) : ''}</div>
        <div class="refs" id="wRef">${w.open[x.id] ? answer(x) : ''}</div>
        ${old.length ? html`<details class="old"><summary>这题以前写过 ${old.length} 次</summary>${old.map(([, n]) => html`<div><p class="note">${ago(n.at)}　${n.f?.grade || ''}</p><p lang="ja">${n.text}</p></div>`)}</details>` : ''}</section></div></div>`;
  },
  leave: () => mic.stop(),
  acts: {
    tab: t => { mic.stop(); W().tab = t; write.draw(); }, other: () => { mic.stop(); const w = W(), a = w.id[w.tab]; let b = a; for (let i = 0; i < 20 && b === a; i++) b = pickNext(w.tab); w.id[w.tab] = b; write.draw(); scrollTo(0, 0); },
    show: () => { const w = W(), id = w.id[w.tab]; w.open[id] = true; keepNote(byId(id), $('#wIn').value.trim(), null); put($('#wRef'), answer(byId(id))); $('#wRef').scrollIntoView({ block: 'nearest' }); },
    async submit(_, b) {
      const w = W(), x = byId(w.id[w.tab]), text = $('#wIn').value.trim(); if (!text) return $('#wIn').focus(); mic.stop();
      const here = () => location.hash === '#write' && W().id[W().tab] === x.id && $('#wOut');
      b.disabled = true; put($('#wOut'), html`<p class="think">Claude 正在拿红笔看……长文章要等上半分钟左右。</p>`); $('#wOut').scrollIntoView({ block: 'center' });
      try {
        const f = await correct({ task: brief(x), text }); w.f[x.id] = { text, f }; if (x.type !== 's') w.open[x.id] = true; keepNote(x, text, f);
        if (!here()) return toast(`批改好了：${(x.type === 'h' ? x.zh : x.type === 'k' ? x.sit : x.t).slice(0, 14)}……`);
        put($('#wOut'), feedback(text, f)); if (w.open[x.id]) put($('#wRef'), answer(x)); $('#wOut').scrollIntoView({ block: 'start' });
      } catch (e) { if (here()) put($('#wOut'), html`<p class="note">${aiError(e)}</p>`); }
      finally { b.disabled = false; }
    },
    talkIn,
  },
};
function keepNote(x, text, f) {
  if (!text) return; const same = notesOf(x.id).find(([, n]) => n.text === text); if (same && !f) return;
  const ok = saveItem('notes', same?.[0] || 'w' + uid(), { kind: 'write', ref: x.id, t: x.type === 'h' ? x.zh : x.type === 'k' ? x.sit : x.t, text, f, at: Date.now() }); if (!ok) toast('这篇太长，只能存在这台设备上'); if (!same) tally({ t: { 写作: [1, 1] } });
}
function talkIn(target, b) {
  if (b.dataset.on) return mic.stop(); const el = $('#' + target), was = el.value; b.dataset.on = 1; b.textContent = '停止口述';
  mic.start(t => { el.value = was + t; el.dispatchEvent(new Event('input', { bubbles: true })); }, () => { delete b.dataset.on; b.textContent = '口述'; }).catch(e => { if (e.code !== 'stopped') toast(e.code === 'not_granted' ? '没有麦克风权限' : '现在不能口述，先打字吧'); });
}

// —— 对话 ——
const T = () => live.talk;
let ctl = null;
const scene = () => T() && (T().own || byId(T().id));
export const conv = {
  title: '对话', need,
  render() {
    const t = T(), s = scene();
    if (!s) return html`<div class="band"><header class="top2"><h1>说</h1><a class="btn line" href="#practice">回到练习</a></header><p class="lead2">选一个场景，和 Claude 演的对方用日语谈。谈完让它复盘。</p>${noAI}
      <ul class="reads scenes">${of('t').map(x => { const n = notesOf(x.id).length; return html`<li><button data-act="scene" data-arg="${x.id}"><h2>${x.t}</h2><p>${x.goal}${n ? html`　<em>谈过 ${n} 次</em>` : ''}</p></button></li>`; })}</ul>
      <details class="grp"><summary><b>自己设一个场景</b><span>把真的要去谈的事先练一遍</span></summary><form data-submit="ownScene" class="form"><label>对方是谁、什么态度<input id="sA" data-draft="sA" value="${live.drafts.sA || ''}" required placeholder="房东，觉得墙上的污渍是我弄的"></label><label>你是谁<input id="sM" data-draft="sM" value="${live.drafts.sM || ''}" required placeholder="准备退租的租客"></label><label>想谈成什么<input id="sG" data-draft="sG" value="${live.drafts.sG || ''}" required placeholder="拿回全部押金"></label><button class="btn main">开始</button></form></details></div>`;
    return html`<div class="band narrow chat"><header><button class="lnk" data-act="quit">← 换场景</button><h1>${s.t}</h1><p><strong>你</strong>　${s.me}</p><p><strong>目标</strong>　${s.goal}</p>${s.keys?.length ? html`<details><summary>可以用的表达</summary><ul class="col" lang="ja">${s.keys.map(k => html`<li>${k}</li>`)}</ul></details>` : ''}</header>
      <ol class="turns" id="turns" aria-live="polite">${s.open ? bub({ j: s.open }) : html`<li class="wait" lang="ja">……</li>`}${t.turns.map(bub)}</ol>
      ${!ctl && t.turns[t.turns.length - 1]?.me && !t.deb ? html`<p><button class="lnk ai-only" data-act="resend">对方还没回，重新发送</button></p>` : ''}
      ${t.deb ? html`<section class="deb"><h2>复盘</h2><p class="lead2">${talk(t.deb.sum)}</p>${t.deb.edits.length ? reasons(t.deb.edits) : ''}${t.deb.lines.length ? html`<h4>母语者会这么说</h4>${t.deb.lines.map(l => html`<p>${l.zh}</p><p class="better" lang="ja">${l.j}${sayBtn(l.j)}</p>`)}` : ''}<div class="row"><button class="btn main" data-act="replay">再谈一次</button><button class="btn line" data-act="quit">换场景</button></div></section>`
      : html`<form data-submit="send" class="composer"><textarea id="cIn" lang="ja" rows="2" data-draft="chat" placeholder="日本語で返す" aria-label="你的回复">${live.drafts.chat || ''}</textarea><div class="row"><button class="btn main" id="cGo">说</button>${micBtn('cIn')}<button type="button" class="btn line" data-act="review" id="cEnd" ${t.turns.some(x => x.me) ? '' : html`disabled`}>结束并复盘</button></div><p id="cMsg" class="note" aria-live="polite"></p></form>`}</div>`;
  },
  leave: () => { ctl?.abort(); mic.stop(); hush(); },
  acts: {
    scene: id => { live.talk = { id, turns: [] }; live.drafts.chat = ''; conv.draw(); scrollTo(0, 0); },
    async ownScene() {
      const v = i => $('#' + i).value.trim(), t = live.talk = { own: { own: true, t: '自设场景', ai: v('sA'), me: v('sM'), goal: v('sG'), open: '', keys: [] }, turns: [] }; conv.draw(); scrollTo(0, 0);
      try { t.own.open = await opening(t.own); } catch (e) { t.own.open = 'はい、何でしょう。'; if (T() === t) toast(aiError(e)); }
      if (T() === t && location.hash === '#talk') { conv.draw(); $('#cIn')?.focus(); }
    },
    quit() {
      const t = T(), s = scene(); ctl?.abort(); mic.stop(); hush(); live.talk = null; conv.draw(); scrollTo(0, 0);
      if (!t.deb && t.turns.some(x => x.me)) { // 没复盘就离开：先存进记录，并允许反悔
        const id = 't' + uid(); saveItem('notes', id, { kind: 'talk', ref: t.id || 'own', t: s.t, turns: [{ j: s.open }, ...t.turns], f: null, at: Date.now() });
        conv.back = () => { dropItem('notes', id); live.talk = t; conv.draw(); }; toast('这段对话存进记录了', { act: 'goBack', label: '接着谈' });
      }
    },
    goBack: () => { conv.back?.(); conv.back = null; hideToast(); }, replay: () => { T().turns = []; T().deb = null; conv.draw(); scrollTo(0, 0); }, talkIn,
    async send() {
      const t = T(), j = $('#cIn').value.trim(); if (!j || ctl || !scene().open) return; mic.stop();
      const last = t.turns[t.turns.length - 1], was = last?.me ? last.j : null; if (last?.me) last.j += '\n' + j; else t.turns.push({ me: true, j }); live.drafts.chat = '';
      if (!await reply(t)) { if (was != null) t.turns[t.turns.length - 1].j = was; else t.turns.pop(); live.drafts.chat = j; if (T() === t && $('#cIn')) { const m = $('#cMsg').textContent; conv.draw(); $('#cMsg').textContent = m; } }
    },
    resend: () => reply(T()),
    async review(_, b) {
      const t = T(), s = scene(); b.disabled = true; $('#cGo').disabled = true; $('#cMsg').textContent = 'Claude 正在回看整段对话……';
      try {
        const d = await debrief(s, [{ j: s.open }, ...t.turns]), S = x => String(x ?? '');
        t.deb = { sum: S(d.sum), edits: (Array.isArray(d.edits) ? d.edits : []).map(e => ({ from: S(e.from), to: S(e.to), type: S(e.type), kind: S(e.kind), why: S(e.why) })), lines: (Array.isArray(d.lines) ? d.lines : []).map(l => ({ zh: S(l.zh), j: S(l.j) })) };
        saveItem('notes', 't' + uid(), { kind: 'talk', ref: t.id || 'own', t: s.t, turns: [{ j: s.open }, ...t.turns], f: t.deb, at: Date.now() }); tally({ t: { 对话: [1, 1] } }); if (location.hash === '#talk') conv.draw();
      } catch (e) { if ($('#cMsg')) { $('#cMsg').textContent = aiError(e); b.disabled = false; $('#cGo').disabled = false; } }
    },
  },
};
/** 让对方回一句；成功返回 true */
async function reply(t) {
  ctl = new AbortController(); conv.draw(); const end = () => scrollTo(0, document.documentElement.scrollHeight);
  const li = document.createElement('li'); li.className = 'wait'; li.lang = 'ja'; li.textContent = '……'; $('#turns').append(li); $('#cGo').disabled = true; end();
  try {
    const r = await chat(scene(), t.turns, { signal: ctl.signal, onText: ({ text }) => { li.className = ''; li.textContent = text; if (li.isConnected) end(); } }); t.turns.push({ j: r.trim() }); ctl = null;
    if (T() === t && $('#turns')) { conv.draw(); $('#cIn')?.focus({ preventScroll: true }); end(); if (store.prefs.auto) say(r).catch(() => {}); } return true;
  } catch (e) { ctl = null; if ($('#cMsg')) $('#cMsg').textContent = aiError(e); return e?.code === 'cancelled'; }
}
const bub = t => html`<li class="${t.me ? 'me' : ''}" lang="ja">${t.j}${t.me ? '' : sayBtn(t.j)}</li>`;
