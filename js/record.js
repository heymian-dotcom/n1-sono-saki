// 录音。网页版自己录；claude.ai 里用平台的口述功能，不走这里
export const canRecord = !window.claude && !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
const TYPE = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'];
let mics = 0; const shut = new WeakSet(); // 开着的麦克风有几路
/** iPhone：录音前把声音通道切到「边放边录」，全部录完才切回只播放。录到一半切走，系统会把麦克风掐掉 */
export const route = () => { try { if (navigator.audioSession) navigator.audioSession.type = mics ? 'play-and-record' : 'playback'; } catch { /* 旧系统没有这一项 */ } };
const fail = e => Object.assign(new Error('mic'), { code: e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'not_granted' : e?.name === 'NotFoundError' ? 'no_mic' : 'mic_failed' });
export const micError = e => ({ not_granted: navigator.standalone ? '没有麦克风权限。到 iPhone 的「设置」里找到 Safari →「麦克风」，改成允许，再重新打开。' : '没有麦克风权限。iPhone 请点地址栏左边的按钮 → 网站设置 → 麦克风 → 允许。', no_mic: '没有找到麦克风。', mic_failed: '麦克风打不开，可能正被别的程序占用。' })[e?.code];
export async function openMic() {
  mics++; route();
  try { return await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); } catch (e) { mics--; route(); throw fail(e); }
}
export const closeMic = s => { if (!s || shut.has(s)) return; shut.add(s); s.getTracks().forEach(t => t.stop()); mics--; route(); };
/** 把一路声音录成文件；返回 { stop(): Promise<Blob> } */
export function tape(stream, bits = 32000) {
  const type = TYPE.find(t => MediaRecorder.isTypeSupported?.(t)), rec = new MediaRecorder(stream, { ...(type && { mimeType: type }), audioBitsPerSecond: bits }), parts = []; let done;
  const end = new Promise(ok => { rec.ondataavailable = e => { if (e.data.size) parts.push(e.data); }; rec.onstop = () => ok(new Blob(parts, { type: rec.mimeType || type || 'audio/webm' })); });
  rec.start(1000); return { stop() { done ||= (rec.state === 'inactive' || rec.stop(), end); return done; } };
}
/** 录一段：返回 { stop(): Promise<Blob>, level(): 0–1 }。max 秒后自动停，停时调用 onMax */
export async function record({ max = 60, onMax } = {}) {
  const s = await openMic(), t0 = Date.now(); let t, ctx, an, buf; try { t = tape(s, 48000); } catch (e) { closeMic(s); throw fail(e); }
  try { ctx = new (window.AudioContext || window.webkitAudioContext)(); an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(s).connect(an); buf = new Uint8Array(512); } catch { ctx = null; }
  const timer = setTimeout(() => onMax?.(), max * 1000);
  const r = { sec: () => (Date.now() - t0) / 1000, level() { if (!an) return 0; an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); return Math.min(1, m / 80); }, async stop() { clearTimeout(timer); const b = await t.stop(); closeMic(s); ctx?.close().catch(() => {}); return b; } };
  return r;
}
