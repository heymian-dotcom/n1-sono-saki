import { $, html, put, shuffle, dayOf, span, toast, plusDays, announce } from './dom.js';
import { store, state, isDue, isNew, grade, putBack, preview, dayTotal, setCard, tally, waiting } from './store.js';
import { data, get, head, bodyView, newQueue, sayBtn, talk } from './words.js';
import { cloze, judge, norm, sameReading, hasKanji, marked } from './jp.js';
import { quizData, qView, newOrder, scoreQ, CATS } from './quiz.js';
import { say } from './voice.js';
import { AI, explain, aiError } from './ai.js';
import { live } from './live.js';
import { cite } from './source.js';
// 复习：到期的词卡、错题和今天的新词混在一起

const isQ = id => id?.[0] === 'q';
export function plan() {
  const t = dayTotal(dayOf()), end = plusDays(1);
  const due = Object.keys(store.cards).filter(id => isDue(id, end) && (isQ(id) ? !data.quiz || data.qById.has(id) : get(id))).sort((a, b) => state(a)[3] - state(b)[3]);
  const room = Math.max(0, store.prefs.cap - t.r - t.e), take = due.slice(0, room); // 到期的占满上限时，先不加新词
  const fresh = newQueue(Math.max(0, Math.min(store.prefs.newPerDay - t.n, room - take.length)));
  return { due: take, fresh, dueAll: due.length, did: t.r, didNew: t.n };
}
/** 复习的题型：第一次认，第二次就要在句子里写出来，读音隔几次考一回 */
function pickMode(c) {
  const n = state(c.id)?.[5] || 0, cz = c.ex?.some(e => cloze(e.j)), kj = hasKanji(c.w) && c.d !== 'bunpou' && c.r;
  if (c.d === 'nandoku') return n % 3 === 2 && cz ? 'cloze' : 'yomi';
  if (n === 0) return 'flip';
  if (c.d === 'bunpou' || c.d === 'doukei') return cz ? 'cloze' : 'flip';
  if (kj && (n % 4 === 2 || !cz && n % 2)) return 'yomi';
  return cz ? 'cloze' : 'flip';
}
const exOf = c => { const l = (c.ex || []).map((_, i) => i).filter(i => cloze(c.ex[i].j)); return l.length ? l[(state(c.id)?.[5] || 0) % l.length] : 0; };

async function startReview() {
  let p = plan();
  if (p.due.some(isQ)) {
    await quizData(); // 题目改版后已经不存在的错题，搁置掉，免得永远挂着「到期」
    const lost = Object.keys(store.cards).filter(id => isQ(id) && state(id)[0] < 8 && !data.qById.has(id));
    if (lost.length) { lost.forEach(id => setCard(id, [9, ...state(id).slice(1)])); p = plan(); }
  }
  const due = shuffle(p.due), q = [], every = p.fresh.length ? Math.max(1, Math.floor(due.length / p.fresh.length)) : 0;
  let f = 0; due.forEach((id, i) => { q.push(id); if (every && (i + 1) % every === 0 && f < p.fresh.length) q.push(p.fresh[f++]); });
  live.review = { q: [...q, ...p.fresh.slice(f)], done: 0, ok: 0, log: [], cur: null, at: Date.now(), miss: [], day: dayOf() };
  advance();
}
/** 别的设备刚复习过的、刚标了「已掌握」的，不再考 */
const stale = id => (state(id)?.[0] ?? 0) >= 8 || !isDue(id) && !isNew(id);
function advance() {
  const R = live.review;
  for (;;) {
    const id = R.q.shift(); if (!id) { R.cur = null; return; }
    if (stale(id)) continue;
    if (isQ(id)) { const q = data.qById.get(id); if (!q) continue; R.cur = { id, mode: 'q', ord: newOrder(q), show: false }; return; }
    const c = get(id); if (!c) continue;
    R.cur = { id, mode: pickMode(c), x: exOf(c), show: false, at: Date.now() }; return;
  }
}

const HINT = { flip: '意思、语感、怎么用，先在心里说一遍', yomi: '写出读音', cloze: '填进句子里，注意活用' };
const front = (c, k) => {
  const e = c.ex?.[k.x], typed = store.prefs.input === 'type';
  if (k.mode === 'cloze') {
    const z = cloze(e.j);
    return html`<p class="ask1" lang="ja">${z.pre}<span class="gap">${k.hint ? html`<em>${[...(e.a || z.key)].slice(0, k.hint).join('')}</em>` : ''}</span>${z.post}</p><p class="z">${e.z}</p>
      <p class="clue"><strong>${c.d === 'bunpou' ? '语法' : '词'}</strong>${c.zh}</p>${typed ? answerBox('这里填什么？') : ''}`;
  }
  return html`<h2 class="ask2" lang="ja">${c.w}</h2>${e ? html`<p class="ctx" lang="ja">${marked(e.j)}</p>` : ''}${k.mode === 'yomi' && typed ? answerBox('よみ') : ''}`;
};
const answerBox = ph => html`<form data-submit="check" class="ansbox"><input id="ans" lang="ja" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${ph}" aria-label="${ph}"><button class="btn main">核对</button></form>`;
const G = [[1, '忘了'], [2, '吃力'], [3, '记得'], [4, '轻松']];

const verdict = (c, k) => {
  const e = c.ex?.[k.x], right = k.mode === 'yomi' ? c.r : cloze(e.j).key;
  return { yes: k.alt ? `对。更规范的读法是「${c.r}」` : k.other ? `对，这个说法也成立。原句用的是「${right}」` : '对了', form: `词想对了，这里的形式应是「${right}」`, near: `「${k.typed}」意思相近，有时也说得通；这张卡练的是「${right}」`, no: `应是「${right}」` }[k.res];
};
const verdictLine = (c, k) => k.res == null ? '' : html`<p class="res ${k.res}"><b aria-hidden="true">${{ yes: '○', no: '×' }[k.res] || '△'}</b><span>${talk(verdict(c, k))}${k.res !== 'yes' && k.res !== 'near' && k.typed ? html`<small>你写的是 <span lang="ja">${k.typed}</span></small>` : ''}</span></p>
  ${k.mode === 'cloze' && k.res !== 'yes' && k.typed ? html`<p class="ai-only"><button class="lnk" data-act="why">我写的「${k.typed}」行不行？问 ${AI}</button></p><p id="whyOut" class="answer" aria-live="polite"></p>` : ''}`;
const suggest = (c, k) => { // 预选哪个按钮；靠提示写出来的不算记得
  if (!k.res) return 0; const all = [...(c.ex?.[k.x]?.a || '')].length;
  if (k.hint) return k.res === 'yes' && k.hint < all ? 2 : 1;
  return { yes: 3, form: 2, near: 2, no: 1 }[k.res];
};
const back = (c, k) => {
  const e = c.ex?.[k.x], p = preview(c.id), sug = suggest(c, k), first = isNew(c.id);
  return html`${verdictLine(c, k)}
    ${k.mode === 'cloze' ? html`<p class="ask1" lang="ja">${marked(e.j)}${sayBtn(e.j)}</p><p class="z">${e.z}</p>${cite(e.src)}` : k.mode === 'flip' && e ? html`<p class="ctx" lang="ja">${marked(e.j)}${sayBtn(e.j)}</p><p class="z">${e.z}</p>${cite(e.src)}` : ''}
    <div class="card">${head(c)}${bodyView(c, { skipEx: k.mode === 'yomi' ? -1 : k.x })}</div>
    <div class="grades" role="group" aria-label="评分">${G.map(([g, t]) => html`<button data-act="rate" data-arg="${g}" class="g${g} ${g === sug ? 'sug' : ''}"><b>${t}</b><small>${g === 1 ? '稍后再考' : span(p[g - 1].iv)}</small></button>`)}</div>
    <p class="row under">${first ? html`<button class="lnk" data-act="known">早就会了，别再出现</button>` : ''}<button class="lnk" data-act="open" data-arg="${c.id}">造句、提问</button><button class="lnk" data-act="off">搁置这张</button></p>`;
};

const finish = R => { const miss = [...new Set(R.miss)]; return html`<div class="band narrow"><h1>${R.done ? '这一轮复习做完了' : '现在没有要复习的'}</h1>
  ${R.done ? html`<p class="big"><b>${R.ok}</b> / ${R.done}</p><p>${miss.length ? `${miss.length} 个还不稳，明天再考一次。` : '一个都没忘。'}</p>` : html`<p>今天的量已经完成。想多学，可以加几个新词，或者去做题、读一篇文章。</p>`}
  ${miss.some(id => !isQ(id)) ? html`<ul class="chips">${miss.map(id => get(id) ? html`<li><button class="lnk" lang="ja" data-act="open" data-arg="${id}">${get(id).w}</button></li>` : '')}</ul>` : ''}
  <div class="row"><a class="btn main" href="#practice">去练习</a><button class="btn line" data-act="moreNew">再学 5 个新词</button>${R.log.length ? html`<button class="btn line" data-act="undo">撤销上一张</button>` : ''}</div></div>`; };

const note = (R, e) => { R.log.push(e); if (R.log.length > 30) R.log.shift(); };
const fresh = k => ({ ...k, show: false, res: null, hint: 0, typed: '', pick: null, at: Date.now() });
export const review = {
  title: '复习', focus: true,
  need: () => { const R = live.review; return R && [R.cur?.id, ...R.q].some(isQ) ? quizData() : null; },
  enter() {
    const R = live.review; if (waiting()) return;
    if (!R?.cur || R.day !== dayOf() || (store.prefs.u > R.at && store.prefs.u !== R.seen && (R.seen = store.prefs.u, R.plan !== planKey()))) return startReview().then(() => { live.review.plan = planKey(); });
    if (!R.cur.show && stale(R.cur.id)) advance();
  },
  render() {
    if (waiting()) return html`<div class="band narrow"><h1>正在取回你的进度</h1><p class="think">取到之后就能开始。</p></div>`;
    const R = live.review; if (!R) return html``; if (!R.cur) return finish(R);
    const k = R.cur, n = R.done + R.q.length + 1, top = html`<div class="prog"><a href="#today" aria-label="退出">×</a><i><b style="width:${R.done / n * 100}%"></b></i><span>剩 ${R.q.length + 1}</span><button class="lnk" data-act="undo" ${R.log.length ? '' : html`disabled`}>撤销</button></div>`;
    if (isQ(k.id)) { const q = data.qById.get(k.id); return html`<div class="band narrow">${top}<p class="kind">错题重做・${CATS[q.c]}</p>${qView(q, k.ord, k.pick)}${k.pick != null ? html`<div class="row dock"><button class="btn main" data-act="nextCard" id="nextQ">继续</button></div>` : ''}</div>`; }
    const c = get(k.id); if (!c) { advance(); return review.render(); }
    const typed = store.prefs.input === 'type' && k.mode !== 'flip';
    return html`<div class="band narrow">${top}<p class="kind">${isNew(k.id) && !k.show ? '新词・' : ''}${HINT[k.mode]}</p>
      ${k.show ? back(c, k) : html`${front(c, k)}<p class="row under">${typed ? html`<button class="lnk" data-act="reveal">想不起来，看答案</button>` : html`<button class="btn main wide" data-act="reveal" id="rev">看答案</button>`}${k.mode === 'cloze' ? html`<button class="lnk" data-act="hint">提示一个假名</button>` : ''}</p>`}</div>`;
  },
  mount() { const k = live.review?.cur; if (!k) return; if (!k.show) { $('#ans')?.focus(); $('#rev')?.focus({ preventScroll: true }); } else $('.grades .sug')?.focus({ preventScroll: true }); },
  onSync: () => { if ($('main .think') && !waiting()) review.enter()?.then?.(review.draw) ?? review.draw(); },
  /** 复习到一半，这张卡在别处被复习过或标为已掌握：换下一张 */
  onData() { const R = live.review; if (R?.cur && !isQ(R.cur.id) && stale(R.cur.id)) { advance(); review.draw(); } },
  acts: {
    check() {
      const k = live.review.cur, c = get(k.id), v = $('#ans').value.trim(); if (!v) return;
      if (k.mode === 'yomi') { k.alt = !sameReading(v, c.r) && (c.r2 || []).some(r => sameReading(v, r)); k.res = k.alt || sameReading(v, c.r) ? 'yes' : 'no'; }
      else { const e = c.ex[k.x]; k.res = judge(v, c, e); k.other = k.res === 'yes' && c.d === 'bunpou' && ![norm(cloze(e.j).key), norm(e.a)].some(x => [norm(v), norm(v, true)].includes(x)); }
      k.typed = v; k.show = true; review.draw(); announce(verdict(c, k)); speakBack(c, k);
    },
    reveal() { const k = live.review.cur; k.show = true; if (k.mode !== 'flip' && store.prefs.input === 'type') k.res = 'no'; review.draw(); speakBack(get(k.id), k); },
    hint() { const k = live.review.cur, v = $('#ans')?.value; k.hint = (k.hint || 0) + 1; review.draw(); if (v && $('#ans')) $('#ans').value = v; },
    rate(g) {
      const R = live.review, k = R.cur, id = k?.id; g = +g; if (!k?.show || isQ(id)) return;
      const s = Math.min(90, Math.round((Date.now() - (k.at || Date.now())) / 1000)), { prev, t } = grade(id, g), all = { ...t, s }; tally(all);
      note(R, { id, prev, t: all, cur: fresh(k), ok: g > 1, done: 1, miss: g === 1 });
      R.done++; if (g > 1) R.ok++; else { R.miss.push(id); R.q.splice(Math.min(R.q.length, 5 + Math.floor(Math.random() * 3)), 0, id); }
      advance(); review.draw(); scrollTo(0, 0);
    },
    async why(_, b) {
      const k = live.review.cur, c = get(k.id), e = c.ex[k.x], z = cloze(e.j), out = $('#whyOut'); b.disabled = true; out.textContent = `${AI} 正在想……`;
      try { await explain(`句子：${z.pre}＿＿${z.post}（${e.z}）\n标准答案：${z.key}\n学习者填的：${k.typed}`, `学习者填的「${k.typed}」放在这个空里行不行？如果也说得通，请明说，并讲它和「${z.key}」的差别；如果不行，说清是意思、搭配、活用还是语域的问题。`, { onText: ({ text }) => put(out, talk(text)) }); }
      catch (x) { out.textContent = aiError(x); b.disabled = false; }
    },
    undo() {
      const R = live.review, l = R.log.pop(); if (!l) return;
      if (R.cur && R.cur.id !== l.id) R.q.unshift(R.cur.id); if (l.miss) { const i = R.q.lastIndexOf(l.id); if (i >= 0) R.q.splice(i, 1); R.miss.splice(R.miss.lastIndexOf(l.id), 1); }
      if (l.added) R.q = R.q.filter(x => x !== l.added);
      putBack(l.id, l.prev); if (l.t) tally(l.t, -1); if (l.done) R.done--; if (l.ok) R.ok--; R.cur = l.cur; review.draw(); scrollTo(0, 0);
    },
    known: () => skip([8, 60, 5, 0, Date.now(), 0, 0, 0], '不再出现'),
    off() { const a = state(live.review.cur.id) || [0, 0, 0, 0, 0, 0, 0, 0]; skip([9, ...a.slice(1)], '已搁置'); },
    pick(i) {
      const R = live.review, k = R.cur, q = data.qById.get(k.id); if (k.pick != null) return;
      const prev = [...state(k.id)], ok = +i === q.a, t = scoreQ(q, ok); tally({ e: 1 });
      note(R, { id: k.id, prev, t: { ...t, e: 1 }, cur: fresh(k), ok, done: 1, miss: !ok }); R.done++; if (ok) R.ok++; else R.miss.push(k.id);
      k.pick = +i; k.show = true; review.draw(); announce(ok ? '答对了' : `答错了，应是${q.o[q.a]}`); $('#nextQ')?.focus({ preventScroll: true });
    },
    nextCard() { advance(); review.draw(); scrollTo(0, 0); },
    moreNew() { const l = newQueue(5); if (!l.length) return toast('选中的分类里没有新词了，去设置里多开几类'); live.review.q.push(...l); advance(); review.draw(); },
  },
  keys(e) {
    const k = live.review?.cur; if (!k) return;
    if (isQ(k.id)) { if (/^[1-4]$/.test(e.key) && k.pick == null && k.ord[e.key - 1] != null) { review.acts.pick(k.ord[e.key - 1]); return true; } return; }
    if (k.show && /^[1-4]$/.test(e.key)) { review.acts.rate(e.key); return true; }
    if (!k.show && e.key === ' ' && $('#rev')) { review.acts.reveal(); return true; }
    if (e.key === 'z') { review.acts.undo(); return true; }
  },
};
const planKey = () => JSON.stringify([store.prefs.newPerDay, store.prefs.cap, store.prefs.decks, store.prefs.level]);
/** 标为已掌握或搁置：可撤销；跳过的是新词，就再补一个 */
function skip(to, msg) {
  const R = live.review, k = R.cur, id = k.id, wasNew = isNew(id), prev = state(id) ? [...state(id)] : null; setCard(id, to);
  let added = null; R.q = R.q.filter(x => x !== id);
  if (wasNew && R.q.filter(x => isNew(x)).length + dayTotal(dayOf()).n < store.prefs.newPerDay) { added = newQueue(R.q.length + 1).find(x => !R.q.includes(x)) || null; if (added) R.q.push(added); }
  note(R, { id, prev, cur: fresh(k), added }); advance(); review.draw(); toast(msg, { act: 'undo', label: '撤销' });
}
function speakBack(c, k) { if (store.prefs.auto) say(k.mode === 'yomi' || !c.ex?.[k.x] ? c.w : c.ex[k.x].j).catch(() => {}); }
/** 「今天就学」：正在复习就插到下一张 */
export function cutIn(id) { const R = live.review; if (R?.cur && R.day === dayOf()) R.q = [id, ...R.q.filter(x => x !== id)]; }
