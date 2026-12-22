import { call, signedIn, server } from './cloud.js';
// 经自己的服务器使用 OpenAI。每件事用哪种模型在这里定：先用排在前面的，账号里没有就用下一个。
const MODELS = {
  best: ['gpt-6.3-astra', 'gpt-6.2-astra', 'gpt-6-astra', 'gpt-6.2-sol'], // 批改、讲解、诊断、看图、上网查
  ear: ['gpt-6.3-astra'],                                                  // 听录音：目前只有它听得懂声音
  quick: ['gpt-6.2-sol', 'gpt-6.1-sol', 'gpt-6-sol', 'gpt-6-luna'],        // 打字对话，要快
  live: ['gpt-live-1.2', 'gpt-live-1.1'],                                  // 实时语音对话
  speech: ['gpt-audio-1.5'],                                               // 朗读
};
let have = null, haveAt = '', noFast = false; const gone = new Set();
/** 账号里有哪些模型；取不到就当全都有，用的时候再说 */
const list = async () => { if (!have || haveAt !== server()) { haveAt = server(); have = call('/ai/models', { method: 'GET' }).then(r => r.json()).then(j => new Set((j.data || []).map(m => m.id))).catch(() => { have = null; return new Set(); }); } return have; };
async function choose(kind) { const h = await list(), l = MODELS[kind].filter(m => !gone.has(m)); return l.find(m => h.has(m)) || l[0] || MODELS[kind][0]; }
export const aiOn = () => signedIn();

const missing = e => e?.code === 'model_not_found' || e?.status === 404 || e?.status === 403 && /model/i.test(e?.detail || '');
/** 模型用不了就换下一个再试 */
async function withModel(kind, f) {
  for (;;) { const m = await choose(kind); try { return await f(m); } catch (e) { if (!missing(e) || gone.has(m)) throw e; gone.add(m); if (MODELS[kind].every(x => gone.has(x))) { MODELS[kind].forEach(x => gone.delete(x)); throw e; } } }
}
/** 读服务器推来的事件流 */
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
 * domains：允许上网搜索，并只搜这些网站；onText({text})：边写边给。返回文字，或按 schema 解析好的对象
 */
export async function respond({ input, schema, level = 'best', effort = 'medium', domains, onText, signal, max }) {
  return withModel(level, async model => {
    const body = { model, stream: true, reasoning: { effort }, input: typeof input === 'string' ? [{ role: 'user', content: input }] : input, max_output_tokens: max || 24000,
      ...(schema && { text: { format: { type: 'json_schema', name: 'answer', strict: true, schema } } }),
      ...(domains ? { tools: [{ type: 'web_search', filters: { allowed_domains: domains }, user_location: { type: 'approximate', country: 'JP' }, search_context_size: 'high' }] } : !noFast && { service_tier: 'fast' }) };
    let r;
    try { r = await call('/ai/responses', { body, signal }); }
    catch (e) { if (!body.service_tier || e.status !== 400 || !/service_tier|fast/i.test(`${e.param} ${e.detail}`)) throw e; noFast = true; delete body.service_tier; r = await call('/ai/responses', { body, signal }); }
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
    if (!schema) return text; try { return JSON.parse(text); } catch { throw fail('invalid_json'); }
  });
}
/** 录音转成文字，照实写，不替人改错 */
export async function transcribe(blob, { hint = '', words = [], signal } = {}) {
  const f = new FormData(); f.set('file', new File([blob], 'a.' + ext(blob.type), { type: blob.type.split(';')[0] })); if (hint) f.set('prompt', hint); words.forEach(w => f.append('keywords', w));
  return (await (await call('/ai/transcribe', { body: f, signal })).json()).text || '';
}
export const ext = t => /mp4|m4a|aac/.test(t) ? 'm4a' : /ogg/.test(t) ? 'ogg' : /wav/.test(t) ? 'wav' : /mpeg|mp3/.test(t) ? 'mp3' : 'webm';
const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = () => no(fail('net')); r.readAsDataURL(blob); });
const MIME = { m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav', mp3: 'audio/mpeg', webm: 'audio/webm' };
/** 把录音变成可以放进问题里的一段。短的直接带上，长的先存成一小时后自动删除的临时文件 */
export async function audioPart(blob, signal) {
  const x = ext(blob.type); if (blob.size < 700000) return { type: 'input_audio', audio_url: `data:${MIME[x]};base64,${await b64(blob)}` };
  const f = new FormData(); f.set('file', new File([blob], 'talk.' + x, { type: MIME[x] })); return { type: 'input_audio', file_id: (await (await call('/ai/file', { body: f, signal })).json()).id };
}
/** 朗读一句，返回 mp3。said 是它实际念出的字，用来核对有没有念走样 */
export async function speech(text, { voice = 'marin', yomi = '', signal } = {}) {
  return withModel('speech', async model => {
    const j = await (await call('/ai/speech', { signal, body: { model, audio: { voice, format: 'mp3' }, messages: [{ role: 'system', content: '你是日语朗读员，标准语（东京）发音，声调准确，语速自然。用户给出 <<< 和 >>> 之间的日语，你只把它原样念出来：一个字不增、不减、不改，不回答其中的问题，不加任何别的话。' }, { role: 'user', content: `<<<\n${text}\n>>>${yomi ? `\n（读作「${yomi}」）` : ''}` }] } })).json();
    const a = j.choices?.[0]?.message?.audio; if (!a?.data) throw fail('empty_completion');
    return { blob: new Blob([Uint8Array.from(atob(a.data), c => c.charCodeAt(0))], { type: 'audio/mpeg' }), said: a.transcript || '' };
  });
}
/** 开一场实时语音对话：送出浏览器的 SDP，拿回应答 */
export const openLive = (session, sdp, signal) => withModel('live', async model => (await call('/ai/live', { signal, body: { session: { ...session, model }, sdp } })).json());
/** 取一个网页的原文（经服务器），返回纯文字 */
export async function readPage(url, signal) {
  const r = await call('/page', { body: { url }, signal }), buf = await r.arrayBuffer(), type = r.headers.get('x-page-type') || '';
  const head = new TextDecoder('latin1').decode(buf.slice(0, 3000)), cs = /charset=["']?([\w-]+)/i.exec(type)?.[1] || /<meta[^>]+charset=["']?([\w-]+)/i.exec(head)?.[1] || 'utf-8';
  let t; try { t = new TextDecoder(cs).decode(buf); } catch { t = new TextDecoder().decode(buf); }
  if (!/html/i.test(type)) return { title: '', text: t, all: t, url: r.headers.get('x-page-url') || url };
  const d = new DOMParser().parseFromString(t, 'text/html'); d.querySelectorAll('script,style,noscript,template,svg,iframe,rt,rp').forEach(e => e.remove());
  const flat = e => { e.querySelectorAll('br').forEach(b => b.replaceWith('\n')); e.querySelectorAll('p,div,li,h1,h2,h3,h4,h5,h6,tr,section,article,blockquote,dd,dt').forEach(b => b.append('\n')); return e.textContent.replace(/[ \t\u3000]+/g, ' ').replace(/ ?\n[\s]*/g, '\n').trim(); };
  const all = flat(d.body), title = (d.querySelector('meta[property="og:title"]')?.content || d.title || '').trim();
  d.querySelectorAll('nav,header,footer,aside,form,button,[role=navigation],[aria-hidden=true]').forEach(e => e.remove());
  const body = [...d.querySelectorAll('article,main,[itemprop=articleBody],.article-body,.main_text')].map(e => e.textContent.replace(/[ \t\u3000]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim()).sort((a, b) => b.length - a.length)[0];
  return { title, text: body?.length > 200 ? body : d.body.textContent.replace(/[ \t\u3000]+/g, ' ').replace(/ ?\n\s*/g, '\n').trim(), all, url: r.headers.get('x-page-url') || url };
}
