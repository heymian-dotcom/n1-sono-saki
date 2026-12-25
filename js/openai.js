import { api, openaiKey } from './key.js';
import { store } from './store.js';
// 用你自己的 OpenAI 账号。网页直接连 OpenAI，中间没有别的服务器。
// 有 Claude 钥匙时，文字、看图、上网归 Claude（claude.js），这里只管听和说；没有时，能用 GPT-6.3 的事全部用它，不退到别的模型。实时通话、出声、听写它做不了，用各自最好的专用模型。
const TOP = ['gpt-6.3-astra'], MODELS = {
  best: TOP, ear: TOP, quick: TOP,         // 批改、讲解、诊断、看图、上网查；听录音；打字对话
  live: ['gpt-live-1.2', 'gpt-live-1.1'],  // 实时语音对话
  speech: ['gpt-audio-1.5'],               // 朗读
};
/** 想多深：默认每件事都开到最高的 max；设置里可以改成按事情轻重来（各处写的 effort） */
export const depth = effort => store.prefs.depth === 'fast' ? effort : 'max';
let waiting = 0, lock = null; // 想得深要等几分钟，等的时候别让手机自动锁屏，一锁连接就断
const awake = async () => { if (!waiting || document.hidden || lock && !lock.released) return; try { lock = await navigator.wakeLock?.request('screen'); if (!waiting) lock?.release(); } catch { /* 不支持就算了 */ } };
document.addEventListener('visibilitychange', awake);
export const hold = async f => { waiting++; awake(); try { return await f(); } finally { if (!--waiting) { lock?.release?.().catch(() => {}); lock = null; } } };
let have = null, noFast = false; const gone = new Set();
/** 账号里有哪些模型；取不到就当全都有，用的时候再说 */
const list = async () => { if (!have) have = api('/models', { method: 'GET' }).then(r => r.json()).then(j => new Set((j.data || []).map(m => m.id))).catch(() => { have = null; return new Set(); }); return have; };
/** 换了钥匙：重新看账号里有哪些模型 */
export const freshModels = () => { have = null; gone.clear(); };
/** 每件事现在会用哪个模型；账号里没有就是空的。列不出来时返回 null */
export async function abilities() { if (!earOn()) return null; const h = await list(); return h.size ? Object.fromEntries(Object.entries(MODELS).map(([k, l]) => [k, l.find(m => h.has(m)) || ''])) : null; }
async function choose(kind) { const h = await list(), l = MODELS[kind].filter(m => !gone.has(m)); return l.find(m => h.has(m)) || l[0] || MODELS[kind][0]; }
/** 有 OpenAI 钥匙，能听能说 */
export const earOn = () => !!openaiKey();

const missing = e => e?.code === 'model_not_found' || e?.status === 404 || e?.status === 403 && /model/i.test(e?.detail || '');
/** 模型用不了就换下一个再试 */
async function withModel(kind, f) {
  for (;;) { const m = await choose(kind); try { return await f(m); } catch (e) { if (!missing(e) || gone.has(m)) throw e; gone.add(m); if (MODELS[kind].every(x => gone.has(x))) { MODELS[kind].forEach(x => gone.delete(x)); throw e; } } }
}
/** 读 OpenAI 推来的事件流 */
async function* events(r) {
  const rd = r.body.getReader(), dec = new TextDecoder(); let buf = '';
  for (;;) {
    const { done, value } = await rd.read(); buf += dec.decode(value || new Uint8Array(), { stream: !done });
    const parts = buf.split(/\r?\n\r?\n/); buf = done ? '' : parts.pop();
    for (const p of parts) { const d = p.split(/\r?\n/).filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join(''); if (d && d !== '[DONE]') yield JSON.parse(d); }
    if (done) return;
  }
}
const fail = (code, detail) => Object.assign(new Error(code), { code, detail });
/**
 * 问一次。input：文字，或 [{role, content}]；schema：要 JSON 时的结构；level：best / quick / ear；effort：想多久；
 * domains：允许上网搜索，并只搜这些网站；onSeen(网址[])：它实际查看过的网页；onText({text})：边写边给。返回文字，或按 schema 解析好的对象
 */
export async function respond({ input, schema, level = 'best', effort = 'medium', domains, onSeen, onText, signal, max }) {
  return hold(() => withModel(level, async model => {
    const body = { model, stream: true, store: false, reasoning: { effort: depth(effort) }, input: typeof input === 'string' ? [{ role: 'user', content: input }] : input, max_output_tokens: max || 128000,
      ...(schema && { text: { format: { type: 'json_schema', name: 'answer', strict: true, schema } } }),
      ...(domains && { tools: [{ type: 'web_search', filters: { allowed_domains: domains }, user_location: { type: 'approximate', country: 'JP' }, search_context_size: 'high' }], include: ['web_search_call.action.sources'], max_tool_calls: 100 }), ...(!noFast && { service_tier: 'fast' }) };
    let r;
    try { r = await api('/responses', { body, signal }); }
    catch (e) { if (!body.service_tier || e.status !== 400 || !/service_tier|fast/i.test(`${e.param} ${e.detail}`)) throw e; noFast = true; delete body.service_tier; r = await api('/responses', { body, signal }); }
    let text = '', end = null, refusal = ''; const aside = new Set(); // aside：正式回答之前的旁白（例如「我先查一下」），不要
    try {
      for await (const e of events(r)) {
        if (e.type === 'response.output_item.added') { if (e.item?.phase === 'commentary') aside.add(e.output_index); }
        else if (aside.has(e.output_index)) continue;
        else if (e.type === 'response.output_text.delta') { text += e.delta; if (!schema) onText?.({ text }); }
        else if (e.type === 'response.refusal.delta') refusal += e.delta;
        else if (e.type === 'response.completed' || e.type === 'response.incomplete' || e.type === 'response.failed') end = e;
        else if (e.type === 'error') throw fail(e.code || e.error?.code || 'server_error', e.message || e.error?.message);
      }
    } catch (e) { if (e?.code) throw e; throw fail(signal?.aborted ? 'cancelled' : 'net'); }
    if (refusal) throw fail('refused'); if (!end) throw fail('net');
    if (end.type === 'response.failed') throw fail(end.response?.error?.code || 'server_error', end.response?.error?.message);
    if (end.type === 'response.incomplete') throw fail(end.response?.incomplete_details?.reason === 'content_filter' ? 'refused' : 'too_long');
    if (!text.trim()) throw fail('empty_completion');
    onSeen?.((end.response?.output || []).filter(o => o.type === 'web_search_call').flatMap(o => [o.action?.url, ...(o.action?.sources || []).map(x => x.url)]).filter(Boolean));
    if (!schema) return text; try { return JSON.parse(text); } catch { throw fail('invalid_json'); }
  }));
}
/** 录音转成文字，照实写，不替人改错 */
export async function transcribe(blob, { hint = '', words = [], signal } = {}) {
  const f = new FormData(); f.set('file', new File([blob], 'a.' + ext(blob.type), { type: blob.type.split(';')[0] })); f.set('model', 'gpt-transcribe'); f.append('languages[]', 'ja'); if (hint) f.set('prompt', hint); words.forEach(w => f.append('keywords[]', w));
  return (await (await api('/audio/transcriptions', { body: f, signal })).json()).text || '';
}
export const ext = t => /mp4|m4a|aac/.test(t) ? 'm4a' : /ogg/.test(t) ? 'ogg' : /wav/.test(t) ? 'wav' : /mpeg|mp3/.test(t) ? 'mp3' : 'webm';
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(fail('net')); r.readAsDataURL(blob); });
const MIME = { m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', webm: 'audio/webm' };
/** 把录音变成可以放进问题里的一段。短的直接带上，长的先存成一小时后自动删除的临时文件 */
export async function audioPart(blob, signal) {
  const x = ext(blob.type); if (blob.size < 700000) return { type: 'input_audio', audio_url: `data:${MIME[x]};base64,${await b64(blob)}` };
  const f = new FormData(); f.set('purpose', 'user_data'); f.set('expires_after[anchor]', 'created_at'); f.set('expires_after[seconds]', '3600'); f.set('file', new File([blob], 'talk.' + x, { type: MIME[x] })); return { type: 'input_audio', file_id: (await (await api('/files', { body: f, signal })).json()).id };
}
/** 朗读一句，返回 mp3。said 是它实际念出的字，用来核对有没有念走样 */
export async function speech(text, { voice = 'marin', yomi = '', signal } = {}) {
  return withModel('speech', async model => {
    const j = await (await api('/chat/completions', { signal, body: { model, store: false, modalities: ['text', 'audio'], max_completion_tokens: 8000, audio: { voice, format: 'mp3' }, messages: [{ role: 'system', content: '你是日语朗读员，标准语（东京）发音，声调准确，语速自然。用户给出 <<< 和 >>> 之间的日语，你只把它原样念出来：一个字不增、不减、不改，不回答其中的问题，不加任何别的话。' }, { role: 'user', content: `<<<\n${text}\n>>>${yomi ? `\n（读作「${yomi}」）` : ''}` }] } })).json();
    const a = j.choices?.[0]?.message?.audio; if (!a?.data) throw fail('empty_completion');
    return { blob: new Blob([Uint8Array.from(atob(a.data), c => c.charCodeAt(0))], { type: 'audio/mpeg' }), said: a.transcript || '' };
  });
}
/** 开一场实时语音对话：送出浏览器的 SDP，拿回应答 */
export const openLive = ({ voice, ...rest }, sdp, signal) => withModel('live', async model => (await api('/live/sessions', { signal, body: { session: { ...rest, model, audio: { output: { voice } }, delegation: { type: 'client', acknowledgement_delay_ms: 800 }, store: false }, transport: { type: 'webrtc', sdp } } })).json());
