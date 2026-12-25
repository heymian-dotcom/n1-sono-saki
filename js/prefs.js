import { $, html, raw, put, toast, dayOf } from './dom.js';
import { store, setPrefs, exportAll, importAll, resetProgress } from './store.js';
import { DECKS, all, data } from './words.js';
import { voiceInfo, voiceOff, canSpeak, say, paint, pace } from './voice.js';
import { plain } from './jp.js';
import { canSync, linked, link, unlink, syncNow, offer, refuse, linkUrl, KEY_URL} from './sync.js';
import { generate } from './vendor/lean-qr.js';
import { canCloud, hasKey, signedIn, openaiKey, claudeKey, sealed, setup, unlock, lock, forget, checkKey, cleanKey, swapKey, isAccount, accountThere, cloudError, CloudError, deviceName, onCloud } from './key.js';
import { abilities, freshModels } from './openai.js';
import { checkBox, checkList, runChecks, forgetChecks } from './selfcheck.js';
const opt = (v, l, cur) => html`<option value="${v}" ${raw(String(cur) === String(v) ? 'selected' : '')}>${l}</option>`;
// 设置
const SY = { ok: canSync ? '已同步。换一台接上的设备，也能接着学。' : '已同步到你的账号，换设备也能接着学。', busy: '正在同步……', soon: '有新的进度，停手十几秒后自动上传。', wait: '正在连接……', retry: '云端没有应答，稍后自动再试。', local: canSync ? '目前只存在这台设备的浏览器里。' : '目前只存在这台设备的浏览器里。建议时常导出备份。' };
const syncText = () => store.lsBad ? store.sync === 'ok' ? '已同步。但这个浏览器存满了，断网时学的会丢。到「记录」里删掉一些读过的材料，或换个浏览器。' : '这里存不下记录，关掉页面就会丢。请先导出备份，或换个浏览器打开。' : store.why || SY[store.sync];
let dl = null; export const initPrefs = async use => { dl = await use('downloads'); };
const when = t => t ? `上次同步 ${new Date(t).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}` : '';
let showQR = false;
/** 二维码画成一张 SVG */
function qr(text) {
  const c = generate(text), n = c.size + 8; let d = '';
  for (let y = 0; y < c.size; y++) for (let x = 0; x < c.size; x++) if (c.get(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return raw(`<svg viewBox="0 0 ${n} ${n}" role="img" aria-label="连接用的二维码" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`);
}
/** 贴钥匙或连接码的地方，出错的原因留在下面，不会自己消失 */
const keyForm = html`<form class="pair" data-submit="link"><input id="gK" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="钥匙或连接码" aria-describedby="gE" placeholder="贴钥匙或连接码"><button class="btn main" id="gGo">接上</button></form>`;
const getKey = html`<a href="${KEY_URL}" target="_blank" rel="noopener">到 GitHub 生成一把钥匙</a>。该填的都替你填好了，拉到最下面点绿色的「Generate token」（弹出确认就再点一次），然后复制那一长串字。`;
const syncView = () => {
  const on = linked(), o = offer(), err = html`<p class="err" id="gE" role="alert"></p>`;
  if (o) return html`<div class="offer"><h3>把这台设备接上？</h3><p>接上后，这台设备的学习记录会和那份记录合在一起，之后自动同步。${o.other ? '这台设备原来接着的是另一份记录，接上后就换成这一份。' : ''}</p><p class="note">只接你自己设备上显示的二维码：接上以后，对方也看得到你的学习记录。</p><p class="row"><button class="btn main" id="gGo" data-act="accept">接上</button><button class="btn line" data-act="decline">不用了</button></p>${err}</div>`;
  if (!on) return html`<p id="sy">${syncText()}</p><p>手机和电脑各学各的，进度自动合在一起，存在你自己的 GitHub 账号里。${canCloud ? '在上面登录账号，就会自动接好；不用 AI 的，也可以只在这里接。' : ''}</p>
    <h3>第一次设置</h3><ol class="steps"><li><p>${getKey}</p></li><li>${keyForm}${err}</li></ol>
    <h3>已经在另一台接好了</h3><p>先在那台的设置里点「接上另一台设备」。</p><ul class="dots"><li>这台是手机：用相机扫那边的二维码。</li><li>这台是电脑：在手机上点「复制连接码」，发给自己，再贴进上面的框里。</li></ul>
    <p class="note">这把钥匙只能读写你账号里的 Gists（GitHub 里放小文件的地方），碰不到你的代码。它只存在你自己设备的浏览器里，不要发给别人。学习记录不会公开列出，但知道网址的人看得到。</p>`;
  if (on.stop) return html`<p id="sy" class="err">${syncText()}</p><ol class="steps"><li><p>${getKey}</p></li><li>${keyForm}${err}</li></ol>
    <p class="row"><button class="btn line" data-act="now">不换钥匙，再试一次</button></p>${bye}`;
  return html`<p id="sy">${syncText()}</p><p class="note" id="syT">${when(on.last)}</p>
    <div class="row"><button class="btn line" data-act="now">马上同步</button><button class="btn line" data-act="qr" aria-expanded="${String(showQR)}">${showQR ? '收起二维码' : '接上另一台设备'}</button></div>
    ${showQR ? html`<div class="qr">${qr(linkUrl())}<p><b>另一台是手机</b>：用相机对准它，点弹出来的链接，再点「接上」。</p><p><b>另一台是电脑</b>：复制连接码，发到那台电脑，贴进它的设置页。</p><button class="btn main" data-act="code">复制连接码</button><p class="note">二维码和连接码里都有你的钥匙，别发给别人。</p></div>` : ''}
    <p><a class="tap" href="https://gist.github.com/${on.gist}" target="_blank" rel="noopener">看看存了什么</a></p>${bye}`;
};
const bye = html`<p class="row"><button class="lnk tap" data-act="unlink">断开这台设备</button><span id="ul2" hidden>断开后不再同步，这台设备上的进度还在。<button class="btn warn" data-act="unlink2">确定断开</button></span></p>`;
/** 重画同步这一块，键盘焦点留在原来的按钮上 */
const redraw = () => {
  const s = $('#syncBox'); if (!s) return; const f = s.contains(document.activeElement) && document.activeElement, at = f && (f.dataset.act ? `[data-act="${f.dataset.act}"]` : f.id && '#' + f.id);
  put(s, syncView()); if (f) (at && $(at, s) || $('button,input,a', s))?.focus({ preventScroll: true });
};
async function connectWith(text) {
  const b = $('#gGo'), say = t => { const e = $('#gE'); if (e) e.textContent = t; }; if (b) { b.disabled = true; b.textContent = '正在连接…'; } say('');
  try { const r = await link(text); showQR = false; redraw(); toast(!r.ok ? '接上了，但进度还没取完，联网后会自动补上' : r.made ? '接上了，已新建一份学习记录' : '接上了，进度已经合在一起'); }
  catch (e) { const now = $('#gGo'); if (now) { now.disabled = false; now.textContent = '接上'; } say(e.message || '没接上，请再试一次。'); if (!e.message) console.error(e); }
}
// —— AI 老师：钥匙和登录 ——
const KEYS = 'https://platform.openai.com/api-keys', CKEYS = 'https://platform.claude.com/settings/keys';
let anew = false, swapping = false, can = null, asking = false; // can：账号里有哪些模型可用
const aiErr = html`<p class="err" id="aE" role="alert"></p>`, userBox = html`<input type="text" name="username" autocomplete="username" value="N1 之后" hidden>`, FACE = () => deviceName() === 'iPhone' ? '面容 ID' : '指纹、面容或设备密码';
const pw = (id, label, kind) => html`<input id="${id}" type="password" autocomplete="${kind}-password" aria-label="${label}" placeholder="${label}">`;
const NEED = { best: ['批改、讲解、精读、诊断', 'gpt-6.3-astra'], ear: ['跟读和发音讲评', 'gpt-6.3-astra'], live: ['语音对话', 'gpt-live-1.2'], speech: ['AI 的自然语音', 'gpt-audio-1.5'] };
const inForm = html`<form class="form" data-submit="aiIn">${userBox}<label>登录密码${pw('aP', '你自己定的密码', 'current')}</label><button class="btn main" id="aGo">登录</button></form>`;
const claudeBox = html`<input id="aC" class="mask" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Claude 钥匙" placeholder="sk-ant-…" form="none"><p class="note" id="aCs" aria-live="polite"></p>`;
const claudeAt = html`<a href="${CKEYS}" target="_blank" rel="noopener">Claude Console</a>`, openaiAt = html`<a href="${KEYS}" target="_blank" rel="noopener">OpenAI 后台</a>`;
const keyBox = html`<input id="aK" class="mask" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="OpenAI 钥匙" placeholder="sk-…" form="none"><p class="note" id="aKs" aria-live="polite"></p>`;
const ghStep = () => linked() && !linked().stop ? html`<li><p>GitHub 已经接好了，这一步不用做。</p></li>` : html`<li><p>${getKey}锁好的钥匙和学习进度都放在那里，别的设备才拿得到。</p><input id="aG" class="mask" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="GitHub 钥匙" placeholder="github_pat_…" form="none"><p class="note" id="aGs" aria-live="polite">${signedIn() ? '' : '先空着也行，那样只有这台设备能用，以后再开成账号。'}</p></li>`;
const pwSteps = go => html`<li><p>定一个登录密码，至少 10 个字符：</p>${userBox}<div class="twin">${pw('aN', '登录密码', 'new')}${pw('aQ', '再输一次', 'new')}</div></li><li><p>点下面的按钮，用${FACE()}建一把通行密钥：</p><button class="btn main" id="aMk">${go}</button></li>`;
const mkErr = html`<p class="err" id="aM" role="alert"></p>`, again = () => html`<p id="aAw" hidden><button class="lnk tap" data-act="aiAnew">密码或通行密钥丢了，重新开一个（旧的作废）</button></p>`;
const aiView = () => {
  if (!hasKey()) return html`<p>批改、讲解、对话、精读用 Claude Opus 5.6，听你发音和语音对话用 OpenAI，都是你自己的账号。钥匙只贴一次，之后在哪台设备都用密码和通行密钥登录。</p>
    <h3>已经有账号</h3>${inForm}${aiErr}<p class="note">通行密钥：苹果设备登录同一个 Apple 账户就有；别的电脑选「使用手机或平板」，用 iPhone 扫码。</p>
    <details class="grp" id="aNew"><summary><b>第一次用：开一个账号</b><span>只要做一次</span></summary>
    <form class="form" data-submit="aiSet"><ol class="steps"><li><p>到 ${claudeAt} 新建一把钥匙（API key），复制后贴在这里：</p>${claudeBox}</li><li><p>想用语音对话、跟读、口述，再到 ${openaiAt}新建一把。不用就空着：</p>${keyBox}</li>${ghStep()}${pwSteps('开账号并登录')}</ol></form>${mkErr}${again()}
    <p class="note">钥匙用你的密码和通行密钥一起加密后，才放进你自己 GitHub 的一个不公开的 gist。就算有人拿到那份文件，少一样也解不开。用 AI 时网页直接连 Claude 和 OpenAI，不经过别的服务器。</p></details>`;
  if (!signedIn()) return html`<p>输入密码，再用${FACE()}验证。两样都对才打得开。</p>${inForm}${aiErr}
    <p class="note">${isAccount() ? '忘了密码，或者通行密钥不见了，就打不开了：先从这台设备登出账号，再重新开一个。' : '忘了密码，或者通行密钥不见了，就打不开了：把它从这台设备删掉，再贴一把新的钥匙。'}</p>${gone()}`;
  const no = openaiKey() && can && Object.entries(NEED)
    .filter(([k]) => !can[k] && !(k === 'best' && claudeKey()));
  return html`<p>已登录。七天没用会自动上锁。</p>
    ${no?.length ? html`<p class="err">你的 OpenAI 账号里还没有这些模型，相关的功能暂时用不了：${no.map(([, [t, m]], i) => `${i ? '；' : ''}${t}（${m}）`).join('')}。</p>` : ''}
    ${swapping ? '' : html`<ul class="tests"><li class="${claudeKey() ? 'yes' : ''}"><b aria-hidden="true">${claudeKey() ? '○' : '—'}</b><span>Claude Opus 5.6：批改、讲解、打字对话、精读、查用例、诊断${claudeKey() ? '' : html`<small>还没有加钥匙，${openaiKey() ? '现在由 GPT-6.3 代做' : '用不了'}</small>`}</span></li><li class="${openaiKey() ? 'yes' : ''}"><b aria-hidden="true">${openaiKey() ? '○' : '—'}</b><span>OpenAI：语音对话、跟读讲评、口述、AI 朗读${openaiKey() ? '' : html`<small>还没有加钥匙，用不了</small>`}</span></li></ul>${claudeKey() && openaiKey() ? '' : html`<p><button class="btn main" data-act="aiSw">加上 ${claudeKey() ? 'OpenAI' : 'Claude'} 钥匙</button></p>`}`}
    ${isAccount() ? html`<p><b>在别的设备登录</b>：打开这个网页，到「设置 → AI 老师」，输入同一个密码，再验证通行密钥。钥匙和学习进度会自动过去。</p>`
    : html`<div class="offer"><h3>开成账号，别的设备也能登录</h3><p>现在钥匙只存在这台设备上。开成账号后，别的设备用密码和通行密钥登录就能用，不用再贴钥匙。</p><form class="form" data-submit="aiSet"><ol class="steps">${ghStep()}${pwSteps('开成账号')}</ol></form>${mkErr}${again()}<p class="note">密码可以用原来那个。会建一把新的通行密钥，叫「N1 之后」。钥匙加密后才放进你自己 GitHub 的不公开 gist，少了密码或通行密钥都解不开。</p></div>`}
    ${sealed() ? '' : html`<p class="note">这个浏览器的通行密钥不能参与加密，所以钥匙只用密码加密，通行密钥用来核对是不是你本人。</p>`}
    ${swapping ? html`<div class="offer"><h3>加钥匙，或换一把</h3><p>不想动的那一格空着。改好后，别的设备上锁再登录一次，就会拿到新的。</p><p><b>Claude</b>：到 ${claudeAt} 新建</p>${claudeBox}<p><b>OpenAI</b>：到 ${openaiAt}新建</p>${keyBox}<form class="form" data-submit="aiSwap">${userBox}<label>登录密码${pw('aP', '你自己定的密码', 'current')}</label><p class="row"><button class="btn main" id="aGo">存好</button><button type="button" class="btn line" data-act="aiSw">不换了</button></p></form>${aiErr}</div>` : ''}
    ${checkList()}
    <p class="row">${checkBox()}${!swapping && claudeKey() && openaiKey() ? html`<button class="btn line" data-act="aiSw">换钥匙</button>` : ''}<button class="btn line" data-act="aiOut">上锁</button></p>${gone()}`;
};
const gone = () => html`<p class="row"><button class="lnk tap" data-act="aiDel">${isAccount() ? '从这台设备登出账号' : '从这台设备删掉钥匙'}</button><span id="aD" hidden>${isAccount() ? '账号还在，随时可以再登录。学习记录不受影响。' : '删掉后要重新贴钥匙才能用 AI，学习记录不受影响。'}<button class="btn warn" data-act="aiDel2">${isAccount() ? '确定登出' : '确定删掉'}</button></span></p>`;
const drawAI = () => { const s = $('#aiBox'); if (s) put(s, aiView()); };
/** 登录后看看账号里有哪些模型，缺的先说清楚 */
async function look() { if (!signedIn() || asking) return; asking = true; try { can = await abilities(); } catch { can = null; } asking = false; if (signedIn() && $('#aiBox') && can && Object.keys(NEED).some(k => !can[k])) drawAI(); }
/** 按钮按下后的一套动作：变灰、出错留字、完成重画 */
async function aiDo(f, busy, done, go = '#aGo', at = '#aE') {
  const b = $(go), was = b.textContent, say = t => { const e = $(at); if (e) e.textContent = t; }; if (b.disabled) return; b.disabled = true; b.textContent = busy; say(''); acting = true;
  try { await f(); acting = false; forgetChecks(); freshModels(); can = null; swapping = anew = false; drawAI(); redraw(); $('#ai')?.scrollIntoView(); toast(typeof done === 'function' ? done() : done); look(); } catch (e) { acting = false; if (b.isConnected) { b.disabled = false; b.textContent = was; } say(cloudError(e)); if (e.code === 'has_account') $('#aAw').hidden = false; if (e.code === 'bad_password') $('#aP')?.select(); if (!e.code && !e.kind) console.error(e); }
}
const typing = () => ['#aC', '#aK', '#aG', '#aP', '#aN', '#aQ'].some(x => $(x)?.value);
let acting = false; onCloud(() => { if (!acting && !typing()) drawAI(); }); // 别的标签页登录或上锁了
/** 钥匙一贴上就问 OpenAI 认不认，不用等到建完通行密钥才发现贴错 */
let tested = '';
async function tryKey() { const typed = () => cleanKey($('#aK')?.value || ''), k = typed(), say = t => { const e = $('#aKs'); if (e && typed() === k) e.textContent = t; }; if (!k || k === tested) return; say('正在问 OpenAI 认不认……'); try { await checkKey(k); tested = k; say('这把钥匙可以用。'); } catch (e) { say(cloudError(e)); } }
let testedC = '';
async function tryClaude() { const typed = () => cleanKey($('#aC')?.value || ''), k = typed(), say = t => { const e = $('#aCs'); if (e && typed() === k) e.textContent = t; }; if (!k || k === testedC) return; say('正在问 Claude 认不认……'); try { await checkKey(k, 'a'); testedC = k; say('这把钥匙可以用。'); } catch (e) { say(cloudError(e)); } }
/** 填好的两把钥匙，没问过的先问一下 */
async function typedKeys() { const o = cleanKey($('#aK')?.value || ''), a = cleanKey($('#aC')?.value || ''); if (a && a !== testedC) { await checkKey(a, 'a'); testedC = a; } if (o && o !== tested) { await checkKey(o); tested = o; } return { o, a }; }
/** GitHub 钥匙一贴上就接好，点按钮时不用等网络 */
let linking = null;
function tryGh() {
  const v = $('#aG')?.value.trim(), say = t => { const e = $('#aGs'); if (e) e.textContent = t; }; if (!v || linking) return linking; say('正在连 GitHub……');
  return linking = link(v).then(async () => { await accountThere().catch(() => {}); say('接好了。'); redraw(); }, e => { say(e.message.replace('再点一次「接上」', '再贴一次')); throw new CloudError('gh'); }).finally(() => { linking = null; });
}
export const prefs = {
  title: '设置',
  render() {
    const p = store.prefs, v = voiceInfo();
    return html`<div class="band narrow"><h1>设置</h1>
      ${canCloud ? html`<section class="set" id="ai"><h2>AI 老师</h2><div id="aiBox" class="set0">${aiView()}</div>
        <label>AI 想多深<select id="pQ" data-p="depth">${[['max', '拉满，每件事都想到最深'], ['fast', '看事情轻重，回得快']].map(([a, b]) => opt(a, b, p.depth))}</select></label><p class="note">两种都用同一个模型。拉满时答得最细，但打字对话每句也要等得久一点；嫌慢就换另一种。</p></section>` : ''}
      ${canSync ? html`<section class="set"><h2>多设备同步</h2><div id="syncBox" class="set0">${syncView()}</div></section>` : ''}
      <section class="set"><h2>每天的量</h2>
        <label>每天新词<select id="pN" data-p="newPerDay">${[0, 5, 8, 12, 16, 20, 30, 50].map(n => opt(n, `${n} 个`, p.newPerDay))}</select></label>
        <label>每天复习上限<select id="pC" data-p="cap">${[60, 100, 150, 200, 300, 9999].map(n => opt(n, n > 999 ? '不限' : `${n} 次`, p.cap))}</select></label>
        <label>希望记住的比例<select id="pK" data-p="keep">${[[.85, '85%，复习少一些'], [.9, '90%'], [.93, '93%'], [.95, '95%，复习明显变多']].map(([a, b]) => opt(a, b, p.keep))}</select></label></section>
      <section class="set"><h2>新词从哪里来</h2><p class="note">选「多」的类别出现得更勤。选「关」就不再出新词，学过的照常复习。</p>
        ${Object.entries(DECKS).map(([d, [t]]) => html`<label>${t}<select id="pd-${d}" data-deck="${d}">${[[0, '关'], [1, '少'], [2, '一般'], [3, '多']].map(([a, b]) => opt(a, b, p.decks[d]))}</select></label>`)}
        <label>先学哪种难度<select id="pL" data-p="level">${[['mix', '掺着来'], [1, '先巩固 N1'], [2, '先学 N1 之上'], [3, '先学书面・文学']].map(([a, b]) => opt(a, b, p.level))}</select></label></section>
      <section class="set"><h2>复习方式</h2>
        <label>作答<select id="pI" data-p="input">${[['type', '打字写出来'], ['flip', '只在心里想，再翻面']].map(([a, b]) => opt(a, b, p.input))}</select></label>
        <label>释义先看<select id="pD" data-p="def">${[['zh', '中文'], ['ja', '日语，点开才有中文']].map(([a, b]) => opt(a, b, p.def))}</select></label>
        <p class="note">打字时没切到日语输入法也行，罗马字会自动当作假名。</p></section>
      <section class="set"><h2>朗读</h2>
        <label>声音<select id="pV" data-p="voice">${opt('auto', '自动', p.voice)}${v.claude ? opt('claude', 'Claude 的声音', p.voice) : ''}${v.system.length ? opt('system', `系统语音（${v.system[0]}）`, p.voice) : ''}${v.pack ? opt('pack', '内置录音', p.voice) : ''}${v.ai ? opt('ai', 'AI 的自然语音', p.voice) : ''}</select></label>
        <label>语速<select id="pR" data-p="rate">${[0.75, 0.9, 1, 1.2].map(n => opt(n, `${n}×`, p.rate))}</select></label>
        <label class="ck"><input type="checkbox" id="pA" data-p="auto" ${raw(p.auto ? 'checked' : '')}>翻到答案时自动朗读例句</label>
        <button class="btn line" data-act="tryVoice">试听</button><p class="note">「自动」会先用内置录音：机器合成，读音逐句校对过，只包含自带的词条、例句、文章和听力。${canCloud ? '登录 AI 后，没有录音的句子由 AI 朗读；也可以全部改用「AI 的自然语音」，更像真人，但偶尔会念错声调。' : ''}选系统语音时，要打开 iPhone 侧面的响铃开关才有声。${canSync ? '用哪种声音，每台设备各设各的。' : ''}</p></section>
      <section class="set"><h2>数据</h2>${canSync ? '' : html`<p id="sy">${syncText()}</p>`}
        <div class="row"><button class="btn line" data-act="backup">导出备份</button><label class="btn line file">导入备份<input type="file" id="pF" accept=".json,.txt,application/json,text/plain"></label><button class="btn line" data-act="anki">导出到 Anki</button></div>
        <p class="row"><button class="lnk warn" data-act="wipe">清空复习进度</button><span id="wq2" hidden><span id="wqT"></span>自建生词和写作记录保留。<button class="btn warn" data-act="wipe2">确定清空</button></span></p></section>
      <section class="set"><h2>关于内容</h2><p>词条的例句、选择题的题干、精读文章、听写和听力对话，都是日本人真实写过、说过的原文，一字未改，每句都附出处，点开就能看到原文所在的页面。</p>
        <p class="note">名家作品取自青空文库（作者去世已满保护期），附初出报刊与底本。现代用例取自国会会议录检索系统中议员与政府官员的公开发言。敬语依据文化审议会答申「敬語の指針」，误用的调查数字依据文化厅「国語に関する世論調査」。词典收录情况链接到コトバンク（デジタル大辞泉、精選版 日本国語大辞典等）；词典释义有版权，这里不转载。</p>
        <p class="note">中文翻译、解说、设问和错误选项由 AI 撰写并核对过，难免有疏漏，请以链接里的原文和词典为准。只有三处日语不是引文，是为练习编写的：敬语改写的原句与参考说法、对话练习的场景与常用句、作文的题目与提示。读音用 JMdict（EDRDG，CC BY-SA 4.0）核对；声调来自 Uros O. 的 Kanjium 数据库（CC BY-SA 4.0）。内置录音由 Open JTalk 与名古屋工业大学 MMDAgent 项目的 Mei 声库（CC BY 3.0）合成。${canCloud ? '批改、讲解、语音对话的对方和「AI 的自然语音」都是 Claude 和 OpenAI 的模型生成的，不是真人。' : ''}复习间隔由 FSRS-6 算法计算。</p></section></div>`;
  },
  mount() {
    look(); if ($('#aiBox')) $('#aiBox').oninput = e => { if (e.target.id === 'aK') { clearTimeout(tryKey.t); tryKey.t = setTimeout(tryKey, 500); } if (e.target.id === 'aC') { clearTimeout(tryClaude.t); tryClaude.t = setTimeout(tryClaude, 500); } if (e.target.id === 'aG') { clearTimeout(tryGh.t); tryGh.t = setTimeout(() => tryGh()?.catch(() => {}), 500); } }; if (canCloud && !isAccount()) accountThere().catch(() => {});
    if (offer()?.same) { refuse(); redraw(); toast('这台设备已经接上了'); }
    for (const e of document.querySelectorAll('[data-p]')) e.onchange = () => { const v = e.type === 'checkbox' ? e.checked : e.value; setPrefs({ [e.dataset.p]: v !== '' && typeof v === 'string' && !isNaN(v) ? +v : v }); if (e.dataset.p === 'voice') paint(); if (e.dataset.p === 'rate') pace(); };
    for (const e of document.querySelectorAll('[data-deck]')) e.onchange = () => setPrefs({ decks: { ...store.prefs.decks, [e.dataset.deck]: +e.value } });
    $('#pF').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { toast(`导入完成，更新了 ${importAll(await f.text())} 条`); prefs.draw(); } catch (x) { toast(x instanceof SyntaxError ? '这个文件不是备份文件' : x.message); } e.target.value = ''; };
  },
  onSync: () => {
    const s = $('#sy'), t = $('#syT'), on = linked(); if ($('#gGo')?.disabled) return; // 正在接上，画面由 connectWith 收尾
    if (canSync && !offer() && !$('#gK')?.value && (!!t !== !!(on && !on.stop) || !!on?.stop !== !!s?.classList.contains('err'))) return redraw();
    if (s) s.textContent = syncText(); if (t) t.textContent = when(on?.last);
  },
  onData: () => { if (!acting && !typing() && !$('#gK')?.value && !$('#gGo')?.disabled) prefs.draw(); }, // 正在填的东西别冲掉
  leave: () => { showQR = false; },
  acts: {
    tryVoice: () => say(sample(), { id: 'try' }).catch(e => { if (e?.code !== 'stopped') toast(voiceOff() ? '你关掉了这个页面的朗读，可以在权限菜单里重新打开' : canSpeak() ? '没能播放，换一种声音试试' : '这台设备上没有可用的日语声音'); }),
    aiSet: () => {
      const a = $('#aN').value, b = $('#aQ').value; if (!signedIn() && !$('#aC').value && !$('#aK').value) return $('#aC').focus(); if ($('#aG') && !$('#aG').value && signedIn()) return $('#aG').focus(); if (!a) return $('#aN').focus();
      aiDo(async () => { clearTimeout(tryGh.t); if ($('#aG')?.value && !(linked() && !linked().stop)) await tryGh(); await setup(await typedKeys(), a, b, anew); tested = testedC = ''; }, '正在上锁……', () => isAccount() ? '账号开好了，已登录' : '锁好了，已登录', '#aMk', '#aM');
    },
    aiAnew: () => { anew = true; $('#aAw').hidden = true; $('#aM').textContent = '好的。再点一次上面的按钮，就会重新开一个。'; },
    aiSw: () => { swapping = !swapping; drawAI(); $(claudeKey() ? '#aK' : '#aC')?.focus(); }, aiSwap: () => { const a = $('#aP').value; if (!$('#aC').value && !$('#aK').value) return $('#aC').focus(); if (!a) return $('#aP').focus(); aiDo(async () => { await swapKey(await typedKeys(), a); tested = testedC = ''; }, '正在存……', '存好了'); },
    aiIn: () => $('#aP').value ? aiDo(() => unlock($('#aP').value), '正在验证……', '已登录') : $('#aP').focus(),
    aiTest: () => runChecks(() => { if (signedIn() && !typing()) drawAI(); }), aiOut: () => { swapping = false; forgetChecks(); lock(); drawAI(); }, aiDel: () => { $('#aD').hidden = false; }, aiDel2: () => { const acc = isAccount(); swapping = false; tested = testedC = ''; forget(); drawAI(); toast(acc ? '已从这台设备登出' : '已从这台设备删掉'); },
    link: () => connectWith($('#gK').value),
    accept: () => connectWith(offer().code), decline: () => { refuse(); redraw(); },
    now: async () => { await syncNow(); toast(store.sync === 'ok' ? '已同步' : syncText()); }, qr: () => { showQR = !showQR; redraw(); },
    code: async () => { try { await navigator.clipboard.writeText(linked().code); toast('已复制，贴到另一台设备的设置页'); } catch { toast('没能复制，请改用二维码'); } },
    unlink: () => { $('#ul2').hidden = false; }, unlink2: () => { unlink(); showQR = false; redraw(); toast('已断开。这台设备上的进度还在'); },
    backup: () => save(`n1-backup-${dayOf()}.json`, exportAll(), '备份'),
    anki: () => save(`n1-anki-${dayOf()}.txt`, '#separator:tab\n#html:true\n#columns:词\t读音\t意思\t日语释义\t语感\t例句\n' + all().map(c => [c.w, c.r, c.zh, c.ja, c.nu, (c.ex || []).map(e => plain(e.j) + (e.z ? `<br><small>${e.z}</small>` : '')).join('<br>')].map(x => (x || '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n'), 'Anki 文件'),
    wipe: () => { $('#wqT').textContent = linked() ? '所有接上的设备，词卡进度都会归零，没法撤销，建议先导出备份。' : '词卡的进度会全部归零。'; $('#wq2').hidden = false; }, wipe2: () => { resetProgress(); $('#wq2').hidden = true; toast('进度已清空'); },
  },
};
/** 试听用的句子，选一句有内置录音的 */
const sample = () => (data.byId?.get?.('wdce6a26') || all().find(c => c.ex?.length)).ex[0].j;
async function save(filename, text, what) {
  if (canSync) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' })); a.download = filename; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); return toast(`${what}已下载`); }
  if (dl) { try { await dl.save({ filename, data: text }); return toast(`${what}已保存`); } catch (e) { if (e.code === 'declined') return; if (e.code === 'rate_limited') return toast('稍等一下再试'); } }
  try { await navigator.clipboard.writeText(text); toast(`这里不能直接下载，${what}的内容已复制，请粘贴到文本文件里保存`); } catch { toast('没能导出，请在电脑浏览器里再试'); }
}
