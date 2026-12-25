import { linked, link, putAccount, getAccount } from './sync.js';
// 账号：你自己的 Claude 和 OpenAI 钥匙只贴一次，之后在哪台设备都用「密码 + 通行密钥」登录，钥匙自动取回来。没有别的服务器。
//
// 解开要两样：通行密钥（脸、指纹或设备密码）和你定的密码。加密用的钥匙由两样合起来算出来，
// 少一样就算不出来，所以不是「网页拦着不让进」，而是真的解不开。
//   保险箱 { v: 2, id 通行密钥编号, g, salt, iv, ct }：锁着 Claude、OpenAI 和 GitHub 的钥匙，放在你自己 GitHub 的不公开 gist 里，本机也留一份
//   通行密钥的 user.id 里记着 gist 的编号 g，所以新设备验完通行密钥就知道去哪里取
//   还没接 GitHub 时用 v: 1：只存在这台设备，prf 为 false 时另有 pk / alg
//   登录中（IndexedDB n1-after）：用一把取不出来的随机钥匙再包一层，七天不用就作废
// claude.ai 里的版本用 Claude，不走这里。
const VK = 'n1-after.key', OK = 'n1-after.open', API = 'https://api.openai.com/v1', DAY = 86400000, IDLE = 7 * DAY, LONG = 30 * DAY, ROUNDS = 600000;
export const canCloud = !window.claude;

let vault = null, keys = { o: '', a: '' }, // o OpenAI，a Claude
  made = null, proven = null; // made 刚建好、还没存成的通行密钥；proven 刚验过的（密码打错时不用再验一次脸）
const subs = new Set();
export const onCloud = f => { subs.add(f); };
const emit = () => subs.forEach(f => f());

export class CloudError extends Error { constructor(code, status = 0) { super(code); this.code = code; this.status = status; } }
const SAY = {
  net: '连不上 OpenAI，检查一下网络。', region: '你现在所在的地区不在 Claude 和 OpenAI 的支持名单里，回到支持的地区再设。', gh: '先把 GitHub 那一步接好。', openai_key: 'OpenAI 不认这把钥匙。可能没有复制完整，或已经被删除。', bad_format: '这不像 OpenAI 的钥匙。它以 sk- 开头，要整段复制。',
  bad_claude: '这不像 Claude 的钥匙。它以 sk-ant- 开头，要整段复制。', is_claude: '这是 Claude 的钥匙，贴到上面 Claude 那一格。', no_key: '先贴上 Claude 的钥匙。', claude_key: 'Claude 不认这把钥匙。可能没有复制完整，或已经被删除。', claude_model: '你的 Claude 账号还不能用 Opus 5.6。', claude_denied: '这把 Claude 钥匙的权限不够，到 Claude Console 换一把。',
  weak: '密码至少 10 个字符，不要全是同一个字。', mismatch: '两次输入的密码不一样。', bad_password: '密码不对，再试一次。', no_prf: '这个浏览器的通行密钥解不开它。请换 Safari 或新版的 Chrome、Edge。',
  cancelled: '没有完成验证，请再点一次。', no_passkey: '这个浏览器不支持通行密钥，请换 Safari、Chrome 或 Edge 的新版本。', bad_passkey: '通行密钥没有通过验证。', full: '这个浏览器存不下东西，可能开了无痕模式。', signed_out: '还没有登录。到设置里登录一次。',
  gh_put: '没能放上 GitHub，检查一下网络，再点一次。',
  no_account: '没有找到账号。可能选错了通行密钥，再点一次，选「N1 之后」那一把；还没开过账号的，先在下面开一个。', moved: '账号重新开过了。再点一次「登录」，选新的那把通行密钥。', has_account: '你的 GitHub 里已经有账号了，直接登录就行。', no_seal: '这个浏览器的通行密钥不能参与加密，不能开账号。换 Safari（iOS 18 以上）或新版的 Chrome、Edge 就可以；再点一次按钮，会先只存在这台设备。',
};
export const cloudError = e => SAY[e?.code] || e?.kind && e.message || '出了点问题，请再试一次。';

const enc = new TextEncoder(), rand = n => crypto.getRandomValues(new Uint8Array(n));
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytes = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const join = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.byteLength, 0)); let i = 0; for (const x of a) { o.set(new Uint8Array(x), i); i += x.byteLength; } return o; };
const sha = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const good = v => (v?.v === 1 || v?.v === 2 && /^[0-9a-f]{20,40}$/.test(v.g)) && [v.id, v.salt, v.iv, v.ct].every(x => typeof x === 'string' && /^[\w-]{8,2000}$/.test(x)) ? v : null;

export const hasKey = () => canCloud && !!vault;
export const signedIn = () => canCloud && !!(keys.o || keys.a);
export const openaiKey = () => canCloud ? keys.o : '', claudeKey = () => canCloud ? keys.a : '';
const OA = /^sk-(?!ant-)[\w-]{20,400}$/, CL = /^sk-ant-[\w-]{20,400}$/;
/** 箱子里的内容。以前只放 OpenAI 一把，是光秃秃的字串 */
const parse = s => { if (OA.test(s)) return { o: s, a: '' }; const x = JSON.parse(s), k = { o: OA.test(x.o) ? x.o : '', a: CL.test(x.a) ? x.a : '' }; if (!k.o && !k.a) throw new Error('no key'); return x.t ? { ...k, t: x.t } : k; };
const only = k => ({ o: k.o || '', a: k.a || '' });
/** 是账号（别的设备也能登录），还是只存在这台设备 */
export const isAccount = () => vault?.v === 2;
/** 通行密钥有没有参与加密。旧的浏览器做不到，那时只有密码在加密 */
export const sealed = () => isAccount() || !!vault?.prf;
export const deviceName = () => { const u = navigator.userAgent; return /iPhone/.test(u) ? 'iPhone' : /iPad/.test(u) || /Mac/.test(u) && navigator.maxTouchPoints > 1 ? 'iPad' : /Android/.test(u) ? 'Android 手机' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows 电脑' : '电脑'; };

// —— 登录状态 ——
const db = f => new Promise((ok, no) => { const o = indexedDB.open('n1-after', 1); o.onupgradeneeded = () => o.result.createObjectStore('k'); o.onerror = () => no(o.error); o.onsuccess = () => { const t = o.result.transaction('k', 'readwrite'), r = f(t.objectStore('k')); t.oncomplete = () => { o.result.close(); ok(r.result); }; t.onerror = t.onabort = () => { o.result.close(); no(t.error); }; }; });
const mark = () => { try { localStorage.setItem(OK, String(Date.now())); } catch { /* 只影响别的标签页 */ } }; // 让别的标签页跟着登录、上锁
async function stay() {
  try { const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']), iv = rand(12), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, enc.encode(JSON.stringify(keys))), now = Date.now(); await db(s => s.put({ k, iv, ct, made: now, used: now, id: vault.id }, 'open')); } catch (e) { console.warn('登录只在这次打开时有效', e); }
}
const settle = () => { used = born = wrote = Date.now(); return Promise.race([stay(), new Promise(r => setTimeout(r, 1500))]); }; // 个别浏览器的存储会卡住，不陪它等
let used = 0, born = 0, wrote = 0; // 上次用、登录、上次写进存储的时间
/** 用过一次：把「七天」重新算起 */
function touch() { const now = used = Date.now(); if (now - wrote > 3600000) { wrote = now; db(s => { const g = s.get('open'); g.onsuccess = () => { if (g.result) s.put({ ...g.result, used: now }, 'open'); }; return g; }).catch(() => {}); } }
if (canCloud) document.addEventListener('visibilitychange', () => { if (document.hidden || !signedIn()) return; const now = Date.now(); if (now - used > IDLE || now - born > LONG) lock(); else touch(); });
export const touchKey = touch;
/** 打开页面时：没过期就接着用 */
export async function bootKey() {
  if (!canCloud) return; vault = good(read(VK)); let next = { o: '', a: '' };
  try {
    const s = vault && await db(x => x.get('open')), now = Date.now();
    if (s && s.id === vault.id && now - s.used < IDLE && now - s.made < LONG) { next = only(parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: s.iv }, s.k, s.ct)))); born = s.made; wrote = s.used; touch(); } else if (s && s.id === vault.id) await db(x => x.delete('open'));
  } catch { /* 当作没有登录 */ }
  keys = next; emit();
}
if (canCloud) addEventListener('storage', e => { if (e.key === VK || e.key === OK) bootKey(); });
export async function lock() { keys = { o: '', a: '' }; proven = null; emit(); await db(s => s.delete('open')).catch(() => {}); mark(); }
/** 从这台设备上删掉 */
export async function forget() { vault = null; made = null; there = null; try { localStorage.removeItem(VK); } catch { /* 忽略 */ } await lock(); }

// —— 通行密钥 ——
const evalOf = salt => ({ prf: { eval: { first: salt } } }); // 不能有等待：Safari 要求点下去的当下就叫出验证
const oops = e => new CloudError(e?.name === 'NotSupportedError' ? 'no_passkey' : 'cancelled');
/** 让本人验一次。返回通行密钥算出的 32 字节；这把不支持时返回 null */
async function prove(v, ext) {
  const c = await ask(v.id, ext);
  if (v.pk && !await genuine(v, c.response, c.challenge)) throw new CloudError('bad_passkey');
  return outOf(c);
}
const outOf = c => { const o = c.getClientExtensionResults?.().prf?.results?.first; return o ? new Uint8Array(o) : null; };
/** 叫出通行密钥。id 为空时让人自己选（新设备上还不知道是哪一把） */
async function ask(id, ext) {
  const challenge = rand(32);
  try { const c = await navigator.credentials.get({ publicKey: { challenge, rpId: location.hostname, timeout: 120000, userVerification: 'required', ...(id && { allowCredentials: [{ type: 'public-key', id: bytes(id) }] }), extensions: ext } }); return { id: c.id, response: c.response, challenge, getClientExtensionResults: () => c.getClientExtensionResults?.() || {} }; } catch (e) { throw oops(e); }
}
/** 不支持加密的通行密钥：至少核对签名，确认是登记过的那把 */
async function genuine(v, r, challenge) {
  try {
    const cd = JSON.parse(new TextDecoder().decode(r.clientDataJSON)), ad = new Uint8Array(r.authenticatorData), ec = v.alg === -7, a = ec ? { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    if (cd.type !== 'webauthn.get' || cd.challenge !== b64u(challenge) || cd.origin !== location.origin || !(ad[32] & 4)) return false;
    let sig = new Uint8Array(r.signature); if (ec) { const out = new Uint8Array(64); let p = 2; for (const at of [32, 64]) { const n = sig[p + 1]; let x = sig.slice(p + 2, p + 2 + n); p += 2 + n; while (x.length > 32) x = x.slice(1); out.set(x, at - x.length); } sig = out; }
    return await crypto.subtle.verify(a, await crypto.subtle.importKey('spki', bytes(v.pk), a, false, ['verify']), sig, join(ad, await sha(r.clientDataJSON)));
  } catch { return false; }
}
/** 通行密钥的结果和密码合起来，算出加密用的钥匙 */
async function kek(password, prf, salt) {
  const p = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ROUNDS }, await crypto.subtle.importKey('raw', enc.encode(password.normalize('NFC').trim()), 'PBKDF2', false, ['deriveBits']), 256);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(prf ? 'n1-after passkey+password' : 'n1-after password') }, await crypto.subtle.importKey('raw', prf ? join(prf, p) : p, 'HKDF', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export const cleanKey = s => s.replace(/\s/g, '');
/** 问一下这把钥匙能不能用。kind：a Claude，o OpenAI */
export async function checkKey(k, kind = 'o') {
  if (kind === 'a') { if (!CL.test(k)) throw new CloudError('bad_claude'); await (await import('./claude.js')).checkClaude(k); return; }
  if (!OA.test(k)) throw new CloudError(CL.test(k) ? 'is_claude' : 'bad_format');
  try { await api('/models', { method: 'GET', using: k }); } catch (e) { if (['openai_key', 'net', 'region'].includes(e.code)) throw e; } // 限制了权限的钥匙可能列不出模型，照样收下
}
const SEED = enc.encode('n1-after account v2'); // 账号的通行密钥固定用这句来算：新设备在取到保险箱之前就要用
const handle = g => join(new Uint8Array([2]), Uint8Array.from(g.match(/../g), x => parseInt(x, 16)));
const gistOf = h => { const b = new Uint8Array(h || 0); return b[0] === 2 && b.length >= 11 && b.length <= 21 ? [...b.slice(1)].map(x => x.toString(16).padStart(2, '0')).join('') : ''; };
let solo = false; // 这台设备的通行密钥不能加密：只好存在本机
let there = null; // { g, has }：这个 gist 里是不是已经有账号
/** 先问好，点按钮时就不用等 */
export async function accountThere() { const g = linked()?.gist; if (!g) return false; if (there?.g !== g) there = { g, has: !!good(await getAccount(g)) }; return there.has; }
/** 建通行密钥，把钥匙锁好。接了 GitHub 就是账号，没接就只存在这台设备。anew：旧账号作废，重新开 */
export async function setup(k, password, again, anew) {
  k = { o: k.o || keys.o, a: k.a || keys.a }; if (!k.o && !k.a) throw new CloudError('no_key'); const pw = password.normalize('NFC').trim(), g = !solo && linked()?.gist || '';
  if (pw.length < 10 || new Set(pw).size < 4) throw new CloudError('weak'); if (password !== again) throw new CloudError('mismatch'); if (!window.PublicKeyCredential) throw new CloudError('no_passkey');
  if (g && !anew && (there?.g === g ? there.has : await accountThere())) throw new CloudError('has_account');
  if (made?.g !== g) {
    const salt = rand(32), ext = evalOf(g ? SEED : salt), name = g ? 'N1 之后' : `N1 之后（${deviceName()}）`; let c;
    try { c = await navigator.credentials.create({ publicKey: { challenge: rand(32), rp: { id: location.hostname, name: 'N1 之后' }, user: { id: g ? handle(g) : rand(16), name, displayName: name }, pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }], timeout: 120000, attestation: 'none',
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' }, extensions: ext } }); } catch (e) { throw oops(e); }
    const x = c.getClientExtensionResults?.().prf, r = c.response; made = { g, id: c.id, salt: b64u(salt), pk: b64u(r.getPublicKey()), alg: r.getPublicKeyAlgorithm(), able: !!(x?.enabled || x?.results?.first), out: outOf(c) };
  }
  const m = made; if (m.able && !m.out) m.out = await prove(m, evalOf(g ? SEED : bytes(m.salt))); // 有的浏览器建的时候不给结果，要再验一次
  if (g) { if (!m.out) { solo = true; made = null; throw new CloudError('no_seal'); } const old = vault?.id; await sealAccount(m.id, g, m.out, k, password); there = { g, has: true }; if (old && old !== m.id) window.PublicKeyCredential.signalUnknownCredential?.({ rpId: location.hostname, credentialId: old }).catch(() => {}); return; } // 旧的那把从系统的列表里拿掉
  const iv = rand(12), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kek(password, m.out, bytes(m.salt)), enc.encode(JSON.stringify(k)));
  await enter({ v: 1, id: m.id, prf: !!m.out, salt: m.salt, iv: b64u(iv), ct: b64u(ct), name: deviceName(), ...(!m.out && { pk: m.pk, alg: m.alg }) }, k);
}
/** 锁好，先放上 GitHub，成功了才换掉本机的 */
async function sealAccount(id, g, out, k, password) {
  const salt = rand(32), iv = rand(12), ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kek(password, out, salt), enc.encode(JSON.stringify({ ...k, t: linked().code.split('.')[1] })));
  const v = { v: 2, id, g, salt: b64u(salt), iv: b64u(iv), ct: b64u(ct) }; await putAccount(v).catch(e => { throw e.kind === 'stop' ? e : new CloudError('gh_put'); }); await enter(v, k);
}
async function enter(v, k) {
  try { localStorage.setItem(VK, JSON.stringify(v)); } catch { throw new CloudError('full'); }
  vault = v; keys = only(k); made = proven = null; await settle(); mark(); emit();
}
const openBox = async (v, password, out) => { try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes(v.iv) }, await kek(password, out, bytes(v.salt)), bytes(v.ct))); } catch { throw new CloudError('bad_password'); } };
/** 登录账号。返回 { v, out, o OpenAI 钥匙, t GitHub 钥匙 } */
async function openAccount(password) {
  const mine = isAccount() ? vault : null; let p = proven?.g && Date.now() - proven.t < 120000 && (!mine || mine.id === proven.id) ? proven : null;
  if (!p) { const c = await ask(mine?.id, evalOf(SEED)), g = gistOf(c.response.userHandle) || mine?.g; if (!g) throw new CloudError('no_account'); p = { id: c.id, g, out: outOf(c), t: Date.now() }; if (!p.out) throw new CloudError('no_prf'); proven = p; }
  let v = null; try { v = good(await getAccount(p.g)); } catch (e) { if (!mine) throw e; } v ||= mine; // 断网时用本机那份
  if (!v) { proven = null; throw new CloudError('no_account'); }
  if (v.id !== p.id) { proven = null; if (mine) { vault = null; try { localStorage.removeItem(VK); } catch { /* 忽略 */ } } throw new CloudError('moved'); }
  let x; try { x = parse(await openBox(v, password, p.out)); } catch (e) { throw e.code ? e : new CloudError('bad_password'); }
  return { v: { ...v, g: p.g }, out: p.out, ...x };
}
/** 登录。只存在这台设备的也走这里 */
export async function unlock(password) {
  if (!window.PublicKeyCredential) throw new CloudError('no_passkey');
  if (vault && !isAccount()) {
    const v = vault; let out = proven?.id === v.id && Date.now() - proven.t < 120000 ? proven.out : undefined;
    if (out === undefined) { out = await prove(v, evalOf(bytes(v.salt))); if (v.prf && !out) throw new CloudError('no_prf'); proven = { id: v.id, out, t: Date.now() }; }
    const s = await openBox(v, password, v.prf ? out : null); try { return await enter(v, parse(s)); } catch (e) { throw e.code ? e : new CloudError('bad_password'); }
  }
  const a = await openAccount(password); await enter(a.v, a); const l = linked();
  if (a.t && (l?.gist !== a.v.g || l.stop)) link(`${a.v.g}.${a.t}`).catch(e => console.warn('进度同步没有接上', e.message)); // 学习进度也一起接好
}
/** 账号里加或换钥匙（空着的就不换），顺便记下现在用的 GitHub 钥匙。别的设备重新登录就会拿到 */
export async function swapKey(k, password) {
  if (!isAccount()) { // 只存在这台设备的：重新锁一次
    const v = vault, out = await prove(v, evalOf(bytes(v.salt))); if (v.prf && !out) throw new CloudError('no_prf'); const was = parse(await openBox(v, password, v.prf ? out : null)), now = { o: k.o || was.o, a: k.a || was.a }, iv = rand(12);
    return enter({ ...v, iv: b64u(iv), ct: b64u(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await kek(password, v.prf ? out : null, bytes(v.salt)), enc.encode(JSON.stringify(now)))) }, now);
  }
  const a = await openAccount(password); if (linked()?.gist !== a.v.g) await link(`${a.v.g}.${a.t}`); await sealAccount(a.v.id, a.v.g, a.out, { o: k.o || a.o, a: k.a || a.a }, password);
}

// —— 向 OpenAI 发请求 ——
// OpenAI 和 Claude 都不支持这些地方，在那里用可能连累账号，所以先停下来；换了时区（人离开了）自动恢复
const AWAY = /^(Asia\/(Hong_Kong|Shanghai|Urumqi|Chongqing|Chungking|Harbin|Kashgar|Macau|Macao)|Hongkong|PRC)$/;
export const away = () => { try { return AWAY.test(Intl.DateTimeFormat().resolvedOptions().timeZone); } catch { return false; } };
/** path 以 / 开头；body 是对象就发 JSON，是 FormData 就原样发 */
export async function api(path, { method = 'POST', body, signal, using } = {}) {
  const k = using || keys.o; if (!k) throw new CloudError('signed_out'); if (away()) throw new CloudError('region'); const form = body instanceof FormData; let r;
  try { r = await fetch(API + path, { method, signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', headers: { authorization: `Bearer ${k}`, ...(body && !form && { 'content-type': 'application/json' }) }, body: form ? body : body && JSON.stringify(body) }); }
  catch (e) {
    if (e?.name === 'AbortError') throw new CloudError('cancelled'); if (method === 'GET') throw new CloudError('net');
    // OpenAI 拒绝请求时，有些回复不让网页看，浏览器只说「连不上」。另外问一句能看的，分清是断网、钥匙失效，还是这次请求被拒
    await api('/models', { method: 'GET', signal, using: k }); throw new CloudError('blocked');
  }
  if (r.ok) { if (!using) touch(); return r; }
  const e = (await r.json().catch(() => null))?.error || {}, code = r.status === 401 && (!e.code || e.code === 'invalid_api_key') ? 'openai_key' : r.status === 403 && /country|region|territory/i.test(e.message || '') ? 'region' : e.code || e.type || 'server_error';
  throw Object.assign(new CloudError(code, r.status), { detail: String(e.message || ''), param: e.param });
}
