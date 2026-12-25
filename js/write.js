import { canCloud } from './key.js';
import { $, html, put, toast, hideToast, uid, ago } from './dom.js';
import { store, saveItem, dropItem, tally } from './store.js';
import { talk, sayBtn } from './words.js';
import { AI, correct, chat, opening, debrief, voiceReview, earReady, aiError, noAI } from './ai.js';
import { canCall, startCall } from './call.js';
import { micError } from './record.js';
import { scores } from './shadow.js';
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
let said = ''; const SAID = { '': '口述', on: '停止口述', writing: '正在听写……' }; // 口述进行到哪一步
const micBtn = target => html`<button type="button" class="btn line mic-only" data-act="talkIn" data-arg="${target}" ${said === 'writing' ? html`disabled` : ''}>${SAID[said]}</button>`;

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
        <div class="row"><button class="btn main ai-only" data-act="submit" id="wGo">让 ${AI} 批改</button><button class="btn line" data-act="show">${t === 's' ? '看自查点' : '看参考答案'}</button>${micBtn('wIn')}<span class="note" data-count="wIn"></span></div>${noAI}
        <div id="wOut">${f ? feedback(f.text, f.f) : ''}</div>
        <div class="refs" id="wRef">${w.open[x.id] ? answer(x) : ''}</div>
        ${old.length ? html`<details class="old"><summary>这题以前写过 ${old.length} 次</summary>${old.map(([, n]) => html`<div><p class="note">${ago(n.at)}　${n.f?.grade || ''}</p><p lang="ja">${n.text}</p></div>`)}</details>` : ''}</section></div></div>`;
  },
  leave: () => mic.stop(),
  acts: {
    tab: t => { mic.stop(); W().tab = t; write.draw(); }, other: () => { mic.stop(); const w = W(), a = w.id[w.tab]; let b = a; for (let i = 0; i < 20 && b === a; i++) b = pickNext(w.tab); w.id[w.tab] = b; write.draw(); scrollTo(0, 0); },
    show: () => { const w = W(), id = w.id[w.tab]; w.open[id] = true; keepNote(byId(id), $('#wIn').value.trim(), null); put($('#wRef'), answer(byId(id))); $('#wRef').scrollIntoView({ block: 'nearest' }); },
    async submit(_, b) {
      const w = W(), x = byId(w.id[w.tab]); if (said && mic.later) { b.disabled = true; const why = await mic.stop(); b.disabled = false; if (!['completed', 'silent'].includes(why) || location.hash !== '#write' || byId(W().id[W().tab]) !== x) return; } // 等口述的内容写进来
      const text = $('#wIn').value.trim(); if (!text) return $('#wIn').focus(); mic.stop();
      const here = () => location.hash === '#write' && W().id[W().tab] === x.id && $('#wOut');
      b.disabled = true; put($('#wOut'), html`<p class="think">${AI} 正在拿红笔看……${canCloud ? '想得很细，可能要一两分钟。' : '长文章要等上半分钟左右。'}</p>`); $('#wOut').scrollIntoView({ block: 'center' });
      try {
        const f = await correct({ task: brief(x), text }); w.f[x.id] = { text, f }; if (x.type !== 's') w.open[x.id] = true; keepNote(x, text, f);
        if (!here()) return toast(`批改好了：${(x.type === 'h' ? x.zh : x.type === 'k' ? x.sit : x.t).slice(0, 14)}……`);
        put($('#wOut'), feedback(text, f)); if (w.open[x.id]) put($('#wRef'), answer(x)); $('#wOut').scrollIntoView({ block: 'start' });
      } catch (e) { if (here()) put($('#wOut'), html`<p class="note">${aiError(e)}</p>`); }
      finally { b.disabled = false; }
    },
    talkIn, talkAgain: () => { hideToast(); mic.again(); },
  },
};
function keepNote(x, text, f) {
  if (!text) return; const same = notesOf(x.id).find(([, n]) => n.text === text); if (same && !f) return;
  const ok = saveItem('notes', same?.[0] || 'w' + uid(), { kind: 'write', ref: x.id, t: x.type === 'h' ? x.zh : x.type === 'k' ? x.sit : x.t, text, f, at: Date.now() }); if (!ok) toast('这篇太长，只能存在这台设备上'); if (!same) tally({ t: { 写作: [1, 1] } });
}
function talkIn(target, b) {
  if (said) return mic.stop(); const later = mic.later, key = $('#' + target).dataset.draft, was = $('#' + target).value, box = () => $(`[data-draft="${key}"]`);
  const step = s => { said = s; for (const x of document.querySelectorAll('[data-act=talkIn]')) { x.textContent = SAID[s]; x.disabled = s === 'writing'; } };
  step('on'); // 说完才出文字的，接在输入框当时的内容后面；人已经离开这一页，就记进草稿
  mic.start(t => { const e = box(), v = (later ? e?.value ?? live.drafts[key] ?? '' : was) + t; live.drafts[key] = v; if (e) { e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); } }, why => {
    if (why === 'writing') return step('writing'); step(''); if (!later || why === 'completed' || why === 'stopped') return;
    if (why === 'silent') toast('没有听到人声，再说一次。'); else if (micError({ code: why })) toast(micError({ code: why })); else toast(`没能听写：${aiError({ code: why })}`, { act: 'talkAgain', label: '再试' });
  })?.catch(e => { if (e.code !== 'stopped') toast(e.code === 'not_granted' ? '没有麦克风权限' : '现在不能口述，先打字吧'); });
}

// —— 对话 ——
const T = () => live.talk;
let ctl = null, call = null, tape = null; // call 进行中的通话；tape { of, blob, url } 刚谈完的录音，只留在内存里
const TALKS = [ // 只适合开口谈的场景
  { type: 't', id: 'v-chat', t: '随便聊聊近况', ai: '大学時代からの友人。気さくで話題が豊富。相手の話を面白がって掘り下げ、自分の近況も話す。くだけた普通体で話す。', me: '久しぶりに電話をかけてきた友人', goal: '用自然的常体聊五分钟，互相问到近况，约好下次见面', open: 'もしもし、久しぶり！元気にしてた？', keys: ['〜てる？', 'そういえば', 'まじで？', '〜じゃん', '今度〜しない？'] },
  { type: 't', id: 'v-debate', t: '和你唱反调的同事', ai: '議論好きな同僚。相手が何を言っても、もっともな反論を一つ返す。感情的にはならず、根拠を求める。です・ます体。', me: '在午休时说出自己看法的人', goal: '选一个话题说出立场，被反驳三次以后仍然讲得有理', open: 'お疲れさまです。最近、気になるニュースとかあります？', keys: ['とはいえ', '〜とは限らない', '一理ありますが', '根拠としては', '裏を返せば'] },
];
const scene = () => T() && (T().own || byId(T().id) || TALKS.find(x => x.id === T().id));
export const conv = {
  title: '对话', need,
  enter() { const t = T(); if (t?.call && !call) t.call = null; }, // 刷新过页面，通话已经断了
  render() {
    const t = T(), s = scene();
    if (!s) return html`<div class="band"><header class="top2"><h1>说</h1><a class="btn line" href="#practice">回到练习</a></header><p class="lead2">选一个场景，和 ${AI} 演的对方用日语谈${canCall ? '，可以开口说，也可以打字' : ''}。谈完让它复盘。</p>${noAI}
      <ul class="reads scenes">${[...(canCall ? TALKS : []), ...of('t')].map(x => { const n = notesOf(x.id).length; return html`<li><button data-act="scene" data-arg="${x.id}"><h2>${x.t}</h2><p>${x.goal}${n ? html`　<em>谈过 ${n} 次</em>` : ''}</p></button></li>`; })}</ul>
      <details class="grp"><summary><b>自己设一个场景</b><span>把真的要去谈的事先练一遍</span></summary><form data-submit="ownScene" class="form"><label>对方是谁、什么态度<input id="sA" data-draft="sA" value="${live.drafts.sA || ''}" required placeholder="房东，觉得墙上的污渍是我弄的"></label><label>你是谁<input id="sM" data-draft="sM" value="${live.drafts.sM || ''}" required placeholder="准备退租的租客"></label><label>想谈成什么<input id="sG" data-draft="sG" value="${live.drafts.sG || ''}" required placeholder="拿回全部押金"></label><button class="btn main">开始</button></form></details></div>`;
    return html`<div class="band narrow chat"><header><button class="lnk" data-act="quit">← 换场景</button><h1>${s.t}</h1><p><strong>你</strong>　${s.me}</p><p><strong>目标</strong>　${s.goal}</p>${s.keys?.length ? html`<details><summary>可以用的表达</summary><ul class="col" lang="ja">${s.keys.map(k => html`<li>${k}</li>`)}</ul></details>` : ''}</header>
      ${t.call ? callView(t) : ''}
      <ol class="turns" id="turns" aria-live="${t.call ? 'off' : 'polite'}">${t.voice ? '' : s.open ? bub({ j: s.open }) : html`<li class="wait" lang="ja">……</li>`}${t.turns.map(bub)}</ol>
      ${!ctl && !t.voice && t.turns[t.turns.length - 1]?.me && !t.deb ? html`<p><button class="lnk ai-only" data-act="resend">对方还没回，重新发送</button></p>` : ''}
      ${t.deb ? html`<section class="deb"><h2>复盘</h2><p class="lead2">${talk(t.deb.sum)}</p>${t.deb.edits.length ? reasons(t.deb.edits) : ''}${t.deb.lines.length ? html`<h4>母语者会这么说</h4>${t.deb.lines.map(l => html`<p>${l.zh}</p><p class="better" lang="ja">${l.j}${sayBtn(l.j)}</p>`)}` : ''}${t.vr ? voiceView(t) : ''}<div class="row"><button class="btn main" data-act="replay">再谈一次</button><button class="btn line" data-act="quit">换场景</button></div></section>`
      : t.call ? '' : t.voice ? html`<div class="row"><button class="btn main" data-act="voiceDeb" id="cEnd" ${t.turns.some(x => x.me) ? '' : html`disabled`}>让 AI 复盘</button>${tape?.of === t ? html`<button class="btn line" data-act="playMine" data-arg="0">听自己的录音</button>` : ''}<button class="btn line" data-act="replay">重新谈</button></div><p id="cMsg" class="note" aria-live="polite">${t.turns.some(x => x.me) ? '' : '这次没有听到你说话。'}</p>`
      : html`${canCall && !t.turns.length ? html`<section class="offer ear-only"><h3>开口谈</h3><p>像打电话一样直接说，可以随时插话。谈完会听着你的录音讲评发音和说话方式。</p><div class="row"><button class="btn main" data-act="dial">开始通话</button><label class="mini">对方<select id="cV"><option value="harema" ${live.vo === 'shida' ? '' : html`selected`}>女声</option><option value="shida" ${live.vo === 'shida' ? html`selected` : ''}>男声</option></select></label><label class="ck"><input type="checkbox" id="cS" ${live.slow ? html`checked` : ''}>说慢一点</label></div></section><p class="note ear-only">或者打字谈：</p>` : ''}<form data-submit="send" class="composer ${canCall && !t.turns.length ? 'still' : ''}"><textarea id="cIn" lang="ja" rows="2" data-draft="chat" placeholder="日本語で返す" aria-label="你的回复">${live.drafts.chat || ''}</textarea><div class="row"><button class="btn main" id="cGo">说</button>${micBtn('cIn')}<button type="button" class="btn line" data-act="review" id="cEnd" ${t.turns.some(x => x.me) ? '' : html`disabled`}>结束并复盘</button></div><p id="cMsg" class="note" aria-live="polite"></p></form>`}</div>`;
  },
  leave: () => { ctl?.abort(); mic.stop(); hush(); conv.el?.pause(); call?.end(); },
  acts: {
    dial() {
      const t = T(), s = scene(); if (call || !earReady()) return; hush(); mic.drop(); live.vo = $('#cV').value; live.slow = $('#cS').checked; t.voice = true; t.call = 'connecting'; t.turns = []; t.why = ''; freeTape();
      call = startCall(s, { voice: live.vo, slow: live.slow, on: r => heard(t, r) }); conv.draw(); scrollTo(0, 0);
    },
    hang(_, b) { b.disabled = true; b.textContent = '正在挂断……'; call?.end(); }, mute(_, b) { const m = call?.mute(); b.setAttribute('aria-pressed', String(!!m)); b.textContent = m ? '已静音，点一下恢复' : '静音'; },
    playMine(at) { const a = conv.el ||= new Audio(); if (tape?.of !== T()) return toast('录音只在刚谈完时保留'); hush(); if (a.src !== tape.url) a.src = tape.url; a.currentTime = Math.max(0, +at - .5); a.paused || +at ? a.play().catch(() => toast('没能播放')) : a.pause(); },
    async voiceDeb(_, b) {
      const t = T(), s = scene(), msg = x => { if ($('#cMsg') && T() === t) $('#cMsg').textContent = x; }; b.disabled = true; msg('AI 正在回看整段对话，并听你的录音……要几分钟，可以先去做别的。');
      const turns = t.turns, [d, v] = await Promise.allSettled([debrief(s, turns), tape?.of === t && tape.blob?.size > 3000 ? voiceReview({ scene: s, turns, mine: tape.blob }) : Promise.resolve(null)]);
      if (d.status === 'rejected') { if ($('#cEnd') && T() === t) $('#cEnd').disabled = false; return msg(aiError(d.reason)); }
      t.deb = neat(d.value); t.vr = v.value || null; saveItem('notes', 't' + uid(), { kind: 'talk', ref: t.id || 'own', t: s.t, turns, f: t.deb, ...(t.vr && { v: t.vr }), at: Date.now() }); tally({ t: { 对话: [1, 1] } });
      if (location.hash === '#talk' && T() === t) conv.draw(); else toast('复盘写好了，在「记录」里看'); if (v.status === 'rejected') toast(`发音讲评没有完成：${aiError(v.reason)}`);
    },
    scene: id => { live.talk = { id, turns: [] }; live.drafts.chat = ''; conv.draw(); scrollTo(0, 0); },
    async ownScene() {
      const v = i => $('#' + i).value.trim(), t = live.talk = { own: { own: true, t: '自设场景', ai: v('sA'), me: v('sM'), goal: v('sG'), open: '', keys: [] }, turns: [] }; conv.draw(); scrollTo(0, 0);
      try { t.own.open = await opening(t.own); } catch (e) { t.own.open = 'はい、何でしょう。'; if (T() === t) toast(aiError(e)); }
      if (T() === t && location.hash === '#talk') { conv.draw(); $('#cIn')?.focus(); }
    },
    quit() {
      const t = T(), s = scene(); ctl?.abort(); mic.drop(); hush(); conv.el?.pause(); t.saved = !!call; call?.end(); live.talk = null; conv.draw(); scrollTo(0, 0);
      if (!t.deb && t.turns.some(x => x.me)) { // 没复盘就离开：先存进记录，并允许反悔
        const id = 't' + uid(); saveItem('notes', id, { kind: 'talk', ref: t.id || 'own', t: s.t, turns: t.voice ? t.turns : [{ j: s.open }, ...t.turns], f: null, at: Date.now() });
        conv.back = () => { dropItem('notes', id); t.saved = false; live.talk = t; conv.draw(); }; toast('这段对话存进记录了', { act: 'goBack', label: '接着谈' });
      }
    },
    goBack: () => { conv.back?.(); conv.back = null; hideToast(); }, replay: () => { const { id, own } = T(); live.talk = { ...(own ? { own } : { id }), turns: [] }; freeTape(); conv.draw(); scrollTo(0, 0); }, talkIn, talkAgain: () => { hideToast(); mic.again(); },
    async send() {
      const t = T(); if (ctl || !scene().open) return; if (said && mic.later) { $('#cGo').disabled = true; const why = await mic.stop(); if (T() !== t || !$('#cIn')) return; $('#cGo').disabled = false; if (!['completed', 'silent'].includes(why)) return; } // 等口述的内容写进来
      const j = $('#cIn').value.trim(); if (!j || ctl || !scene().open) return; mic.stop();
      const last = t.turns[t.turns.length - 1], was = last?.me ? last.j : null; if (last?.me) last.j += '\n' + j; else t.turns.push({ me: true, j }); live.drafts.chat = '';
      if (!await reply(t)) { if (was != null) t.turns[t.turns.length - 1].j = was; else t.turns.pop(); live.drafts.chat = j; if (T() === t && $('#cIn')) { const m = $('#cMsg').textContent; conv.draw(); $('#cMsg').textContent = m; } }
    },
    resend: () => reply(T()),
    async review(_, b) {
      const t = T(), s = scene(); mic.drop(); b.disabled = true; $('#cGo').disabled = true; $('#cMsg').textContent = `${AI} 正在回看整段对话……`;
      try {
        t.deb = neat(await debrief(s, [{ j: s.open }, ...t.turns]));
        saveItem('notes', 't' + uid(), { kind: 'talk', ref: t.id || 'own', t: s.t, turns: [{ j: s.open }, ...t.turns], f: t.deb, at: Date.now() }); tally({ t: { 对话: [1, 1] } }); if (location.hash === '#talk') conv.draw();
      } catch (e) { if ($('#cMsg')) { $('#cMsg').textContent = aiError(e); b.disabled = false; $('#cGo').disabled = false; } }
    },
  },
};
const neat = d => { const S = x => String(x ?? ''); return { sum: S(d.sum), edits: (Array.isArray(d.edits) ? d.edits : []).map(e => ({ from: S(e.from), to: S(e.to), type: S(e.type), kind: S(e.kind), why: S(e.why) })), lines: (Array.isArray(d.lines) ? d.lines : []).map(l => ({ zh: S(l.zh), j: S(l.j) })) }; };
// —— 开口谈 ——
const freeTape = () => { conv.el?.pause(); if (tape?.url) URL.revokeObjectURL(tape.url); tape = null; };
const clock = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const callView = t => html`<section class="call"><p><b id="callT">${t.call === 'on' ? '通话中' : '正在接通……'}</b></p><div class="row"><button class="btn main" data-act="hang">挂断</button>${t.call === 'on' ? html`<button class="btn line" data-act="mute" aria-pressed="false">静音</button>` : ''}</div><p class="note">最好戴耳机。直接说日语就行，说到一半可以停下来想。最长半小时，发音讲评听前 11 分钟。</p></section>`;
export const voiceView = t => html`<section class="vr"><h2>发音和说话方式</h2>${scores(t.vr)}<p class="lead2">${talk(t.vr.sum)}</p>${t.vr.moments?.length ? html`<ol class="why">${t.vr.moments.map(m => html`<li><p><span lang="ja">${m.said}</span> ${tape?.of === t ? html`<button class="lnk" data-act="playMine" data-arg="${Math.max(.1, +m.at || .1)}">听 ${clock(+m.at || 0)}</button>` : ''}</p><p>${talk(m.why)}</p><p>${talk(m.how)}</p></li>`)}</ol>` : ''}
  ${t.vr.good?.length ? html`<h4>说得好的地方</h4><ul class="dots">${t.vr.good.map(g => html`<li>${talk(g)}</li>`)}</ul>` : ''}${t.vr.habit ? html`<p class="nu">${talk(t.vr.habit)}</p>` : ''}<p class="note">这部分是 AI 听着录音判断的，会有误差。</p></section>`;
/** 通话中每来一点字幕、或状态改变时 */
function heard(t, r) {
  if (r.state === 'on' || r.state === 'connecting') { const first = t.call !== r.state; t.call = r.state; t.turns = r.turns; if (T() !== t || location.hash !== '#talk') return; const end = innerHeight + scrollY > document.documentElement.scrollHeight - 220, keys = $('.chat header details')?.open; // 往上翻着看目标时，不把画面拉走
    if (first) { conv.draw(); if (keys) $('.chat header details').open = true; } else { put($('#turns'), html`${t.turns.map(x => html`<li class="${x.me ? 'me' : ''}" lang="ja">${x.j}</li>`)}`); if (end) scrollTo(0, document.documentElement.scrollHeight); } if (first && r.state === 'on') tick(); return; }
  call = null; t.call = null; if (r.turns.length) t.turns = r.turns; if (r.mine) tape = { of: t, blob: r.mine, url: URL.createObjectURL(r.mine) };
  t.why = r.state === 'failed' ? r.code === 'cancelled' ? '' : micError(r) || aiError(r) : ENDED[r.code] || ''; if (r.state === 'failed') t.voice = false;
  if (t.why && (T() !== t || location.hash !== '#talk')) toast(t.why);
  if (T() !== t) { if (!t.saved && t.turns.some(x => x.me)) saveItem('notes', 't' + uid(), { kind: 'talk', ref: t.id || 'own', t: (t.own || byId(t.id) || TALKS.find(x => x.id === t.id)).t, turns: t.turns, f: null, at: Date.now() }); return; }
  if (location.hash === '#talk') { conv.draw(); if (t.why) $('#cMsg').textContent = t.why; $('#cEnd')?.scrollIntoView({ block: 'center' }); }
}
const ENDED = { net: '网络断了，通话中断。', expired: '通话时间到了，已经自动挂断。', limit: '聊满半小时，已经自动挂断。', mic_lost: '麦克风被系统收走了，通话已结束。', refused: 'OpenAI 因为谈话内容中断了这次通话。' };
const tick = () => { if (!call) return; const e = $('#callT'); if (e) e.textContent = call.cut() ? '麦克风被系统暂停了' : `通话中 ${clock(call.sec())}`; setTimeout(tick, 1000); };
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
