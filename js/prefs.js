import { $, html, raw, toast, dayOf } from './dom.js';
import { store, setPrefs, exportAll, importAll, resetProgress } from './store.js';
import { DECKS, all, data } from './words.js';
import { voiceInfo, voiceOff, canSpeak, say, paint } from './voice.js';
import { plain } from './jp.js';
// 设置
const opt = (v, l, cur) => html`<option value="${v}" ${raw(String(cur) === String(v) ? 'selected' : '')}>${l}</option>`;
const SY = { ok: '已同步到你的账号，换设备也能接着学。', busy: '正在同步……', wait: '正在连接……', retry: '云端没有应答，稍后自动再试。', local: '目前只存在这台设备的浏览器里。建议时常导出备份。' };
const syncText = () => store.lsBad && store.sync === 'local' ? '这里存不下记录，关掉页面就会丢。请先导出备份，或换个浏览器打开。' : store.why || SY[store.sync];
let dl = null; export const initPrefs = async use => { dl = await use('downloads'); };
export const prefs = {
  title: '设置',
  render() {
    const p = store.prefs, v = voiceInfo();
    return html`<div class="band narrow"><h1>设置</h1>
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
        <label>声音<select id="pV" data-p="voice">${opt('auto', '自动', p.voice)}${v.claude ? opt('claude', 'Claude 的声音', p.voice) : ''}${v.system.length ? opt('system', `系统语音（${v.system[0]}）`, p.voice) : ''}${v.pack ? opt('pack', '内置录音', p.voice) : ''}</select></label>
        <label>语速<select id="pR" data-p="rate">${[0.75, 0.9, 1, 1.2].map(n => opt(n, `${n}×`, p.rate))}</select></label>
        <label class="ck"><input type="checkbox" id="pA" data-p="auto" ${raw(p.auto ? 'checked' : '')}>翻到答案时自动朗读例句</label>
        <button class="btn line" data-act="tryVoice">试听</button><p class="note">内置录音是机器合成的，声调可靠，但不如真人自然，只包含自带的词条、例句、文章和听力。</p></section>
      <section class="set"><h2>数据</h2><p id="sy">${syncText()}</p>
        <div class="row"><button class="btn line" data-act="backup">导出备份</button><label class="btn line file">导入备份<input type="file" id="pF" accept=".json,.txt,application/json,text/plain"></label><button class="btn line" data-act="anki">导出到 Anki</button></div>
        <p class="row"><button class="lnk warn" data-act="wipe">清空复习进度</button><span id="wq2" hidden>词卡的进度会全部归零，自建生词和写作记录保留。<button class="btn warn" data-act="wipe2">确定清空</button></span></p></section>
      <section class="set"><h2>关于内容</h2><p>词条的例句、选择题的题干、精读文章、听写和听力对话，都是日本人真实写过、说过的原文，一字未改，每句都附出处，点开就能看到原文所在的页面。</p>
        <p class="note">名家作品取自青空文库（作者去世已满保护期），附初出报刊与底本。现代用例取自国会会议录检索系统中议员与政府官员的公开发言。敬语依据文化审议会答申「敬語の指針」，误用的调查数字依据文化厅「国語に関する世論調査」。词典收录情况链接到コトバンク（デジタル大辞泉、精選版 日本国語大辞典等）；词典释义有版权，这里不转载。</p>
        <p class="note">中文翻译、解说、设问和错误选项由 AI 撰写并核对过，难免有疏漏，请以链接里的原文和词典为准。只有三处日语不是引文，是为练习编写的：敬语改写的原句与参考说法、对话练习的场景与常用句、作文的题目与提示。读音用 JMdict（EDRDG，CC BY-SA 4.0）核对；声调来自 Uros O. 的 Kanjium 数据库（CC BY-SA 4.0）。内置录音由 Open JTalk 与名古屋工业大学 MMDAgent 项目的 Mei 声库（CC BY 3.0）合成。复习间隔由 FSRS-6 算法计算。</p></section></div>`;
  },
  mount() {
    for (const e of document.querySelectorAll('[data-p]')) e.onchange = () => { const v = e.type === 'checkbox' ? e.checked : e.value; setPrefs({ [e.dataset.p]: v !== '' && typeof v === 'string' && !isNaN(v) ? +v : v }); if (e.dataset.p === 'voice') paint(); };
    for (const e of document.querySelectorAll('[data-deck]')) e.onchange = () => setPrefs({ decks: { ...store.prefs.decks, [e.dataset.deck]: +e.value } });
    $('#pF').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { toast(`导入完成，更新了 ${importAll(await f.text())} 条`); prefs.draw(); } catch (x) { toast(x instanceof SyntaxError ? '这个文件不是备份文件' : x.message); } e.target.value = ''; };
  },
  onSync: () => { const s = $('#sy'); if (s) s.textContent = syncText(); },
  onData: () => prefs.draw(),
  acts: {
    tryVoice: () => say('その言い回し、ちょっと腑に落ちないんですよね。', { id: 'try' }).catch(e => { if (e?.code !== 'stopped') toast(voiceOff() ? '你关掉了这个页面的朗读，可以在权限菜单里重新打开' : canSpeak() ? '没能播放，换一种声音试试' : '这台设备上没有可用的日语声音'); }),
    backup: () => save(`n1-backup-${dayOf()}.json`, exportAll(), '备份'),
    anki: () => save(`n1-anki-${dayOf()}.txt`, '#separator:tab\n#html:true\n#columns:词\t读音\t意思\t日语释义\t语感\t例句\n' + all().map(c => [c.w, c.r, c.zh, c.ja, c.nu, (c.ex || []).map(e => plain(e.j) + (e.z ? `<br><small>${e.z}</small>` : '')).join('<br>')].map(x => (x || '').replace(/[\t\n]/g, ' ')).join('\t')).join('\n'), 'Anki 文件'),
    wipe: () => { $('#wq2').hidden = false; }, wipe2: () => { resetProgress(); $('#wq2').hidden = true; toast('进度已清空'); },
  },
};
async function save(filename, text, what) {
  if (dl) { try { await dl.save({ filename, data: text }); return toast(`${what}已保存`); } catch (e) { if (e.code === 'declined') return; if (e.code === 'rate_limited') return toast('稍等一下再试'); } }
  try { await navigator.clipboard.writeText(text); toast(`这里不能直接下载，${what}的内容已复制，请粘贴到文本文件里保存`); } catch { toast('没能导出，请在电脑浏览器里再试'); }
}
