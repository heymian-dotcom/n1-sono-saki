import { store } from './store.js';
import { hash, toast } from './dom.js';
import { load } from './live.js';
import { speech, transcribe, earOn } from './openai.js';
import { canCloud, onCloud } from './key.js';
import { canRecord, record, route } from './record.js';
import { recall, keep as store2 } from './memo.js';
import { norm, diff, same } from './jp.js';
// 朗读。三种声音：内置录音（离线合成，读音逐句校对过，只覆盖自带的内容）、Claude 的声音、系统自带的日语语音。
// 默认先用内置录音：手机的系统语音会跟着静音开关没声，还常常不报错
let T = null, langs = null, owned = false, cur = null, dic = null, tried = false, pack = null, names = [];
const subs = new Set();
export const onVoice = f => { subs.add(f); return () => subs.delete(f); };
const emit = e => subs.forEach(f => f(e));
const synth = globalThis.speechSynthesis;
let sys = [];
let denied = false; // 用户在平台上关掉了朗读：不再换别的声音代读，除非在设置里亲自选了别的
const loadSys = () => { try { sys = synth.getVoices().filter(v => /^ja/i.test(v.lang)); } catch { sys = []; } paint(); };

export async function initVoice(use) {
  if (synth) { loadSys(); synth.addEventListener?.('voiceschanged', loadSys); }
  index(); for (const ev of ['online', 'focus']) addEventListener(ev, index);
  T = await use('tts');
  if (T) {
    langs = await T.languages?.().catch(() => null) ?? null;
    owned = await Promise.resolve(T.soundButton?.(null)).catch(() => false) === true; // 平台要求先开声音的环境（手机等）
    T.onState(({ state, reason }) => {
      if (reason === 'not_granted') deny();
      if (state !== 'idle' && cur?.by === 'claude') emit({ id: cur.id, state }); // 结束由 say() 收尾；上一段迟到的 idle 不能清掉新的一段
    });
    T.onLine(({ line }) => { if (cur?.by === 'claude') emit({ id: cur.id, line }); });
  }
  tried = true; onCloud(paint); paint();
  dic = await use('dictation'); paint();
}
/** 录音的目录。没取到就等联网或回到页面时再取 */
const index = () => pack || load('audio.json').then(l => { names = l.files; pack = new Map(l.clips.map(x => [x[0], x])); paint(); }).catch(() => {});
const deny = () => { denied = true; T = null; paint(); };
export const voiceOff = () => denied && !voices().length;
const ja = () => !langs || langs.includes('ja');
/** 能用的声音，按优先顺序 */
export function voices() {
  const have = { claude: !!T, system: sys.length > 0, pack: !!pack, ai: earOn() };
  if (denied) return ['system', 'pack'].includes(store.prefs.voice) && have[store.prefs.voice] ? [store.prefs.voice] : [];
  const auto = T && ja() && !owned ? ['pack', 'claude', 'system'] : ['pack', 'ai', 'system', 'claude'];
  return [store.prefs.voice, ...auto].filter((v, i, a) => have[v] && a.indexOf(v) === i);
}
export const canSpeak = () => voices().length > 0;
export const voiceInfo = () => ({ ai: earOn(), claude: !!T, system: sys.map(v => v.name), pack: !!pack, tried });
export function paint() { document.body?.classList.toggle('has-voice', canSpeak()); document.body?.classList.toggle('has-mic', mic.ok); emit({}); }

const clean = s => s.replace(/[{}〜~]/g, '');
/** 录音按文字查；同一个写法有几种读音的词（精读里点的），按「字|读音」查 */
const key = l => { const k = l.alt && hash(l.text + '|' + l.alt); return k && pack.has(k) ? k : hash(l.text + (l.who ? '#1' : '')); };
/** 只剩内置录音时，没有录音的句子不显示喇叭 */
export const covered = (text, alt) => { const v = voices(); return v.length > 0 && (v[0] !== 'pack' || v.length > 1 || pack.has(key({ text: clean(text), alt }))); };

/** 朗读一句，或 [{j, who}] 多人对话；resolve 表示读完，reject 表示中断。alt：给合成语音用的假名读法 */
export async function say(what, { id = 'x', rate, alt } = {}) {
  const lines = (Array.isArray(what) ? what : [{ j: what }]).map(l => ({ text: clean(l.j), who: l.who || 0, alt }));
  hush(true); if (!lines.length) return;
  const me = cur = { id, rate }; emit({ id, state: 'starting' }); unlock();
  if (!pack) await Promise.race([index(), new Promise(r => setTimeout(r, 1500))]); if (cur !== me) throw { code: 'stopped' };
  const todo = voices().filter(v => v !== 'pack' || lines.every(l => pack.has(key(l))));
  let err = { code: 'unavailable' };
  try {
    for (const by of todo) {
      me.by = by;
      if (by === 'system') tellMute();
      try { await ENGINE[by](by === 'pack' || by === 'ai' ? lines : alt ? [{ text: alt, who: 0 }] : lines, me, () => me.rate ?? store.prefs.rate); return; }
      catch (e) { err = e; if (e?.code === 'not_granted') deny(); if (cur !== me || !['unavailable', 'upstream_error', 'rate_limited', 'synthesis-failed', 'voice-unavailable', 'language-unavailable', 'network'].includes(e?.code)) throw e; }
    }
    throw err;
  } finally { if (cur === me) { cur = null; emit({ id: null }); } }
}
const ENGINE = {
  claude: (lines, me, rate) => T.speak(lines.map(l => ({ text: l.text, voice: l.who ? 'glassy' : 'buttery', language: 'ja', rate: rate(), gapBeforeMs: 260 }))),
  async system(lines, me, rate) {
    for (const [i, l] of lines.entries()) {
      if (cur !== me) throw { code: 'stopped' };
      emit({ id: me.id, state: 'speaking', line: i });
      let wait;
      await new Promise((ok, no) => {
        const u = me.u = new SpeechSynthesisUtterance(l.text); u.lang = 'ja-JP'; u.rate = rate();
        u.voice = sys[l.who && sys.length > 1 ? 1 : 0]; if (l.who && sys.length < 2) u.pitch = 0.75;
        u.onstart = () => clearTimeout(wait); u.onend = ok; u.onerror = e => no({ code: e.error }); synth.resume(); synth.speak(u);
        wait = setTimeout(() => { if (cur === me) { synth.cancel(); no({ code: 'unavailable' }); } else no({ code: 'stopped' }); }, 4000); // 有的浏览器既不出声也不报错
      }).finally(() => clearTimeout(wait));
    }
  },
  /** AI 的自然语音：第一次生成，之后从这台设备取。念出来的字和原文对不上就不用 */
  ai: (lines, me, rate) => ENGINE.play(lines, me, rate, async l => {
    const voice = l.who ? 'cedar' : 'marin', id = `say:${voice}:${l.text}:${l.alt || ''}`, was = await recall(id); if (was) return was.arrayBuffer();
    const r = await speech(l.text, { voice, yomi: l.alt }).catch(e => { throw { code: 'unavailable', why: e?.code }; }), a = norm(l.text), b = norm(r.said || l.text);
    if (Math.max(same(diff(a, b)), l.alt ? same(diff(norm(l.alt), b)) : 0) < .75) throw { code: 'unavailable' };
    await store2(id, r.blob, 'audio/mpeg'); return r.blob.arrayBuffer();
  }),
  pack: (lines, me, rate) => ENGINE.play(lines, me, rate, l => clip(pack.get(key(l)))),
  async play(lines, me, rate, take) {
    for (const [i, l] of lines.entries()) {
      const buf = await take(l);
      if (cur !== me) throw { code: 'stopped' };
      emit({ id: me.id, state: 'speaking', line: i });
      const url = URL.createObjectURL(new Blob([buf], { type: 'audio/mpeg' }));
      let wait;
      await new Promise((ok, no) => {
        const bad = () => no({ code: cur === me ? 'unavailable' : 'stopped' }), play = again => player.play().then(() => {
          clearTimeout(wait); player.onpause = () => { if (player.paused && !player.ended && cur === me) no({ code: 'stopped' }); }; // 来电、摘耳机、锁屏上按了暂停：收尾，让按钮复原
        }, e => { if (again && e.name === 'AbortError' && cur === me) play(); else bad(); });
        me.stop = () => no({ code: 'stopped' }); player.onended = ok; player.onerror = bad; player.onpause = null; player.src = url; player.playbackRate = rate(); wait = setTimeout(bad, 8000); play(true);
      }).finally(() => { clearTimeout(wait); URL.revokeObjectURL(url); });
      if (i < lines.length - 1) await new Promise(r => setTimeout(r, 260));
    }
  },
};
// 手机浏览器只允许在点击当下开始播放：先放一小段无声的录音，把播放器「解锁」，等录音取回来再换上
let player = null, quietUrl = '';
function unlock() {
  player ||= new Audio(); player.onended = player.onerror = player.onpause = null;
  route(); // iPhone 侧面开了静音也照样出声
  player.src = quietUrl ||= URL.createObjectURL(silence()); player.play().catch(() => {});
  if (IOS && synth && !unlock.done) { unlock.done = true; try { synth.speak(new SpeechSynthesisUtterance('')); } catch { /* 忽略 */ } } // 系统语音也要在点击当下先叫一次，之后才肯出声
}
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || /Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
/** iPhone 的系统语音跟着静音开关走，没声时程序察觉不到，先说一声 */
function tellMute() { if (!IOS || tellMute.done) return; tellMute.done = true; toast('这句用的是系统语音。没有声音的话，请打开 iPhone 侧面的响铃开关'); }
/** 播放中改语速，立刻生效 */
export function pace() { if ((cur?.by === 'pack' || cur?.by === 'ai') && cur.rate == null && player) player.playbackRate = store.prefs.rate; }
/** 0.05 秒的无声 WAV */
function silence() {
  const n = 800, v = new DataView(new ArrayBuffer(44 + n)), t = (at, s) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  t(0, 'RIFF'); v.setUint32(4, 36 + n, true); t(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true); v.setUint32(28, 16000, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); t(36, 'data'); v.setUint32(40, n, true);
  return new Blob([v], { type: 'audio/wav' });
}
/** 只取这一句（约 20 KB）；服务器不支持取一段时才下载整个文件 */
const clips = new Map(), files = new Map();
const keep = (m, k, p, max) => { m.set(k, p); p.catch(() => m.delete(k)); if (m.size > max) m.delete(m.keys().next().value); return p; };
/** 信号差时请求可能一直挂着：过了时限就放弃，换一种声音或给出提示 */
async function grab(n, ms, headers) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch('audio/' + names[n], { headers, signal: c.signal }); if (!r.ok) throw 0; return [r.status, await r.arrayBuffer()]; } finally { clearTimeout(t); }
}
function clip([k, n, at, len]) {
  if (files.has(n)) return files.get(n).then(b => b.slice(at, at + len));
  return clips.get(k) || keep(clips, k, (async () => {
    let r = await grab(n, 7000, { Range: `bytes=${at}-${at + len - 1}` }).catch(e => { if (e?.name === 'AbortError') throw { code: 'unavailable' }; return null; });
    if (r?.[0] === 206 && r[1].byteLength === len) return r[1];
    if (r?.[0] !== 200) r = await grab(n, 20000).catch(() => { throw { code: 'unavailable' }; });
    return (await keep(files, n, Promise.resolve(r[1]), 6)).slice(at, at + len);
  })(), 80);
}
export function hush(quiet) {
  const c = cur; cur = null; if (!c) return;
  if (c.by === 'claude') T?.stop().catch(() => {}); else if (c.by === 'system') synth?.cancel(); else { player?.pause(); c.stop?.(); }
  if (!quiet) emit({ id: null });
}
export const speaking = () => cur?.id ?? null;
/** 内置录音里的这一句（示范用）；没有就返回 null */
export async function clipOf(text) { const c = pack?.get(key({ text: clean(text) })); try { return c ? new Blob([await clip(c)], { type: 'audio/mpeg' }) : null; } catch { return null; } }

// —— 口述输入（日语）——
export const mic = {
  get ok() { return !!dic || canRecord && earOn(); },
  /** 必须直接在点击里调用。onText(完整文字, 是否已定稿) */
  start(onText, onEnd) {
    if (!dic) return listen(onText, onEnd);
    let done = ''; hush();
    const off = [dic.onFinal(({ text }) => { done += text; onText(done.trimStart(), true); }),
      dic.onPartial(({ text }) => onText((done + text).trimStart(), false)),
      dic.onState(({ state, reason }) => { if (state === 'idle') { off.forEach(f => f()); onEnd(reason); } })];
    return dic.start({ language: 'ja' }).catch(e => {
      off.forEach(f => f()); if (e.code === 'not_granted' || e.code === 'unavailable') { dic = null; paint(); } onEnd(e.code); throw e;
    });
  },
  /** 停下。网页版会等到听写完、文字写进去为止，并返回结果：completed / silent / stopped / 出错的代码 */
  stop: () => taping ? taping.stop() : dic?.stop().catch(() => {}),
  /** 停下，录到的不要了 */
  drop() { if (taping) { taping.gone = true; taping.stop(); } else dic?.stop().catch(() => {}); },
  get later() { return !dic; }, // 说完才出文字
  again() { const f = failed; if (!f || taping) return; failed = null; const me = session(f.onText, f.onEnd); me.stop = () => me.end; write(me, f.blob); },
};
// 网页版的口述：先录下来，停了再听写成文字。onEnd('writing') 表示录完了、正在听写
let taping = null, failed = null; // failed：没听写成的录音，可以再试一次
async function write(me, blob) {
  if (me.gone) return me.close('stopped'); // 说了不要的，不送出去
  me.onEnd('writing');
  try { const t = (await transcribe(blob)).trim(); if (t && !me.gone) me.onText(t, true); me.close(me.gone ? 'stopped' : t ? 'completed' : 'silent'); } catch (e) { failed = { blob, onText: me.onText, onEnd: me.onEnd }; me.close(me.gone ? 'stopped' : e?.code || 'failed'); }
}
const session = (onText, onEnd) => { let ok; const me = taping = { onText, onEnd, end: new Promise(r => { ok = r; }), close(why) { if (taping === me) taping = null; onEnd(why); ok(why); } }; return me; };
async function listen(onText, onEnd) {
  if (taping) return; hush(); failed = null; const me = session(onText, onEnd); let r = null, over = false;
  me.stop = async () => { if (over) return me.end; over = true; if (r) write(me, await r.stop()); return me.end; };
  try { r = await record({ max: 180, onMax: me.stop }); } catch (e) { return me.close(e.code); }
  if (over) { await r.stop(); me.close('stopped'); } // 麦克风还没打开就被叫停了
}
