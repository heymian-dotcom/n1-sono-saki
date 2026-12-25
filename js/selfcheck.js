import { html } from './dom.js';
import { respond, earOn, speech, transcribe, audioPart } from './openai.js';
import { aiError, ask, byClaude } from './ai.js';
import { testCall, canCall } from './call.js';
// 逐项试一次：哪项能用、哪项不能用、为什么，一眼看清
const ANS = { type: 'object', additionalProperties: false, required: ['title'], properties: { title: { type: 'string' } } };
const JOBS = [
  ['批改和讲解', () => ask('「はい」と答えてください。', { effort: 'low', schema: ANS })],
  ['打字对话', () => ask('「はい」とだけ答えてください。', { effort: 'low', level: 'quick' })],
  ['AI 朗读', async box => { if (!earOn()) throw { code: 'need_openai' }; box.voice = (await speech('今日はいい天気ですね。')).blob; }],
  ['听发音', async box => { if (!box.voice) throw { code: 'skip' }; await respond({ level: 'ear', effort: 'low', input: [{ role: 'user', content: [{ type: 'input_text', text: 'この音声の言葉をそのまま書いてください。' }, await audioPart(box.voice)] }] }); }],
  ['口述', async box => { if (!box.voice) throw { code: 'skip' }; if (!await transcribe(box.voice)) throw { code: 'empty_completion' }; }],
  ['上网查用例', () => ask('NHKニュースのトップページ https://www3.nhk.or.jp/news/ を開いて、一番上の見出しを title に書いてください。', { effort: 'low', schema: ANS, domains: ['nhk.or.jp'] })],
  ['语音对话', () => { if (!earOn()) throw { code: 'need_openai' }; if (!canCall) throw { code: 'skip' }; return testCall(); }],
];
let rows = null, busy = false;
export const checkBox = () => html`<button class="btn line" data-act="aiTest" ${busy ? html`disabled` : ''}>${busy ? '正在逐项试……' : '检查每项功能'}</button>`;
export const checkList = () => rows ? html`<ul class="tests" aria-live="polite">${JOBS.map(([t], i) => { const r = rows[i]; const who = i < 2 || i === 5 ? byClaude() ? 'Claude Opus 5.6' : 'GPT-6.3' : 'OpenAI'; return html`<li class="${r ? r.ok ? 'yes' : 'no' : ''}"><b aria-hidden="true">${r ? r.ok ? '○' : '×' : '…'}</b><span>${t}　<small class="who">${who}</small>${r && !r.ok ? html`<small>${r.why}</small>` : ''}</span></li>`; })}</ul>${busy ? '' : html`<p class="note">${rows.every(r => r.ok) ? '每项都能用。' : '有不能用的，把这一页截图发给帮你做网页的 Claude，就能知道哪里要改。'}</p>`}` : '';
/** redraw：重画设置里的这一块 */
export async function runChecks(redraw) {
  if (busy) return; busy = true; rows = []; redraw(); const box = {};
  await Promise.all([[0], [1], [2, 3, 4], [5], [6]].map(async line => { for (const i of line) { // 朗读的声音给后两项用
    try { await JOBS[i][1](box); rows[i] = { ok: true }; } catch (e) {
      const raw = [e?.status, e?.code, e?.detail].filter(Boolean).join(' ').slice(0, 220);
      rows[i] = { ok: false, why: e?.code === 'skip' ? '前一项没成功，或浏览器不支持，没有试。' : `${aiError(e)}（${raw || e?.message || '没有说明'}）` }; if (!e?.code) console.error(e);
    }
    redraw();
  } }));
  busy = false; redraw();
}
export const forgetChecks = () => { if (!busy) rows = null; };
