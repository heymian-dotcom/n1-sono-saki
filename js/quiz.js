import { $, html, put, shuffle, plusDays, announce } from './dom.js';
import { store, state, grade, setCard, tally } from './store.js';
import { data, talk, sayBtn } from './words.js';
import { AI, explain, aiError } from './ai.js';
import { live, load, go } from './live.js';
import { cite } from './source.js';
// 选择题：语法、搭配、类义、敬语。答错的题自动排进复习。

export const CATS = { 语法: '语法', 类义: '类义语', 搭配: '搭配', 助词: '助词', 自他: '自他动词', 接续: '接续', 副词呼应: '副词呼应', 敬语: '敬语' };
export const quizData = async () => { if (!data.quiz) { data.quiz = await load('quiz.json'); data.quiz.forEach(q => data.qById.set(q.id, q)); } return data.quiz; };
export const accuracy = c => { let a = 0, b = 0; for (const devs of Object.values(store.log)) for (const x of Object.values(devs)) { const v = x.q?.[c]; if (v) { a += v[0]; b += v[1]; } } return { ok: a, n: b }; };
const wrongIds = () => (data.quiz || []).filter(q => { const a = state(q.id); return a && a[0] < 8 && a[5]; }).map(q => q.id);

/** 一道题的画面。pick 为已选选项（原始下标），order 为显示顺序 */
export const qView = (q, order, pick, act = 'pick') => {
  const done = pick != null, [pre, post] = q.s.split('＿＿');
  return html`<div class="q ${done ? 'done' : ''}">
    <p class="stem" lang="ja">${post == null ? q.s : html`${pre}<span class="gap ${done ? (pick === q.a ? 'ok' : 'no') : ''}">${done ? q.o[q.a] : ''}</span>${post}`}${done && post != null ? sayBtn(q.s.replace('＿＿', q.o[q.a])) : ''}</p>
    ${done && q.z ? html`<p class="z">${q.z}</p>` : ''}${done ? cite(q.src) : ''}
    <ol class="opts">${order.map((i, n) => html`<li class="${done ? (i === q.a ? 'ok' : i === pick ? 'no' : '') : ''}"><button data-act="${act}" data-arg="${i}" ${done ? html`disabled` : ''}><kbd>${n + 1}</kbd><span lang="ja">${q.o[i]}</span>${done ? html`<i aria-hidden="true">${i === q.a ? '○' : i === pick ? '×' : ''}</i><span class="sr">${i === q.a ? '正确答案' : i === pick ? '你选的' : ''}</span>` : ''}</button>${done ? html`<p>${talk(q.why[i])}</p>` : ''}</li>`)}</ol>
  </div>`;
};
export const newOrder = q => shuffle(q.o.map((_, i) => i));
/** 记分并安排复习：做对的不再出现；做错的明天起反复出现，直到间隔超过一个月。返回计数，供撤销 */
export function scoreQ(q, ok) {
  const t = { q: { [q.c]: [ok ? 1 : 0, 1] } }, a = state(q.id); tally(t);
  if (ok && (!a?.[5] || a[0] === 8)) setCard(q.id, [8, 30, 5, 0, Date.now(), (a?.[5] || 0) + 1, 0, 0]);
  else {
    grade(q.id, ok ? 3 : 1); const b = state(q.id);
    if (!ok) setCard(q.id, [2, b[1], b[2], plusDays(1), ...b.slice(4)]); else if (b[1] > 30) setCard(q.id, [8, ...b.slice(1)]);
  }
  return t;
}

export async function startQuiz(kind, n = 10) {
  await quizData(); let pool = data.quiz;
  if (kind === 'wrong') { const w = new Set(wrongIds()); pool = pool.filter(q => w.has(q.id)); }
  else if (kind === 'test') { // 摸底：每类各取几题
    const by = {}; shuffle(pool).forEach(q => (by[grp(q.c)] ||= []).push(q)); pool = Object.values(by).flatMap(l => l.slice(0, 6)); n = 24;
  } else if (kind.startsWith('ids:')) pool = kind.slice(4).split(',').map(i => data.qById.get(i)).filter(Boolean);
  else if (kind !== 'mix') pool = pool.filter(q => kind.split('+').includes(q.c));
  // 没做过的优先，其次是错过的，最后才是做对过的
  const rank = q => { const a = state(q.id); return !a?.[5] ? 0 : a[0] < 8 ? 1 : 2; };
  let ids = shuffle(pool).sort((a, b) => kind === 'test' ? 0 : rank(a) - rank(b)).slice(0, n); ids = kind === 'test' ? shuffle(ids) : ids;
  live.quiz = { kind, ids: ids.map(q => q.id), i: 0, ans: {}, ord: Object.fromEntries(ids.map(q => [q.id, newOrder(q)])) };
  go('quiz');
}
const grp = c => ['语法', '类义', '敬语'].includes(c) ? c : '搭配';

const about = (q, pick) => `${q.s}\n选项：${q.o.join(' / ')}\n正解：${q.o[q.a]}\n解说：${q.why.join(' ')}${pick != null ? `\n学习者选了：${q.o[pick]}${pick === q.a ? '（对）' : '（错）'}` : ''}`;
const result = z => {
  const by = {}; let ok = 0;
  for (const id of z.ids) { const q = data.qById.get(id), g = grp(q.c), r = z.ans[id] === q.a; (by[g] ||= [0, 0])[1]++; if (r) { by[g][0]++; ok++; } }
  const bad = z.ids.filter(id => z.ans[id] !== data.qById.get(id).a), rows = Object.entries(by).sort((a, b) => a[1][0] / a[1][1] - b[1][0] / b[1][1]);
  return html`<div class="band narrow"><h1>${z.kind === 'test' ? '摸底结果' : '做完了'}</h1><p class="big"><b>${ok}</b> / ${z.ids.length}</p>
    ${rows.length > 1 ? html`<div class="bars">${rows.map(([c, [a, b]]) => html`<div><span>${CATS[c]}</span><i><b style="width:${Math.round(a / b * 100)}%"></b></i><span>${a}/${b}</span></div>`)}</div>` : ''}
    ${z.kind === 'test' ? html`<p>${rows[0][1][0] === rows[0][1][1] ? '四类都没有明显短板。直接从词库的「N1 之上」开始就好。' : html`最弱的是<strong>${CATS[rows[0][0]]}</strong>，先从这里练起。`}</p>` : ''}
    ${bad.length ? html`<h3>错了的题</h3><ul class="miss">${bad.map(id => { const q = data.qById.get(id); return html`<li><p lang="ja">${q.s.split('＿＿')[0]}<b class="key">${q.o[q.a]}</b>${q.s.split('＿＿')[1]}</p><p class="z">${talk(q.why[q.a])}</p></li>`; })}</ul><p class="note">这些题会从明天起排进复习。</p>` : ''}
    <div class="row"><button class="btn main" data-act="again">再来 10 题</button><a class="btn line" href="#practice">回到练习</a></div></div>`;
};
export const quiz = {
  title: '做题', focus: true, need: quizData,
  /** 题库更新后，做到一半的旧题可能已经不在了 */
  enter() { const z = live.quiz; if (z && z.ids.some(id => !data.qById.has(id))) { const left = z.ids.filter(id => data.qById.has(id)); z.i = Math.min(left.length, z.ids.slice(0, z.i).filter(id => data.qById.has(id)).length); z.ids = left; } },
  render() {
    const z = live.quiz; if (!z || !z.ids.length) return html`<div class="band narrow"><h1>${z?.kind === 'wrong' ? '没有待重做的错题' : '还没有开始'}</h1><p>${z?.kind === 'wrong' ? '做错的题会自动出现在这里。' : '从练习页选一类题开始。'}</p><a class="btn main" href="#practice">去练习</a></div>`;
    if (z.i >= z.ids.length) return result(z);
    const q = data.qById.get(z.ids[z.i]), p = z.ans[q.id];
    return html`<div class="band narrow"><div class="prog"><a href="#practice" aria-label="退出">×</a><i><b style="width:${z.i / z.ids.length * 100}%"></b></i><span>${z.i + 1}/${z.ids.length}</span></div>
      <p class="kind">${CATS[q.c]}${p != null && q.pt ? html`　<span lang="ja">${q.pt}</span>` : ''}</p>
      ${qView(q, z.ord[q.id], p)}
      ${p != null ? html`<div class="row dock"><button class="btn main" data-act="nextQ" id="nextQ">${z.i + 1 < z.ids.length ? '下一题' : '看结果'}</button>${q.ref ? html`<button class="btn line" data-act="open" data-arg="${q.ref}">看词条</button>` : ''}</div>
        <div class="row ask ai-only"><input id="qAsk" placeholder="还是不明白？问 ${AI}" autocomplete="off"><button class="btn" data-act="askQ">问</button></div><p id="qOut" class="answer" aria-live="polite"></p>` : ''}</div>`;
  },
  acts: {
    pick(i) { const z = live.quiz, q = data.qById.get(z.ids[z.i]); if (z.ans[q.id] != null) return; z.ans[q.id] = +i; scoreQ(q, +i === q.a); quiz.draw(); announce(+i === q.a ? '答对了' : `答错了，应是${q.o[q.a]}`); $('#nextQ')?.focus({ preventScroll: true }); },
    nextQ() { live.quiz.i++; quiz.draw(); scrollTo(0, 0); },
    again: () => startQuiz(live.quiz.kind === 'test' ? 'mix' : live.quiz.kind.startsWith('ids:') ? '类义' : live.quiz.kind),
    async askQ(_, btn) {
      const q = data.qById.get(live.quiz.ids[live.quiz.i]), t = $('#qAsk').value.trim(), out = $('#qOut'); if (!t) return $('#qAsk').focus();
      btn.disabled = true; out.textContent = `${AI} 正在想……`;
      try { await explain(about(q, live.quiz.ans[q.id]), t, { onText: ({ text }) => put(out, talk(text)) }); } catch (e) { out.textContent = aiError(e); } finally { btn.disabled = false; }
    },
  },
  keys(e) {
    const z = live.quiz, id = z?.ids[z.i]; if (!id) return;
    if (/^[1-4]$/.test(e.key) && z.ans[id] == null) { const i = z.ord[id][e.key - 1]; if (i != null) quiz.acts.pick(i); return true; }
  },
};

// —— 类义语讲解 ——
let groups = null;
export const compare = {
  title: '类义语辨析', need: async () => { groups ||= await load('ruigi.json'); await quizData(); },
  render: () => html`<div class="band"><header class="top2"><h1>类义语辨析</h1><a class="btn line" href="#practice">回到练习</a></header>
    <input id="gq" type="search" placeholder="找一个词，例如 わざわざ" autocomplete="off" aria-label="搜索类义语"><div id="gl"></div></div>`,
  mount() { const f = () => put($('#gl'), compare.list($('#gq').value.trim())); $('#gq').oninput = f; f(); },
  list: q => html`${groups.filter(g => !q || g.t.includes(q) || g.sum.includes(q) || g.items.some(x => x.r.includes(q))).map(g => html`<details class="grp"><summary><b lang="ja">${g.t}</b><span>${talk(g.sum)}</span></summary>
    <div class="cmpg">${g.items.map(x => html`<section><h3 lang="ja">${x.w}</h3><p>${talk(x.d)}</p><p lang="ja" class="exl">${x.ex}${sayBtn(x.ex)}</p><p class="z">${x.ez}</p>${cite(x.src)}</section>`)}</div>
    <button class="btn" data-act="grpQuiz" data-arg="${g.qs.join(',')}">做这组的 ${g.qs.length} 道题</button></details>`)}`,
  acts: { grpQuiz: ids => startQuiz('ids:' + ids) },
};
