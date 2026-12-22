import { AI } from './ai.js';
import { html, dayOf, plusDays, hash, $ } from './dom.js';
import { store, dayTotal, active, streak, stage, waiting } from './store.js';
import { data, talk, sayBtn } from './words.js';
import { pitch, marked, hasKanji } from './jp.js';
import { plan } from './review.js';
import { cite } from './source.js';
import { canCloud } from './cloud.js';
import { CATS, accuracy, startQuiz } from './quiz.js';
// 首页：今天的词、今天要做的事、练习入口

const wordOfDay = () => {
  const l = data.cards.filter(c => c.ex?.length && ['wago', 'keiyou', 'yoji', 'kanyou', 'onoma'].includes(c.d) && c.lv > 1 && [...c.w].length <= 7 && stage(c.id) !== 'done');
  return l.length ? l[hash(dayOf() + 'w') % l.length] : null;
};
const quizCat = () => { // 正确率最低的一类；还没做够的按日期轮换
  const cs = ['语法', '类义', '搭配', '敬语'], seen = cs.map(c => ({ c, ...accuracy(c) })), weak = seen.filter(x => x.n >= 10).sort((a, b) => a.ok / a.n - b.ok / b.n)[0];
  return weak && hash(dayOf()) % 2 ? weak.c : cs[hash(dayOf()) % cs.length];
};
export const tasks = () => {
  const t = dayTotal(dayOf()), p = plan(), qn = Object.entries(t.q).reduce((a, [k, x]) => k === '读解' || k === '听解' ? a : a + x[1], 0), c = quizCat(), first = !['语法', '类义', '搭配', '敬语'].some(k => accuracy(k).n), odd = hash(dayOf() + 'r') % 2, w = [['写作', '#write', '把一句中文译回日语，再和名家原文比'], ['对话', '#talk', '选一个场景，和对方谈成一件事']][hash(dayOf() + 'o') % 3 ? 0 : 1];
  return [
    { k: '复习', t: p.due.length + p.fresh.length ? [p.due.length && `${p.due.length} 张到期`, p.fresh.length && `${p.fresh.length} 个新词`].filter(Boolean).join('，') : t.r ? `已复习 ${t.r} 次` : '今天没有到期的', href: '#review', done: !(p.due.length + p.fresh.length) },
    first ? { k: '摸底', t: '24 道题，先看看短板在哪', act: 'daily', arg: 'test' } : { k: '辨析', t: qn ? `已做 ${qn} 题` : `10 道${CATS[c]}题`, act: 'daily', arg: c, done: qn >= 10 },
    odd ? { k: '精读', t: '读一篇，写一段要約', href: '#read', done: !!t.t.精读 } : { k: '听', t: '听写五句，或听一段对话', href: '#listen', done: (t.t.听写?.[0] || 0) >= 5 || !!t.t.听解 },
    { k: '输出', t: w[2], href: w[1], done: !!(t.t.写作 || t.t.对话) },
  ];
};
const WD = '日一二三四五六';
const week = () => { const d = Array.from({ length: 7 }, (_, i) => { const x = dayOf(plusDays(i - 6) + 1); return { x, n: active(x) }; }), m = Math.max(10, ...d.map(y => y.n)); return html`<ol class="week" aria-label="最近七天的练习次数">${d.map((y, i) => { const [Y, M, D] = y.x.split('-').map(Number); return html`<li><span>${y.n || ''}</span><i style="height:${y.n ? Math.max(6, y.n / m * 72) : 2}px" class="${y.n ? '' : 'nil'}"></i><small>${i === 6 ? '今天' : WD[new Date(Y, M - 1, D).getDay()]}</small></li>`; })}</ol>`; };

export const today = {
  title: '今天',
  render() {
    const w8 = waiting(), c = wordOfDay(), l = tasks(), p = plan(), left = p.due.length + p.fresh.length, s = streak(), T = dayTotal(dayOf()), per = T.r >= 10 && T.s ? T.s / T.r : 0;
    return html`<section class="hero"><div class="hero-in">
      <div class="lead3"><h1>${w8 ? '正在取回你的进度' : left ? html`今天有 <b>${left}</b> 张卡片` : T.r ? '今天的卡片都过完了' : '先学几个新词'}</h1>
        <p>${w8 ? '取到之后就能开始。' : left ? html`${p.due.length ? `${p.due.length} 张该复习了` : '没有到期的'}，${p.fresh.length} 个新词${per ? `，大约 ${Math.max(1, Math.round(left * per / 60))} 分钟` : ''}。${p.dueAll > p.due.length ? `还有 ${p.dueAll - p.due.length} 张排到明天。` : ''}` : T.r ? `复习 ${T.r} 次，记住 ${Math.round(T.ok / T.r * 100)}%。` : ''}</p>
        <p class="row">${w8 ? '' : html`<a class="btn inv" href="#review">${left ? '开始复习' : '多学几个'}</a>`}${s > 1 ? html`<span>连续第 ${s} 天</span>` : ''}</p></div>
      ${c ? html`<div class="wodx"><p class="wz">${c.zh}</p><p lang="ja">${marked(c.ex[0].j)}</p>${cite(c.ex[0].src)}<p class="wn">${talk(c.nu)}</p><button class="lnk" data-act="open" data-arg="${c.id}">看完整词条</button></div>
      <p class="wod" lang="ja" style="--n:${[...c.w].length}">${hasKanji(c.w) ? html`<b>${c.w}</b>${pitch(c.r, c.ac?.[0])}` : html`<b>${pitch(c.w, c.ac?.[0])}</b>`}</p>` : ''}</div></section>
    <div class="band duo"><section><h2>今天的安排</h2><ul class="tasks">${l.map(t => html`<li class="${t.done ? 'done' : ''}">${t.href ? html`<a href="${t.href}">` : html`<button data-act="${t.act}" data-arg="${t.arg}">`}<i aria-hidden="true">${t.done ? '○' : ''}</i><b>${t.k}</b><span>${t.t}</span>${t.done ? html`<small>完成</small>` : ''}${t.href ? html`</a>` : html`</button>`}</li>`)}</ul></section>
      <section><h2>这一周</h2>${week()}</section></div>`;
  },
  onData: () => today.draw(), onSync: () => { if ($('.hero h1')?.textContent.includes('取回')) today.draw(); },
  acts: { daily: c => startQuiz(c === '搭配' ? '搭配+助词+自他+接续+副词呼应' : c) },
};

export const practice = {
  title: '练习',
  render() {
    const acc = c => { const a = c.split('+').map(accuracy).reduce((x, y) => ({ ok: x.ok + y.ok, n: x.n + y.n })); return a.n ? html`<small>${Math.round(a.ok / a.n * 100)}%・${a.n} 题</small>` : ''; };
    const wrong = Object.entries(store.cards).filter(([id, a]) => id[0] === 'q' && a[0] < 8 && a[5]).length;
    const Q = [['语法', '语法', 'N1 核心与论述文体'], ['类义', '类义语', '相近的词，差在哪里'], ['搭配+助词+自他+接续+副词呼应', '搭配与助词', '动词配谁、助词用哪个'], ['敬语', '敬语', '对上、对外、书面怎么说']];
    return html`<div class="band"><h1>练习</h1><div class="shelf">
      <section><b class="tab" lang="ja" aria-hidden="true">辨</b><div><h2>辨析</h2><ul class="picks">${Q.map(([k, t, d]) => html`<li><button data-act="quiz" data-arg="${k}"><strong>${t}</strong><span>${d}</span>${acc(k)}</button></li>`)}</ul>
        <p class="row"><button class="btn line" data-act="quiz" data-arg="mix">混合 10 题</button><button class="btn line" data-act="quiz" data-arg="wrong">重做错题${wrong ? `（${wrong}）` : ''}</button><button class="btn line" data-act="quiz" data-arg="test">摸底 24 题</button><a class="btn line" href="#compare">看类义语讲解</a></p></div></section>
      <section class="one"><b class="tab" lang="ja" aria-hidden="true">読</b><div><h2>精读</h2><p>漱石、太宰、寺田寅彦等名家的原文，可以竖排。计时读完，答设问，写要約。</p></div><a class="btn" href="#read">选一篇</a></section>
      <section class="one"><b class="tab" lang="ja" aria-hidden="true">聴</b><div><h2>听解</h2><p>听写国会发言和小说台词；从戏剧、小说的对话里听出言外之意。</p></div><a class="btn" href="#listen">去听</a></section>
      <section class="one"><b class="tab" lang="ja" aria-hidden="true">書</b><div><h2>写作</h2><p>把名家的句子译回日语、敬语改写、作文。${AI} 用红笔改，逐条讲原因。</p></div><a class="btn" href="#write">去写</a></section>
      <section class="one"><b class="tab" lang="ja" aria-hidden="true">話</b><div><h2>对话</h2><p>客诉、面试、押金、婉拒上司。${canCloud ? '像打电话一样开口谈，也可以打字。' : ''}谈完复盘。</p></div><a class="btn" href="#talk">选场景</a></section>
      <section class="one cloud-only"><b class="tab" lang="ja" aria-hidden="true">材</b><div><h2>读自己的</h2><p>工作邮件、新闻、书的一页：贴文字、贴网址或拍照，AI 带你精读，生词收进生词本。</p></div><a class="btn" href="#material">带材料来</a></section>
      <section class="one"><b class="tab" lang="ja" aria-hidden="true">弱</b><div><h2>弱词短文</h2><p>${AI} 把你最容易忘的词写进一篇短文，你再把词填回去。</p></div><a class="btn" href="#story">写一篇</a></section>
    </div></div>`;
  },
  acts: { quiz: k => startQuiz(k) },
};
