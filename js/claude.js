import { claudeKey, away, touchKey } from './key.js';
import { depth, hold } from './openai.js';
// 文字、看图、上网都交给 Claude Opus 5.6，用你自己的 Claude API 账号，网页直接连。官方 SDK 用到时才下载。
export const CLAUDE = 'claude-opus-5-6';
const fail = (code, detail, status) => Object.assign(new Error(code), { code, detail, status });
async function client(key = claudeKey()) {
  if (!key) throw fail('signed_out'); if (away()) throw fail('region');
  const { default: Anthropic } = await import('./vendor/anthropic.js').catch(() => { throw fail('net'); });
  return [new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true, timeout: 3600000 }), Anthropic]; // 想到最深时要好几分钟
}
/** SDK 的错误换成这个应用认得的代码 */
function plain(e, A) {
  if (e?.code) return e; const m = String(e?.error?.error?.message || e?.message || ''), as = c => fail(c, m, e?.status);
  if (e instanceof A.APIUserAbortError) return as('cancelled'); if (e instanceof A.APIConnectionError) return as('net');
  if (e instanceof A.AuthenticationError) return as('claude_key'); if (/credit balance|billing|spend limit|usage limit/i.test(m)) return as('claude_money');
  if (e instanceof A.PermissionDeniedError) return as(/country|region|territory/i.test(m) ? 'region' : 'claude_denied'); if (e instanceof A.NotFoundError) return as('claude_model');
  if (e instanceof A.RateLimitError) return as('rate_limit_exceeded'); if (e?.status === 413 || /too long|too large/i.test(m)) return as('context_length_exceeded');
  if (e instanceof A.APIError) return as(e.status >= 500 ? 'claude_busy' : 'claude_error'); return fail('invalid_json', m);
}
/** 问一下 Claude 这把钥匙能不能用，账号里有没有这个模型 */
export async function checkClaude(key) { const [c, A] = await client(key); try { await c.models.retrieve(CLAUDE); return true; } catch (e) { throw plain(e, A); } }
const part = p => p.type === 'input_text' ? { type: 'text', text: p.text } : p.type === 'input_image' ? { type: 'image', source: { type: 'base64', media_type: /^data:([^;]+)/.exec(p.image_url)[1], data: p.image_url.split(',')[1] } } : p;
const banned = new Set(); // 不让 Claude 搜的网站，这次打开期间记住
/** 用法和 openai.js 的 respond 一样。onPages([{url, text}])：它打开过的网页原文，用来逐字核对；fixed：不跟着「拉满」 */
export async function respond({ input, schema, effort = 'medium', fixed, domains, onSeen, onPages, onText, signal }) {
  const [c, A] = await client(), messages = (typeof input === 'string' ? [{ role: 'user', content: input }] : input).map(m => ({ role: m.role, content: Array.isArray(m.content) ? m.content.map(part) : m.content }));
  return hold(async () => {
    let container, retry = 0, text = ''; const seen = [], pages = [];
    for (let turn = 0; turn < 12; turn++) {
      const allowed_domains = domains?.filter(d => !banned.has(d)), web = domains && { allowed_domains, allowed_callers: ['direct'] }; let r;
      try {
        const s = c.beta.messages.stream({ model: CLAUDE, max_tokens: 128000, messages, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', ...(container && { container }), // 偶尔误判拒答时，由 Anthropic 换一个模型接着答
          output_config: { effort: fixed ? effort : depth(effort), ...(schema && { format: { type: 'json_schema', schema } }) },
          ...(web && { tools: [{ type: 'web_search_20260318', name: 'web_search', user_location: { type: 'approximate', country: 'JP', timezone: 'Asia/Tokyo' }, ...web }, { type: 'web_fetch_20260318', name: 'web_fetch', ...web }] }) }, { signal });
        if (!schema && onText) s.on('text', (_, all) => onText({ text: all }));
        r = await s.finalMessage();
      } catch (e) {
        const x = plain(e, A), no = x.status === 400 && domains ? allowed_domains.filter(d => x.detail.includes(d)) : []; // 有的报社不让 Claude 读，指名退回来：去掉再试
        if (no.length && no.length < allowed_domains.length) { no.forEach(d => banned.add(d)); continue; } throw x;
      }
      for (const b of r.content) {
        if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) seen.push(...b.content.map(x => x.url));
        if (b.type === 'web_fetch_tool_result' && b.content?.type === 'web_fetch_result') { seen.push(b.content.url); const d = b.content.content?.source; if (d?.type === 'text') pages.push({ url: b.content.url, text: d.data }); }
      }
      if (r.stop_reason === 'pause_turn') { messages.push({ role: 'assistant', content: r.content }); container = r.container?.id; continue; } // 查得久，分几段接着做
      if (r.stop_reason === 'schema_enforcement_failed') { if (retry++) throw fail('invalid_json'); continue; }
      if (r.stop_reason === 'refusal') throw fail('refused'); if (r.stop_reason === 'max_tokens') throw fail('too_long'); if (r.stop_reason === 'model_context_window_exceeded') throw fail('context_length_exceeded');
      const from = r.content.findLastIndex(b => /tool/.test(b.type)), said = r.content.slice(from + 1).filter(b => b.type === 'text').map(b => b.text);
      text = schema ? said.at(-1) || '' : said.join(''); break;
    }
    touchKey(); onSeen?.(seen); onPages?.(pages); if (!text.trim()) throw fail('empty_completion');
    if (!schema) return text; try { return JSON.parse(text); } catch { throw fail('invalid_json'); }
  });
}
