import { DurableObject } from 'cloudflare:workers';
// N1 之后的 AI 服务器：替网页保管 OpenAI 钥匙。只有用通行密钥加密码登录过的人，才能经它使用 AI。
//
// 登录：先验通行密钥（签名），签名对了才去比对密码。没有你设备的人，连试密码的机会都没有。
// 第一把通行密钥要凭密码登记；之后密码单独一样没有用。忘了密码或丢了设备，在 Cloudflare 后台改 APP_PASSWORD，
// 旧的通行密钥和登录会全部作废，再重新登记。
// 签名和密码证明都绑着这台服务器的网址：就算被骗去连了一台假服务器，它收到的东西拿到这里也用不了。

const VERSION = 1; // 登录或接口的格式改了就加一；网页会提醒更新服务器
// OpenAI API 支持的国家和地区（developers.openai.com/api/docs/supported-countries，2026-12-22）。
// 在名单以外使用，OpenAI 可能封停账号，所以人在那些地方时这里会先停下来。
const SUPPORTED = new Set('AD AE AF AG AL AM AO AR AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BR BS BT BW BZ CA CD CF CG CH CI CL CM CO CR CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FM FO FR GA GB GD GE GF GH GL GM GN GP GQ GR GT GW GY HN HR HT HU ID IE IL IN IQ IS IT JM JO JP KE KG KH KI KM KN KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MQ MR MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NZ OM PA PE PF PG PH PK PL PM PS PT PW PY QA RE RO RS RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SZ TD TF TG TH TJ TL TM TN TO TR TT TV TW TZ UA UG US UY UZ VA VC VN VU WF WS YE YT ZA ZM ZW'.split(' '));
// 每天的上限，防止万一。可以在 Cloudflare 的变量 LIMITS 里改，例如 {"text":2000}
const LIMITS = { text: 1200, voice: 60, audio: 1500, page: 400 };
const MIN = 60000, DAY = 86400000, KEEP = 30 * DAY, MAX_AGE = 180 * DAY, MIN_PASSWORD = 10, PART = 500000;

const enc = new TextEncoder();
const b64u = b => { let s = ''; for (const x of new Uint8Array(b)) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const unb64u = s => { if (typeof s !== 'string' || s.length > 20000 || !/^[\w-]*$/.test(s)) throw new Error('bad base64url'); return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)); };
const sha = async x => new Uint8Array(await crypto.subtle.digest('SHA-256', typeof x === 'string' ? enc.encode(x) : x));
const random = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const equal = async (a, b) => { const [x, y] = await Promise.all([sha(a), sha(b)]); return crypto.subtle.timingSafeEqual(x, y); };
const pass = s => String(s ?? '').normalize('NFC').trim();
/** 网页不发密码原文，只发它和服务器网址一起算出来的证明 */
const proofOf = async (password, host) => b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('n1-after:' + host), iterations: 100000 }, await crypto.subtle.importKey('raw', enc.encode(pass(password)), 'PBKDF2', false, ['deriveBits']), 256));
/** 限次数时认人：IPv6 一户有无数个地址，按前半段算 */
const who = ip => ip.includes(':') ? ip.toLowerCase().split('::')[0].split(':').slice(0, 4).join(':') : ip;
const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

// —— 通行密钥（WebAuthn）——
/** 浏览器签过名的那段说明：类型、挑战、网站都要对得上 */
function clientData(raw, type, challenge, origin) {
  const c = JSON.parse(new TextDecoder().decode(raw));
  return c.type === type && c.challenge === challenge && c.origin === origin && c.crossOrigin !== true;
}
/** 认证器数据：网站对得上，本人在场（UP）并且验过脸、指纹或设备密码（UV） */
async function authData(raw, rpId) {
  if (raw.length < 37 || !crypto.subtle.timingSafeEqual(raw.slice(0, 32), await sha(rpId))) return null;
  const flags = raw[32]; if (!(flags & 1) || !(flags & 4)) return null;
  if (!(flags & 64)) return {};
  const n = raw[53] << 8 | raw[54]; return raw.length < 55 + n ? null : { id: b64u(raw.slice(55, 55 + n)) };
}
/** ECDSA 签名从 DER 换成 WebCrypto 要的 r‖s */
function rawSig(der) {
  let p = 2; if (der[0] !== 0x30) throw new Error('der'); if (der[1] & 0x80) p += der[1] & 0x7f; const out = new Uint8Array(64);
  for (const at of [32, 64]) {
    if (der[p] !== 2) throw new Error('der'); const n = der[p + 1]; let v = der.slice(p + 2, p + 2 + n); p += 2 + n;
    while (v.length > 32 && v[0] === 0) v = v.slice(1); if (v.length > 32) throw new Error('der'); out.set(v, at - v.length);
  }
  return out;
}
const ALG = { '-7': { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }, '-257': { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } };
async function signed(alg, spki, sig, data) {
  const a = ALG[alg]; if (!a) return false;
  const key = await crypto.subtle.importKey('spki', spki, a, false, ['verify']);
  return crypto.subtle.verify(a, key, String(alg) === '-7' ? rawSig(sig) : sig, data);
}

/** 唯一的一份账本：通行密钥、登录、用量都记在这里 */
export class Vault extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env); this.sql = ctx.storage.sql; this.starts = new Map(); this.proofs = {};
    this.sql.exec(`CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS challenge(c TEXT PRIMARY KEY, kind TEXT, exp INTEGER);
      CREATE TABLE IF NOT EXISTS passkey(id TEXT PRIMARY KEY, spki TEXT, alg INTEGER, name TEXT, created INTEGER, used INTEGER);
      CREATE TABLE IF NOT EXISTS session(h TEXT PRIMARY KEY, name TEXT, created INTEGER, used INTEGER, place TEXT);
      CREATE TABLE IF NOT EXISTS hit(k TEXT PRIMARY KEY, n INTEGER, until INTEGER);
      CREATE INDEX IF NOT EXISTS hit_until ON hit(until); CREATE INDEX IF NOT EXISTS challenge_exp ON challenge(exp);
      CREATE TABLE IF NOT EXISTS usage(day TEXT, kind TEXT, n INTEGER, PRIMARY KEY(day, kind));
      CREATE TABLE IF NOT EXISTS file(name TEXT, part INTEGER, body TEXT, PRIMARY KEY(name, part));`);
  }
  one(q, ...a) { return this.sql.exec(q, ...a).toArray()[0]; }
  get rp() { return new URL(this.env.APP_ORIGIN).hostname; }
  /** 固定时间窗内的次数限制；超过返回 true */
  over(k, max, ms) {
    const now = Date.now(); this.sql.exec('DELETE FROM hit WHERE until < ?', now);
    this.sql.exec('INSERT INTO hit VALUES(?, 1, ?) ON CONFLICT(k) DO UPDATE SET n = n + 1', k, now + ms);
    return this.one('SELECT n FROM hit WHERE k = ?', k).n > max;
  }
  /** 密码在后台改过：旧的通行密钥和登录全部作废 */
  async tidy() {
    const mark = b64u(await sha('n1-after:' + this.env.APP_PASSWORD)), was = this.one("SELECT v FROM kv WHERE k = 'mark'")?.v;
    if (was !== mark) { for (const t of ['passkey', 'session', 'challenge', 'hit']) this.sql.exec(`DELETE FROM ${t}`); this.sql.exec("INSERT OR REPLACE INTO kv VALUES('mark', ?)", mark); this.proofs = {}; }
  }
  /** 密码对不对 */
  async right(proof, host) { return equal(String(proof), this.proofs[host] ||= await proofOf(this.env.APP_PASSWORD, host)); }
  count() { return this.one('SELECT COUNT(*) n FROM passkey').n; }
  async session(token) {
    if (typeof token !== 'string' || token.length < 40) return null;
    const h = b64u(await sha(token)), s = this.one('SELECT * FROM session WHERE h = ?', h), now = Date.now();
    if (!s) return null;
    if (s.used + KEEP < now || s.created + MAX_AGE < now) { this.sql.exec('DELETE FROM session WHERE h = ?', h); return null; }
    if (now - s.used > 10 * MIN) this.sql.exec('UPDATE session SET used = ? WHERE h = ?', now, h);
    return s;
  }
  async state() { await this.tidy(); return { passkeys: this.count() }; }

  /** 第一步：发一道一次性的题，让设备签名 */
  async start({ add, token, ip }) {
    const T = Date.now(), m = this.starts; for (const [k, v] of m) if (v.until < T) m.delete(k); else break; // 只记在内存里，不占数据库额度
    const h = m.get(ip) || { n: 0, until: T + 10 * MIN }; if (++h.n > 40) return { code: 'too_many' }; m.set(ip, h); await this.tidy();
    if (add && !await this.session(token)) return { code: 'signed_out' };
    const mode = add ? 'add' : this.count() ? 'get' : 'create', challenge = random(32), now = Date.now();
    this.sql.exec('DELETE FROM challenge WHERE exp < ?', now); this.sql.exec('INSERT INTO challenge VALUES(?, ?, ?)', challenge, mode, now + 5 * MIN);
    let user = this.one("SELECT v FROM kv WHERE k = 'user'")?.v; if (!user) { user = random(16); this.sql.exec("INSERT INTO kv VALUES('user', ?)", user); }
    return { mode, challenge, rpId: this.rp, user, exclude: mode === 'add' ? this.sql.exec('SELECT id FROM passkey').toArray().map(x => x.id) : [] };
  }
  /** 第二步：验签名，再验密码 */
  async finish({ challenge, cred, proof, token, name, ip, place, host }) {
    await this.tidy();
    const row = this.one('SELECT * FROM challenge WHERE c = ?', String(challenge)); if (!row) return { code: 'expired' };
    this.sql.exec('DELETE FROM challenge WHERE c = ?', row.c); if (row.exp < Date.now()) return { code: 'expired' };
    const asked = b64u(await sha(row.c + '|' + host)); // 网页签的是「题 + 它连着的网址」
    try {
      if (row.kind === 'get') {
        const k = this.one('SELECT * FROM passkey WHERE id = ?', String(cred?.id)); if (!k) return { code: 'bad_passkey' };
        const cd = unb64u(cred.clientData), ad = unb64u(cred.authData), data = new Uint8Array(ad.length + 32); data.set(ad); data.set(await sha(cd), ad.length);
        if (!clientData(cd, 'webauthn.get', asked, this.env.APP_ORIGIN) || !await authData(ad, this.rp) || !await signed(k.alg, unb64u(k.spki), unb64u(cred.signature), data)) return { code: 'bad_passkey' };
        if (this.over('pw', 10, 15 * MIN)) return { code: 'too_many' };
        if (!await this.right(proof, host)) return { code: 'bad_password' };
        this.sql.exec("DELETE FROM hit WHERE k = 'pw'"); this.sql.exec('UPDATE passkey SET used = ? WHERE id = ?', Date.now(), k.id);
      } else {
        if (row.kind === 'add' ? !await this.session(token) : this.count()) return { code: 'signed_out' };
        if (this.over('setup:' + ip, 8, 15 * MIN) || this.over('setup', 1000, 60 * MIN)) return { code: 'too_many' };
        if (!await this.right(proof, host)) return { code: 'bad_password' };
        const cd = unb64u(cred.clientData), ad = await authData(unb64u(cred.authData), this.rp), spki = unb64u(cred.publicKey);
        if (!clientData(cd, 'webauthn.create', asked, this.env.APP_ORIGIN) || !ad?.id || ad.id !== cred.id || !ALG[cred.alg]) return { code: 'bad_passkey' };
        await crypto.subtle.importKey('spki', spki, ALG[cred.alg], false, ['verify']);
        if (row.kind === 'create' && this.count()) return { code: 'signed_out' }; // 等待期间已被登记
        this.sql.exec('INSERT OR REPLACE INTO passkey VALUES(?, ?, ?, ?, ?, ?)', cred.id, cred.publicKey, Number(cred.alg), clip(name, 40), Date.now(), Date.now());
        this.sql.exec('DELETE FROM hit'); if (row.kind === 'add') return { added: true };
      }
    } catch { return { code: 'bad_passkey' }; }
    const t = random(32), now = Date.now();
    this.sql.exec('INSERT INTO session VALUES(?, ?, ?, ?, ?)', b64u(await sha(t)), clip(name, 40), now, now, clip(place, 8));
    this.sql.exec('DELETE FROM session WHERE h NOT IN (SELECT h FROM session ORDER BY used DESC LIMIT 12)');
    return { token: t };
  }
  async devices(token) {
    await this.tidy(); const me = await this.session(token); if (!me) return { code: 'signed_out' };
    return {
      passkeys: this.sql.exec('SELECT id, name, created, used FROM passkey ORDER BY created').toArray(),
      sessions: this.sql.exec('SELECT h, name, created, used, place FROM session ORDER BY used DESC').toArray().map(s => ({ ...s, h: s.h.slice(0, 12), me: s.h === me.h })),
      usage: Object.fromEntries(this.sql.exec('SELECT kind, n FROM usage WHERE day = ?', today()).toArray().map(x => [x.kind, x.n])), limits: this.limits(),
    };
  }
  /** what：me 登出这台；others 登出其他；passkey 删除一把（至少留一把） */
  async revoke(token, { what, id }) {
    await this.tidy(); const me = await this.session(token); if (!me) return { code: 'signed_out' };
    if (what === 'me') this.sql.exec('DELETE FROM session WHERE h = ?', me.h);
    else if (what === 'others') this.sql.exec('DELETE FROM session WHERE h <> ?', me.h);
    else if (what === 'passkey') { if (this.count() < 2) return { code: 'last_passkey' }; this.sql.exec('DELETE FROM passkey WHERE id = ?', String(id)); this.sql.exec('DELETE FROM session WHERE h <> ?', me.h); }
    else return { code: 'bad_request' };
    return { done: true };
  }
  async check(token) { await this.tidy(); return !!await this.session(token); }
  /** 学习记录：每台设备写自己的文件，取的时候全部给。改密码不影响这里 */
  async sync(token, patch, tag) {
    await this.tidy(); if (!await this.session(token)) return { code: 'signed_out' };
    if (patch) {
      for (const [k, v] of Object.entries(patch)) { // 一行最多 2 MB，长的分段存
        this.sql.exec('DELETE FROM file WHERE name = ?', k); if (v === null) continue;
        for (let i = 0, at = 0; at < v.length; i++) { let end = at + PART; const c = v.charCodeAt(end - 1); if (c >= 0xd800 && c < 0xdc00) end--; this.sql.exec('INSERT INTO file VALUES(?, ?, ?)', k, i, v.slice(at, end)); at = end; } // 别把一个字切成两半
      }
      this.sql.exec("INSERT OR REPLACE INTO kv VALUES('filev', ?)", random(9)); return { done: true };
    }
    const v = this.one("SELECT v FROM kv WHERE k = 'filev'")?.v || '0', files = {}; if (tag === v) return { same: true, tag: v };
    for (const r of this.sql.exec('SELECT name, body FROM file ORDER BY name, part')) files[r.name] = (files[r.name] || '') + r.body; return { tag: v, files };
  }
  limits() { try { return { ...LIMITS, ...JSON.parse(this.env.LIMITS || '{}') }; } catch { return LIMITS; } }
  /** 用一次 AI：先看登录，再记一笔 */
  async spend(token, kind) {
    await this.tidy(); if (!await this.session(token)) return { code: 'signed_out' };
    const day = today(), n = this.one('SELECT n FROM usage WHERE day = ? AND kind = ?', day, kind)?.n || 0;
    if (!Object.hasOwn(LIMITS, kind) || n >= Number(this.limits()[kind])) return { code: 'daily_limit' };
    this.sql.exec('INSERT INTO usage VALUES(?, ?, 1) ON CONFLICT(day, kind) DO UPDATE SET n = n + 1', day, kind);
    this.sql.exec('DELETE FROM usage WHERE day < ?', new Date(Date.now() - 60 * DAY).toISOString().slice(0, 10));
    return { ok: true };
  }
}
/** 按日本时间算一天 */
const today = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

// —— 只放行用得到的东西 ——
const pick = (o, keys) => Object.fromEntries(keys.filter(k => o?.[k] !== undefined).map(k => [k, o[k]]));
const deny = (code, status = 400) => { throw Object.assign(new Error(code), { code, status }); };
const CALLS = {
  /** 文字、图片、录音 → 文字。唯一允许的工具是网页搜索 */
  responses(b) {
    if (!/^gpt-\d+(\.\d+)?-(astra|sol|luna)$/.test(b.model)) deny('bad_model');
    const tools = (Array.isArray(b.tools) ? b.tools : []).filter(t => t?.type === 'web_search').slice(0, 1).map(t => pick(t, ['type', 'filters', 'user_location', 'search_context_size']));
    return { path: '/responses', body: { ...pick(b, ['model', 'input', 'text', 'reasoning', 'stream']), ...(b.service_tier === 'fast' && { service_tier: 'fast' }), ...(tools.length && { tools, max_tool_calls: 40 }), max_output_tokens: Math.min(Number(b.max_output_tokens) || 16000, 40000), store: false } };
  },
  /** 文字 → 语音 */
  speech(b) {
    if (!/^gpt-audio[\w.-]*$/.test(b.model)) deny('bad_model');
    return { path: '/chat/completions', body: { ...pick(b, ['model', 'audio', 'messages']), modalities: ['text', 'audio'], store: false, max_completion_tokens: 8000 } };
  },
  /** 开一场实时语音对话：网页送来 SDP，换回 OpenAI 的应答；声音之后由浏览器和 OpenAI 直接传 */
  live(b) {
    if (!/^gpt-live[\w.-]*$/.test(b.session?.model) || typeof b.sdp !== 'string' || b.sdp.length > 100000) deny('bad_model');
    return { path: '/live/sessions', body: { session: { ...pick(b.session, ['model', 'instructions', 'input', 'speech_eagerness']), audio: { output: { voice: String(b.session.voice || 'harema') } }, delegation: { type: 'client', acknowledgement_delay_ms: 800 }, store: false }, transport: { type: 'webrtc', sdp: b.sdp } } };
  },
};

/** 每条路算哪一类次数 */
const KIND = { models: 'page', responses: 'text', speech: 'audio', live: 'voice', transcribe: 'audio', file: 'audio' };
const BIG = 30 * 1024 * 1024;
/** 收下内容，超过 max 字节就不收了 */
async function take(req, max) {
  if (Number(req.headers.get('content-length')) > max) deny('too_big', 413); const rd = req.body?.getReader(), parts = []; let n = 0;
  while (rd) { const { done, value } = await rd.read(); if (done) break; if ((n += value.length) > max) { rd.cancel().catch(() => {}); deny('too_big', 413); } parts.push(value); }
  return new Response(new Blob(parts), { headers: { 'content-type': req.headers.get('content-type') || '' } });
}
async function ai(req, env, what, token, vault) {
  const get = what === 'models'; if (!Object.hasOwn(KIND, what) || req.method !== (get ? 'GET' : 'POST')) return fail('not_found', 404);
  const s = await vault.spend(token, KIND[what]); if (s.code) return fail(s.code, s.code === 'signed_out' ? 401 : 429); // 先看登录、记一笔，再收内容
  const go = async (path, init = {}) => {
    const r = await fetch((env.OPENAI_BASE || 'https://api.openai.com/v1') + path, { ...init, headers: { authorization: `Bearer ${env.OPENAI_API_KEY}`, ...init.headers } });
    if (r.status === 401) { await r.body?.cancel(); return fail('openai_key', 502); }
    return new Response(r.body, { status: r.status, headers: { 'content-type': r.headers.get('content-type') || 'application/json' } });
  };
  if (get) return go('/models');
  const got = await take(req, BIG);
  if (what === 'transcribe') {
    const f = await got.formData(), file = f.get('file'); if (!(file instanceof File) || file.size > 24 * 1024 * 1024) return fail('bad_request', 400);
    const out = new FormData(); out.set('file', file, file.name); out.set('model', 'gpt-transcribe'); out.append('languages[]', 'ja');
    if (f.get('prompt')) out.set('prompt', clip(f.get('prompt'), 600)); for (const k of f.getAll('keywords').slice(0, 20)) { const w = clip(k, 60).replace(/[<>]/g, ''); if (w) out.append('keywords[]', w); }
    return go('/audio/transcriptions', { method: 'POST', body: out });
  }
  // 长录音先存成临时文件（一小时后自动删除），再让模型去听
  if (what === 'file') {
    const f = await got.formData(), file = f.get('file'); if (!(file instanceof File)) return fail('bad_request', 400);
    const out = new FormData(); out.set('purpose', 'user_data'); out.set('expires_after[anchor]', 'created_at'); out.set('expires_after[seconds]', '3600'); out.set('file', file, file.name);
    return go('/files', { method: 'POST', body: out });
  }
  const c = CALLS[what](await got.json());
  return go(c.path, { method: 'POST', body: JSON.stringify(c.body), headers: { 'content-type': 'application/json' } });
}

/** 取一个公开网页的原文，用来核对例句、读文章。只取 https 的公开网站，不带任何登录信息 */
async function page(req, token, vault) {
  const s = await vault.spend(token, 'page'); if (s.code) return fail(s.code, s.code === 'signed_out' ? 401 : 429);
  let u; try { u = new URL((await (await take(req, 10000)).json()).url); } catch { return fail('bad_url'); }
  for (let i = 0; i < 4; i++) {
    if (u.protocol !== 'https:' || u.port || u.username || !/\.[a-z]{2,}$/i.test(u.hostname) || /\.(local|internal|localhost|test|onion)$/i.test(u.hostname)) return fail('bad_url');
    let r; try { r = await fetch(u.href, { redirect: 'manual', signal: AbortSignal.timeout(12000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; N1-After/1.0; personal study tool)', accept: 'text/html,text/plain;q=0.9', 'accept-language': 'ja' } }); } catch { return fail('page_unreachable', 502); }
    if ([301, 302, 303, 307, 308].includes(r.status) && r.headers.get('location')) { try { u = new URL(r.headers.get('location'), u); } catch { return fail('bad_url'); } continue; }
    const type = r.headers.get('content-type') || ''; if (!r.ok) return fail('page_refused', 502);
    if (!/^(text\/|application\/xhtml)/i.test(type) || Number(r.headers.get('content-length')) > 4e6) return fail('page_not_text', 415);
    let n = 0; const cut = new TransformStream({ transform(x, c) { n += x.length; if (n > 4e6) c.terminate(); else c.enqueue(x); } });
    // 按纯二进制交回去，由网页自己取文字，不会被当成网页执行
    return new Response(r.body.pipeThrough(cut), { headers: { 'content-type': 'application/octet-stream', 'x-page-type': clip(type, 100), 'x-page-url': u.href.slice(0, 1500) } });
  }
  return fail('page_refused', 502);
}

/** 学习记录的存取。格式和 GitHub gist 一样，网页两边可以用同一套代码 */
async function sync(req, token, vault) {
  if (req.method === 'GET') {
    const r = await vault.sync(token, null, req.headers.get('if-none-match')?.replace(/^(W\/)?"|"$/g, '')); if (r.code) return fail(r.code, 401);
    return new Response(r.same ? null : JSON.stringify({ files: Object.fromEntries(Object.entries(r.files).map(([k, v]) => [k, { content: v }])) }), { status: r.same ? 304 : 200, headers: { etag: `"${r.tag}"`, ...(!r.same && { 'content-type': 'application/json; charset=utf-8' }) } });
  }
  if (!await vault.check(token)) return fail('signed_out', 401);
  const f = (await (await take(req, BIG)).json())?.files, patch = {}; if (!f || typeof f !== 'object') return fail('bad_request');
  for (const [k, v] of Object.entries(f).slice(0, 4)) { if (!/^n1-[a-z0-9]{4,40}\.json$/.test(k) || v !== null && (typeof v?.content !== 'string' || v.content.length > 4e6)) return fail('bad_request'); patch[k] = v && v.content; }
  const r = await vault.sync(token, patch); return r.code ? fail(r.code, 401) : json(r);
}

const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });
const fail = (code, status = 400) => json({ error: { code } }, status);
const ready = env => ({ key: !!env.OPENAI_API_KEY, password: !env.APP_PASSWORD ? 'missing' : pass(env.APP_PASSWORD).length < MIN_PASSWORD || new Set(pass(env.APP_PASSWORD)).size < 4 ? 'weak' : 'ok' });

async function route(req, env) {
  const url = new URL(req.url), p = url.pathname.replace(/\/+$/, '') || '/', ok = ready(env);
  if (p === '/' && req.method === 'GET') return home(url, env, ok);
  const vault = env.VAULT.get(env.VAULT.idFromName('me'));
  if (p === '/health') return json({ app: 'n1-after-ai', version: VERSION, ...ok, passkeys: ok.password === 'ok' ? (await vault.state()).passkeys : 0 });
  if (ok.password !== 'ok') return fail('server_password_' + ok.password, 503);
  const token = /^Bearer ([\w-]{40,100})$/.exec(req.headers.get('authorization') || '')?.[1] || '', ip = who(req.headers.get('cf-connecting-ip') || 'local'), place = req.cf?.country || '';
  const say = r => r.code ? fail(r.code, r.code === 'too_many' ? 429 : r.code === 'signed_out' ? 401 : 403) : json(r);
  if (req.method === 'POST' && p.startsWith('/auth/')) {
    const b = await (await take(req, 60000)).json();
    if (p === '/auth/start') return say(await vault.start({ add: !!b.add, token, ip }));
    if (p === '/auth/finish') return say(await vault.finish({ challenge: b.challenge, cred: b.cred, proof: b.proof, token, name: b.name, ip, place, host: url.host.toLowerCase() }));
    if (p === '/auth/revoke') return say(await vault.revoke(token, { what: b.what, id: b.id }));
  }
  if (p === '/auth/devices' && req.method === 'GET') return say(await vault.devices(token));
  if (p === '/page' && req.method === 'POST') return page(req, token, vault);
  if (p === '/sync' && ['GET', 'PATCH'].includes(req.method)) return sync(req, token, vault);
  if (p.startsWith('/ai/')) {
    if (!ok.key) return fail('server_key_missing', 503);
    if (place && !SUPPORTED.has(place)) return fail('region', 451);
    return ai(req, env, p.slice(4), token, vault);
  }
  return fail('not_found', 404);
}

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin'), mine = origin === env.APP_ORIGIN, p = new URL(req.url).pathname;
    const cors = { vary: 'origin', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', ...(mine && { 'access-control-allow-origin': origin, 'access-control-expose-headers': 'x-page-type, x-page-url, etag' }) };
    if (req.method === 'OPTIONS') return new Response(null, { status: mine ? 204 : 403, headers: { ...cors, ...(mine && { 'access-control-allow-methods': 'GET, POST, PATCH', 'access-control-allow-headers': 'authorization, content-type, if-none-match', 'access-control-max-age': '86400' }) } });
    let r;
    if (!mine && p !== '/' && p !== '/health') r = fail('origin', 403); // 只给自己的网页用
    else try { r = await route(req, env); } catch (e) { if (!e.code) console.error(e.stack || e); r = fail(e.code || (e instanceof SyntaxError ? 'bad_request' : 'server_error'), e.status || (e instanceof SyntaxError ? 400 : 500)); }
    r = new Response(r.body, r); for (const [k, v] of Object.entries(cors)) r.headers.set(k, v); return r;
  },
};

/** 直接用浏览器打开服务器地址时看到的说明页 */
function home(url, env, ok) {
  const fine = ok.key && ok.password === 'ok', li = (good, a, b) => `<li class="${good ? 'y' : 'n'}">${good ? a : b}</li>`;
  return new Response(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>N1 之后的 AI 服务器</title>
<style>:root{color-scheme:light dark}body{margin:0;font:17px/1.7 system-ui,sans-serif;background:light-dark(#fff,#191213);color:light-dark(#1d1618,#f4ebe9)}main{max-width:34em;margin:auto;padding:48px 20px;display:grid;gap:18px}h1{font-size:28px;margin:0;line-height:1.3}ul{padding:0;margin:0;list-style:none;display:grid;gap:8px}li::before{content:"✓ ";color:#00697c;font-weight:700}li.n::before{content:"✗ ";color:#d2361b}a.b{justify-self:start;background:#d2361b;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:700}p{margin:0}code{word-break:break-all}</style>
<main><h1>${fine ? 'AI 服务器开好了' : '还差一步'}</h1><ul>${li(ok.key, 'OpenAI 钥匙已保存', '还没有填 OPENAI_API_KEY')}${li(ok.password === 'ok', '登录密码已设定', ok.password === 'weak' ? `APP_PASSWORD 太短，至少 ${MIN_PASSWORD} 个字符` : '还没有填 APP_PASSWORD')}</ul>
${fine ? `<p>在你学习用的设备上点下面的按钮，回到「N1 之后」登录一次就能用。</p><a class="b" href="${env.APP_ORIGIN}${env.APP_PATH || '/'}#ai=${url.host}">连到 N1 之后</a><p>也可以把这个地址贴进它的设置页：<br><code>https://${url.host}</code></p>` : `<p>到 Cloudflare 后台打开这个 Worker，进「Settings → Variables and Secrets」补上，类型选 Secret，保存后刷新这一页。</p>`}</main></html>`, { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
}
