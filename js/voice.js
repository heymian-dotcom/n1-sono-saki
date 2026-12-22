import { store } from './store.js';
import { hash } from './dom.js';
import { load } from './live.js';
// 朗读。三种声音：Claude 的声音、系统自带的日语语音、内置录音（离线合成，只覆盖自带的内容）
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
  load('audio.json').then(l => { names = l.files; pack = new Map(l.clips.map(x => [x[0], x])); paint(); }).catch(() => {});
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
  tried = true; paint();
  dic = await use('dictation'); paint();
}
const deny = () => { denied = true; T = null; paint(); };
export const voiceOff = () => denied && !voices().length;
const ja = () => !langs || langs.includes('ja');
/** 能用的声音，按优先顺序 */
export function voices() {
  const have = { claude: !!T, system: sys.length > 0, pack: !!pack };
  if (denied) return ['system', 'pack'].includes(store.prefs.voice) && have[store.prefs.voice] ? [store.prefs.voice] : [];
  const auto = T && ja() && !owned ? ['claude', 'system', 'pack'] : ['system', 'pack', 'claude'];
  return [store.prefs.voice, ...auto].filter((v, i, a) => have[v] && a.indexOf(v) === i);
}
export const canSpeak = () => voices().length > 0;
export const voiceInfo = () => ({ claude: !!T, system: sys.map(v => v.name), pack: !!pack, tried });
export function paint() { document.body?.classList.toggle('has-voice', canSpeak()); document.body?.classList.toggle('has-mic', !!dic); emit({}); }

const clean = s => s.replace(/[{}〜~]/g, '');
const key = l => hash(l.text + (l.who ? '#1' : ''));
/** 只剩内置录音时，没有录音的句子不显示喇叭 */
export const covered = text => { const v = voices(); return v.length > 0 && (v[0] !== 'pack' || v.length > 1 || pack.has(key({ text: clean(text) }))); };

/** 朗读一句，或 [{j, who}] 多人对话；resolve 表示读完，reject 表示中断。alt：给合成语音用的假名读法 */
export async function say(what, { id = 'x', rate, alt } = {}) {
  const lines = (Array.isArray(what) ? what : [{ j: what }]).map(l => ({ text: clean(l.j), who: l.who || 0 }));
  rate ??= store.prefs.rate; hush(true); if (!lines.length) return;
  const me = cur = { id }; emit({ id, state: 'starting' });
  const todo = voices().filter(v => v !== 'pack' || lines.every(l => pack.has(key(l))));
  if (todo.includes('pack')) unlock();
  let err = { code: 'unavailable' };
  try {
    for (const by of todo) {
      me.by = by;
      try { await ENGINE[by](by === 'pack' ? lines : alt ? [{ text: alt, who: 0 }] : lines, me, rate); return; }
      catch (e) { err = e; if (e?.code === 'not_granted') deny(); if (cur !== me || !['unavailable', 'upstream_error', 'rate_limited', 'synthesis-failed', 'voice-unavailable', 'language-unavailable', 'network'].includes(e?.code)) throw e; }
    }
    throw err;
  } finally { if (cur === me) { cur = null; emit({ id: null }); } }
}
const ENGINE = {
  claude: (lines, me, rate) => T.speak(lines.map(l => ({ text: l.text, voice: l.who ? 'glassy' : 'buttery', language: 'ja', rate, gapBeforeMs: 260 }))),
  async system(lines, me, rate) {
    for (const [i, l] of lines.entries()) {
      if (cur !== me) throw { code: 'stopped' };
      emit({ id: me.id, state: 'speaking', line: i });
      await new Promise((ok, no) => {
        const u = me.u = new SpeechSynthesisUtterance(l.text); u.lang = 'ja-JP'; u.rate = rate;
        u.voice = sys[l.who && sys.length > 1 ? 1 : 0]; if (l.who && sys.length < 2) u.pitch = 0.75;
        u.onend = ok; u.onerror = e => no({ code: e.error }); synth.speak(u);
      });
    }
  },
  async pack(lines, me, rate) {
    for (const [i, l] of lines.entries()) {
      const [, file, at, len] = pack.get(key(l)), buf = await clipFile(file);
      if (cur !== me) throw { code: 'stopped' };
      emit({ id: me.id, state: 'speaking', line: i });
      const url = URL.createObjectURL(new Blob([buf.slice(at, at + len)], { type: 'audio/mpeg' }));
      await new Promise((ok, no) => { me.stop = () => no({ code: 'stopped' }); player.onended = ok; player.onerror = () => no({ code: 'unavailable' }); player.src = url; player.playbackRate = rate; player.play().catch(e => no({ code: e.name === 'AbortError' ? 'stopped' : 'unavailable' })); }).finally(() => URL.revokeObjectURL(url));
      if (i < lines.length - 1) await new Promise(r => setTimeout(r, 260));
    }
  },
};
// 手机浏览器只允许在点击当下开始播放：先放一段空白，把播放器「解锁」，等录音取回来再换上
let player = null;
function unlock() { player ||= new Audio(); player.onended = player.onerror = null; player.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='; player.play().catch(() => {}); }
const files = new Map();
function clipFile(n) {
  if (!files.has(n)) { files.set(n, fetch('audio/' + names[n]).then(r => { if (!r.ok) throw { code: 'unavailable' }; return r.arrayBuffer(); }).catch(() => { files.delete(n); throw { code: 'unavailable' }; })); if (files.size > 6) files.delete(files.keys().next().value); }
  return files.get(n);
}
export function hush(quiet) {
  const c = cur; cur = null; if (!c) return;
  if (c.by === 'claude') T?.stop().catch(() => {}); else if (c.by === 'system') synth?.cancel(); else { player?.pause(); c.stop?.(); }
  if (!quiet) emit({ id: null });
}
export const speaking = () => cur?.id ?? null;

// —— 口述输入（日语）——
export const mic = {
  get ok() { return !!dic; },
  /** 必须直接在点击里调用。onText(完整文字, 是否已定稿) */
  start(onText, onEnd) {
    let done = ''; hush();
    const off = [dic.onFinal(({ text }) => { done += text; onText(done.trimStart(), true); }),
      dic.onPartial(({ text }) => onText((done + text).trimStart(), false)),
      dic.onState(({ state, reason }) => { if (state === 'idle') { off.forEach(f => f()); onEnd(reason); } })];
    return dic.start({ language: 'ja' }).catch(e => {
      off.forEach(f => f()); if (e.code === 'not_granted' || e.code === 'unavailable') { dic = null; paint(); } onEnd(e.code); throw e;
    });
  },
  stop: () => dic?.stop().catch(() => {}),
};
