// 登录你自己的 AI 服务器（server/ 里的 Cloudflare Worker）。OpenAI 钥匙只在服务器上，网页里从来没有。
// 登录要两样：通行密钥（脸、指纹或设备密码）和你定的密码。服务器先验通行密钥，对了才看密码。
// 签名和密码证明都绑着服务器的网址，密码原文不发出去：就算连错到假服务器，它也拿不去登录真的那台。
// claude.ai 里的版本用 Claude，不走这里。
const CK = 'n1-after.ai', VERSION = 1;
export const canCloud = !window.claude;

let token = '', host = '', lost = false, offered = '', ready = null; // ready：提前要来的登录题
const subs = new Set();
export const onCloud = f => { subs.add(f); };
const emit = () => subs.forEach(f => f());
const read = () => { try { return JSON.parse(localStorage.getItem(CK)) || {}; } catch { return {}; } };
const save = () => { try { host ? localStorage.setItem(CK, JSON.stringify({ host, token, lost })) : localStorage.removeItem(CK); } catch { /* 只在这次打开时有效 */ } };
/** 服务器地址每台设备自己记，不跟着学习记录同步：换服务器一定要本人点头 */
export const server = () => host;
export const signedIn = () => canCloud && !!token && !!host;
export function bootCloud() { if (!canCloud) return; const c = read(); host = /^([\w-]+\.)+[a-z]{2,}$|^localhost:\d+$/.test(c.host) ? c.host : ''; token = host && typeof c.token === 'string' ? c.token : ''; lost = !token && !!c.lost; }
/** 不是自己登出的：过期了，或在别处被登出 */
export const dropped = () => !!host && lost;
addEventListener('storage', e => { if (e.key === CK) { bootCloud(); emit(); } });

export class CloudError extends Error { constructor(code, status = 0) { super(code); this.code = code; this.status = status; } }
const SAY = {
  net: '连不上你的 AI 服务器，检查一下网络。', origin: '这台服务器不是给这个网页用的。', not_server: '这个地址不是「N1 之后」的 AI 服务器，请核对一下。',
  expired: '等得太久了，请再点一次。', too_many: '试得太多了，过一刻钟再来。', bad_password: '密码不对。', bad_passkey: '这把通行密钥没有登记过，或者没有通过验证。', signed_out: '登录过期了，请重新登录。',
  cancelled: '没有完成验证，请再点一次。', exists: '这台设备已经有一把通行密钥了，直接登录就行。', no_passkey: '这个浏览器不支持通行密钥，请换 Safari、Chrome 或 Edge 的新版本。',
  server_password_missing: '服务器还没有设登录密码。到 Cloudflare 后台补上 APP_PASSWORD。', server_password_weak: '服务器上的密码太短，到 Cloudflare 后台换成至少 10 个字符的。', server_key_missing: '服务器还没有填 OpenAI 钥匙。到 Cloudflare 后台补上 OPENAI_API_KEY。',
  old_server: '服务器的版本旧了，到 Cloudflare 重新部署一次。', old_page: '这个网页的版本旧了，关掉再打开一次。',
  last_passkey: '这是最后一把通行密钥，删掉就登不进来了。',
};
export const cloudError = e => SAY[e?.code] || '出了点问题，请再试一次。';

/** 向服务器发请求。path 以 / 开头；body 是对象就发 JSON，是 FormData 就原样发 */
export async function call(path, { method = 'POST', body, signal, at = server(), auth = true, tag, keep } = {}) {
  const form = body instanceof FormData, used = auth && at === host ? token : ''; let r;
  try { r = await fetch(`https://${at}${path}`.replace('https://localhost', 'http://localhost'), { method, signal, cache: 'no-store', referrerPolicy: 'no-referrer', headers: { ...(used && { authorization: `Bearer ${used}` }), ...(body && !form && { 'content-type': 'application/json' }), ...(tag && { 'if-none-match': tag }) }, keepalive: !!keep, body: form || typeof body === 'string' ? body : body && JSON.stringify(body) }); }
  catch (e) { throw new CloudError(e?.name === 'AbortError' ? 'cancelled' : 'net'); }
  if (r.ok || r.status === 304) return r;
  const e = (await r.json().catch(() => null))?.error || {}, code = r.status === 403 && /country|region|territory/i.test(e.message || '') ? 'region' : e.code || e.type || 'server_error';
  if (code === 'signed_out' && used && used === token) { // 迟到的旧回复不算；别的标签页刚登录过就用它的
    const c = read(); if (c.host === host && c.token && c.token !== used) token = c.token; else { token = ''; lost = true; save(); } emit();
  }
  throw Object.assign(new CloudError(code, r.status), { detail: String(e.message || ''), param: e.param });
}

/** 从用户贴的东西里取出服务器的域名 */
const hostOf = s => { try { const u = new URL(/^[a-z]+:\/\//i.test(s.trim()) ? s.trim() : 'https://' + s.trim()); return u.protocol === 'https:' && !u.username && /\.[a-z]{2,}$/i.test(u.hostname) || u.hostname === 'localhost' ? u.host.toLowerCase() : ''; } catch { return ''; } };
/** 核对地址并记下。返回服务器状态 */
export async function connectServer(text) {
  const at = hostOf(text); if (!at) throw new CloudError('not_server');
  const h = await call('/health', { method: 'GET', at, auth: false }).then(r => r.json()).catch(e => { throw e.code === 'net' ? new CloudError('net') : new CloudError('not_server'); });
  if (h?.app !== 'n1-after-ai') throw new CloudError('not_server');
  if (h.version !== VERSION) throw new CloudError(h.version > VERSION ? 'old_page' : 'old_server');
  if (h.password !== 'ok') throw new CloudError('server_password_' + h.password); if (!h.key) throw new CloudError('server_key_missing');
  offered = ''; if (at !== host) { host = at; token = ''; lost = false; ready = null; save(); emit(); } return h;
}
export function forgetServer() { host = token = ''; lost = false; save(); ready = null; emit(); }
/** 给另一台设备用的链接，里面只有服务器地址，没有密码 */
export const serverUrl = () => `${location.origin}${location.pathname}#ai=${host}`;
/** 从服务器说明页点「连到 N1 之后」过来时，网址里带着服务器的域名。只记下来，等人点头 */
export function grabServer() {
  const m = /^#ai=([\w.:-]+)$/.exec(location.hash); if (!m) return false;
  if (canCloud && hostOf(m[1])) offered = hostOf(m[1]); history.replaceState(null, '', location.pathname + location.search + '#prefs'); return true;
}
export const offeredServer = () => offered && offered !== server() ? offered : (offered = '');
export const refuseServer = () => { offered = ''; };

// —— 通行密钥 ——
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
export const deviceName = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || /Mac/.test(u) && navigator.maxTouchPoints > 1 ? 'iPad' : /Android/.test(u) ? 'Android 手机' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows 电脑' : '电脑'; };
const sha = async s => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
/** 要一道题，和正在连的网址绑在一起再拿去签 */
const ask = async (add = false) => { const at = host, q = await call('/auth/start', { body: { add } }).then(r => r.json()); return { ...q, at, sign: await sha(q.challenge + '|' + at) }; };
const proof = async (password, at) => b64u(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('n1-after:' + at), iterations: 100000 }, await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFC').trim()), 'PBKDF2', false, ['deriveBits']), 256));
const finish = async (q, cred, password) => call('/auth/finish', { at: q.at, body: { challenge: q.challenge, cred, proof: await proof(password, q.at), name: deviceName() } }).then(r => r.json());
/** 登录画面一出现就先把题要来：有的浏览器要求点下去之后立刻弹出验证，中间不能等网络 */
export function prepare() { if (!server() || signedIn()) return; if (ready && ready.at === server() && Date.now() - ready.t < 200000) return; ready = { at: server(), t: Date.now(), p: ask() }; ready.p.catch(() => { ready = null; }); }
async function verify(q) {
  if (!window.PublicKeyCredential) throw new CloudError('no_passkey');
  const base = { challenge: q.sign, timeout: 120000 };
  try {
    if (q.mode === 'get') {
      const c = await navigator.credentials.get({ publicKey: { ...base, rpId: q.rpId, userVerification: 'required' } }), r = c.response;
      return { id: c.id, clientData: b64u(r.clientDataJSON), authData: b64u(r.authenticatorData), signature: b64u(r.signature) };
    }
    const c = await navigator.credentials.create({ publicKey: { ...base, rp: { id: q.rpId, name: 'N1 之后' }, user: { id: bytes(q.user), name: 'N1 之后', displayName: 'N1 之后' }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, attestation: 'none', excludeCredentials: q.exclude.map(id => ({ type: 'public-key', id: bytes(id) })) } }), r = c.response;
    return { id: c.id, clientData: b64u(r.clientDataJSON), authData: b64u(r.getAuthenticatorData()), publicKey: b64u(r.getPublicKey()), alg: r.getPublicKeyAlgorithm() };
  } catch (e) { if (e instanceof CloudError) throw e; throw new CloudError(e?.name === 'InvalidStateError' ? 'exists' : e?.name === 'NotSupportedError' ? 'no_passkey' : 'cancelled'); }
}
/** 登录；服务器还没有主人时，这一步同时登记第一把通行密钥 */
export async function signIn(password) {
  const p = ready?.at === server() && Date.now() - ready.t < 240000 ? ready.p : ask(); ready = null;
  const q = await p, cred = await verify(q), r = await finish(q, cred, password);
  if (q.at !== host) throw new CloudError('expired'); token = r.token; lost = false; save(); emit(); return q.mode;
}
/** 给这台设备另外登记一把通行密钥（例如 Windows 电脑） */
export async function addPasskey(password) { const q = await ask(true); await finish(q, await verify(q), password); }
export const devices = () => call('/auth/devices', { method: 'GET' }).then(r => r.json());
export const revoke = (what, id) => call('/auth/revoke', { body: { what, id } });
export async function signOut() { const p = revoke('me').catch(() => {}); token = ''; lost = false; save(); emit(); await p; }
