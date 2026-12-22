import { openLive } from './openai.js';
import { openMic, closeMic, tape } from './record.js';
import { voiceRules } from './ai.js';
// 实时语音对话：声音由浏览器和 OpenAI 直接传。双方可以同时说话、互相打断
export const canCall = !window.claude && !!window.RTCPeerConnection && !!navigator.mediaDevices?.getUserMedia;
const LIMIT = 30 * 60, TAPE = 11 * 60; // 一场最多半小时；只录前 11 分钟，再长 AI 一次听不完

/** 把两边零碎的字幕拼成一句一句：换人说话才另起一条；说话中间对方插的相づち不打断原来那条 */
export function captions() {
  const list = [];
  return { list, add(me, text, start, end) {
    const last = list[list.length - 1], prev = list[list.length - 2];
    const cut = last && last.me === me && prev && start - last.end > 1200 && prev.end > last.start; // 隔了一阵、中间对方说过话：算新的一句
    const to = last && last.me === me && !cut ? last : !cut && prev && prev.me === me && start - prev.end < 900 ? prev : null;
    if (to) { to.j += text; to.end = Math.max(to.end, end); } else if (text.trim()) list.push({ me, j: text.trimStart(), start, end });
  } };
}
/** 等浏览器把可用的网络路径都写进 SDP */
async function gather(pc) {
  await pc.setLocalDescription(await pc.createOffer());
  if (pc.iceGatheringState !== 'complete') await new Promise(r => { const t = setTimeout(r, 3000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }; });
}
/** 不开麦克风，只接通一下就挂断：检查语音对话能不能用 */
export async function testCall() {
  const pc = new RTCPeerConnection(), dc = pc.createDataChannel('oai-events'); pc.addTransceiver('audio', { direction: 'recvonly' });
  try {
    const up = new Promise((ok, no) => { dc.onmessage = m => { try { if (JSON.parse(m.data).type === 'session.started') ok(); } catch { /* 忽略 */ } }; setTimeout(() => no({ code: 'net', detail: '接通后没有回应' }), 20000); }); up.catch(() => {});
    await gather(pc); const r = await openLive({ instructions: 'テストです。何も話さないでください。', voice: 'harema' }, pc.localDescription.sdp);
    await pc.setRemoteDescription({ type: 'answer', sdp: r.transport.sdp }); await up; dc.send(JSON.stringify({ type: 'session.close' })); await new Promise(r => setTimeout(r, 300));
  } finally { pc.close(); }
}
/** 开始通话。on({state, turns, code})：state 为 connecting / on / ended / failed */
export function startCall(scene, { voice = 'harema', patient = true, slow = false, on }) {
  const cap = captions(), ctl = new AbortController(); let pc, dc, mic, rec, t0 = 0, muted = false, over = null, asked = '', cut = false, lock = null, closed; const done = new Promise(r => { closed = r; });
  const audio = new Audio(); audio.autoplay = true; audio.setAttribute('playsinline', ''); audio.hidden = true; document.body.append(audio);
  const send = x => { if (dc?.readyState === 'open') dc.send(JSON.stringify({ event_id: 'e' + Math.random().toString(36).slice(2), ...x })); };
  // 通话时手一直不碰屏幕，别让它自动锁屏
  const awake = async () => { if (document.hidden || over) return; try { lock = await navigator.wakeLock?.request('screen'); if (over) lock?.release(); } catch { /* 不支持就算了 */ } };
  const clean = () => { document.removeEventListener('visibilitychange', awake); lock?.release().catch(() => {}); clearInterval(tick); ctl.abort(); try { dc?.close(); pc?.close(); } catch { /* 已经关了 */ } audio.srcObject = null; audio.remove(); };
  const turns = () => cap.list.map(({ me, j, start }) => ({ me, j: j.trim(), at: start / 1000 })).filter(t => t.j);
  const finish = async (state, code) => { if (over) return over; over = (async () => { const mine = await rec?.stop(); clean(); closeMic(mic); const r = { state, code, turns: turns(), mine, sec: t0 ? (Date.now() - t0) / 1000 : 0 }; on(r); return r; })(); return over; };
  const tick = setInterval(() => { const s = t0 && (Date.now() - t0) / 1000; if (s > TAPE) rec?.stop(); if (s > LIMIT) api.end('limit'); }, 1000);
  const got = e => {
    if (e.type === 'session.started') { t0 = Date.now(); rec = tape(mic, 32000); awake(); document.addEventListener('visibilitychange', awake); on({ state: 'on', turns: turns() }); }
    else if (e.type === 'session.input_transcript.delta') { cap.add(true, e.delta, e.start_ms, e.end_ms); on({ state: 'on', turns: turns() }); }
    else if (e.type === 'session.output_transcript.delta') { cap.add(false, e.delta, e.start_ms, e.end_ms); on({ state: 'on', turns: turns() }); }
    else if (e.type === 'session.delegation.created') send({ type: 'session.thinking.append', delegation_id: e.delegation?.id ?? null, content: '外部の助けは使えません。役のまま、自分で会話を続けてください。' });
    else if (e.type === 'session.closed') { closed(); finish(t0 ? 'ended' : 'failed', asked || (e.reason === 'content' ? 'refused' : e.reason === 'expired' ? 'expired' : 'net')); }
  };
  (async () => {
    try {
      mic = await openMic(); if (ctl.signal.aborted) return closeMic(mic);
      for (const t of mic.getAudioTracks()) { t.onended = () => finish(t0 ? 'ended' : 'failed', t0 ? 'mic_lost' : 'mic_failed'); t.onmute = () => { cut = true; }; t.onunmute = () => { cut = false; }; } // 来电、切到别的 App 时，系统会暂停或收走麦克风
      pc = new RTCPeerConnection(); pc.ontrack = e => { audio.srcObject = new MediaStream([e.track]); audio.play().catch(() => {}); };
      mic.getAudioTracks().forEach(t => pc.addTrack(t, mic)); dc = pc.createDataChannel('oai-events');
      dc.onmessage = m => { try { got(JSON.parse(m.data)); } catch (e) { console.error(e); } }; dc.onclose = () => { closed(); if (t0) finish('ended', asked || 'net'); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') finish(t0 ? 'ended' : 'failed', 'net'); };
      await gather(pc);
      const r = await openLive({ instructions: voiceRules(scene) + (slow ? '\n話す速さ：いつもより少しゆっくり、はっきり。' : ''), voice, speech_eagerness: patient ? 'low' : 'medium',
        input: [{ type: 'message', role: 'developer', content: [{ type: 'input_text', text: scene.open ? `今すぐ、日本語でこう話し始めてください：「${scene.open}」 言い終えたら黙って、相手の返事を待ってください。` : '今すぐ、役の人物として日本語で短く話しかけてください。言い終えたら黙って、相手の返事を待ってください。' }] }] }, pc.localDescription.sdp, ctl.signal);
      if (ctl.signal.aborted) return; await pc.setRemoteDescription({ type: 'answer', sdp: r.transport.sdp });
      setTimeout(() => { if (!t0) finish('failed', 'net'); }, 15000);
    } catch (e) { finish('failed', e?.code || 'net'); if (!e?.code) console.error(e); }
  })();
  const api = {
    /** 正常结束：先告诉对方挂断，等它确认，再停录音 */
    async end(why = 'done') { if (over) return over; asked ||= why; if (t0) { send({ type: 'session.close' }); await Promise.race([done, new Promise(r => setTimeout(r, 4000))]); return finish('ended', asked); } return finish('failed', 'cancelled'); },
    mute() { muted = !muted; mic?.getAudioTracks().forEach(t => { t.enabled = !muted; }); return muted; },
    cut: () => cut,
    sec: () => t0 ? (Date.now() - t0) / 1000 : 0,
  };
  on({ state: 'connecting', turns: [] }); return api;
}
