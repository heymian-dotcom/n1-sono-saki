import { html } from './dom.js';
// 假名、声调、注音、答案比对

export const toHira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));
export const hasKanji = s => /[一-龯々〆ヶ]/.test(s);
const SMALL = 'ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ';
export const moras = k => { const o = []; for (const c of k) { if (SMALL.includes(c) && o.length) o[o.length - 1] += c; else o.push(c); } return o; };

/** 词典式声调标记：高的部分画线，降调处折下 */
export function pitch(r, n, cls = '') {
  if (n == null) return html`<span class="pitch ${cls}" lang="ja">${r}</span>`;
  const m = moras(r);
  return html`<span class="pitch ${cls}" lang="ja" role="img" aria-label="${r}，声调 ${n} 型">${m.map((x, i) => {
    const p = i + 1, high = n === 0 ? p > 1 : n === 1 ? p === 1 : p > 1 && p <= n;
    const rise = p === 1 && n !== 1 && m.length > 1;
    return html`<i class="${high ? 'h' : ''}${n > 0 && p === n ? ' d' : ''}${rise ? ' u' : ''}">${x}</i>`;
  })}</span>`;
}
export const pitchName = (n, r) => n === 0 ? '平板' : n === 1 ? '头高' : n === moras(r).length ? '尾高' : '中高';

/** 给汉字部分注音，两端相同的假名不重复标 */
export function ruby(s, r) {
  if (!r || !hasKanji(s) || toHira(s) === toHira(r)) return html`${s}`;
  let a = 0, b = 0; const S = [...s], R = [...r], hs = [...toHira(s)], hr = [...toHira(r)];
  while (a < S.length && !hasKanji(S[a]) && hs[a] === hr[a]) a++;
  while (b < S.length - a && !hasKanji(S[S.length - 1 - b]) && hs[S.length - 1 - b] === hr[R.length - 1 - b]) b++;
  const mid = S.slice(a, S.length - b).join(''), rm = R.slice(a, R.length - b).join('');
  return html`${S.slice(0, a).join('')}<ruby>${mid}<rt>${rm}</rt></ruby>${b ? S.slice(-b).join('') : ''}`;
}

// 罗马字 → 平假名：没切到日语输入法时也能答题
const ROMA = (() => {
  const t = {}, v = 'aiueo';
  const rows = { '': 'あいうえお', k: 'かきくけこ', s: 'さしすせそ', t: 'たちつてと', n: 'なにぬねの', h: 'はひふへほ', m: 'まみむめも', r: 'らりるれろ', g: 'がぎぐげご', z: 'ざじずぜぞ', d: 'だぢづでど', b: 'ばびぶべぼ', p: 'ぱぴぷぺぽ' };
  for (const [c, ks] of Object.entries(rows)) [...v].forEach((x, i) => { t[c + x] = ks[i]; });
  Object.assign(t, { ya: 'や', yu: 'ゆ', yo: 'よ', wa: 'わ', wo: 'を', shi: 'し', chi: 'ち', tsu: 'つ', fu: 'ふ', ji: 'じ', ja: 'じゃ', ju: 'じゅ', jo: 'じょ', je: 'じぇ', sha: 'しゃ', shu: 'しゅ', sho: 'しょ', she: 'しぇ', cha: 'ちゃ', chu: 'ちゅ', cho: 'ちょ', che: 'ちぇ', fa: 'ふぁ', fi: 'ふぃ', fe: 'ふぇ', fo: 'ふぉ', thi: 'てぃ', dhi: 'でぃ', va: 'ゔぁ', vi: 'ゔぃ', vu: 'ゔ', ve: 'ゔぇ', vo: 'ゔぉ', jya: 'じゃ', jyu: 'じゅ', jyo: 'じょ', cya: 'ちゃ', cyu: 'ちゅ', cyo: 'ちょ', wi: 'うぃ', we: 'うぇ', tsa: 'つぁ', tsi: 'つぃ', tse: 'つぇ', tso: 'つぉ', la: 'ぁ', xa: 'ぁ', xya: 'ゃ', xyu: 'ゅ', xyo: 'ょ', xtu: 'っ', ltu: 'っ', '-': 'ー' });
  for (const [c, k] of Object.entries({ k: 'き', s: 'し', t: 'ち', n: 'に', h: 'ひ', m: 'み', r: 'り', g: 'ぎ', z: 'じ', d: 'ぢ', b: 'び', p: 'ぴ' })) for (const [y, s] of Object.entries({ ya: 'ゃ', yu: 'ゅ', yo: 'ょ' })) t[c + y] = k + s;
  return t;
})();
/** ime：像输入法那样把 nn 一律当作「ん」（kannann → かんあん） */
export function romaToKana(s, ime) {
  let o = '', i = 0; s = s.toLowerCase().replace(/[āâ]/g, 'aa').replace(/[īî]/g, 'ii').replace(/[ūû]/g, 'uu').replace(/[ōô]/g, 'ou').replace(/[ēê]/g, 'ee');
  while (i < s.length) {
    const c = s[i], d = s[i + 1];
    if (!/[a-z\-]/.test(c)) { if (c !== "'") o += c; i++; continue; }
    if (ime && c === 'n' && d === 'n') { o += 'ん'; i += 2; continue; }
    if (c === 'n' && (d === undefined || !/[aiueoy]/.test(d))) { o += 'ん'; i += d === 'n' && !/[aiueoy]/.test(s[i + 2] || '') ? 2 : 1; continue; }
    if (c === d && /[bcdfghjkmpqrstvwyz]/.test(c) || c === 't' && d === 'c') { o += 'っ'; i++; continue; }
    const k = [3, 2, 1].find(n => ROMA[s.slice(i, i + n)]);
    if (k) { o += ROMA[s.slice(i, i + k)]; i += k; } else { o += c; i++; }
  }
  return o;
}

export const norm = (s, ime) => { s = (s || '').normalize('NFKC').replace(/[\s、。，．,.!！?？「」『』（）()・〜~…]/g, ''); if (/[a-z]/i.test(s)) s = romaToKana(s, ime); return toHira(s); };
const typed = s => [...new Set([norm(s), norm(s, true)])].filter(Boolean);
export const sameReading = (input, r) => typed(input).includes(norm(r));
export const plain = j => j.replace(/[{}]/g, '');
export const cloze = j => { const m = j.match(/^(.*?)\{(.+?)\}(.*)$/s); return m && { pre: m[1], key: m[2], post: m[3] }; };
export const marked = (j, cls = 'key') => { const c = cloze(j); return c ? html`${c.pre}<b class="${cls}">${c.key}</b>${c.post}` : html`${plain(j)}`; };

/** 把活用形里的规范读音换成另一种通行读音：かんはつをいれず → かんぱつをいれず */
function swap(a, r, alt) {
  let i = 0, j = 0; while (i < r.length && r[i] === alt[i]) i++;
  while (j < Math.min(r.length, alt.length) - i && r[r.length - 1 - j] === alt[alt.length - 1 - j]) j++;
  const from = r.slice(0, r.length - j), to = alt.slice(0, alt.length - j); return from && a.startsWith(from) ? to + a.slice(from.length) : '';
}
const safe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 每段汉字写汉字或写假名都行：論を俟たない ＝ ろんをまたない ＝ 論をまたない */
function mixed(key, a) {
  const parts = key.split(/([一-龯々〆ヶ]+)/), m = a.match(new RegExp('^' + parts.map((p, i) => i % 2 ? '(.+?)' : safe(p)).join('') + '$'));
  return m && new RegExp('^' + parts.map((p, i) => i % 2 ? `(?:${p}|${safe(m[(i + 1) / 2])})` : safe(p)).join('') + '$');
}
/** 词典里的另一种写法套上句中的活用：ねぎらった → 労った */
function respell(key, w, alt) {
  let i = 0; while (i < key.length && key[i] === w[i]) i++;
  const tail = w.slice(i); return i && alt.endsWith(tail) ? alt.slice(0, alt.length - tail.length) + key.slice(i) : '';
}
const common = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
/** 比对填空答案：yes 对；form 词对但活用不对；near 意思相近的另一个说法；no 不对 */
export function judge(input, card, ex) {
  const c = cloze(ex.j), key = norm(c.key), w = norm(card.w), r = norm(card.r || ''), a = norm(ex.a || '') || (key === w ? r : ''), vs = typed(input);
  if (!vs.length) return 'no';
  const spell = [[key, a], ...(card.alt || []).map(x => [respell(key, w, norm(x)), a]), ...(card.r2 || []).map(x => [key, swap(a, r, norm(x))])].filter(x => x[0]);
  if (vs.some(v => spell.some(([k, y]) => v === k || y && (v === y || mixed(k, y)?.test(v))))) return 'yes';
  if (card.d === 'bunpou') {
    // 接续栏、标题里列出的同一语法的别的说法也成立；只是词尾不同的算「形式不对」
    const own = [card.w, ...String(card.form || '').split(/[／/＋+・、（）()；\s]/)].flatMap(x => String(x).split(/[／/]/)).map(x => norm(x)).filter(x => x.length > 2);
    for (const v of vs) if (own.includes(v)) return v.startsWith(key) || key.startsWith(v) || common(v, key) >= key.length - 1 ? 'form' : 'yes';
    if (vs.some(v => (card.ex || []).some(e => norm(cloze(e.j)?.key) === v || norm(e.a) === v))) return 'near';
  }
  if (vs.some(v => v === w || v === r)) return 'form';
  // 只差最后一两个假名：词想对了，活用没写对
  if (/[五一イ変慣諺表]/.test(card.pos || '') && vs.some(v => common(v, r) >= Math.max(2, r.length - 1) || common(v, w) >= Math.max(1, w.length - 1))) return 'form';
  const near = [...(card.cmp || []).map(x => x.g), ...(card.syn || [])].flatMap(x => x.split(/[／/・]/)).map(x => norm(x.replace(/[（(].*?[）)]/g, '')));
  return vs.some(v => near.some(n => n.length > 1 && (v === n || common(v, n) >= Math.max(3, n.length - 1)))) ? 'near' : 'no';
}

// 同一个词写汉字还是写假名都算对：听写时先统一成假名再比
const KANA = { 致し: 'いたし', 致す: 'いたす', 頂: 'いただ', 戴: 'いただ', 下さ: 'くださ', 出来: 'でき', 宜し: 'よろし', 有難: 'ありがと', 沢山: 'たくさん', 是非: 'ぜひ', 御: 'ご', 貴方: 'あなた', 何: 'なに', 事: 'こと', 時: 'とき', 物: 'もの', 所: 'ところ', 訳: 'わけ', 筈: 'はず', 為: 'ため', 様: 'よう', 位: 'くらい', 程: 'ほど', 方: 'ほう', 上: 'うえ', 中: 'なか', 私: 'わたし', 俺: 'おれ', 僕: 'ぼく', 子供: 'こども', 子ども: 'こども', 友達: 'ともだち', 畳: 'たた', 代わ: 'かわ', 変わ: 'かわ', 分か: 'わか', 判: 'わか', 良: 'よ', 無: 'な', 居: 'い', 言: 'い', 見: 'み', 来: 'き', 行: 'い', 思: 'おも', 持: 'も', 置: 'お', 続: 'つづ', 全て: 'すべて', 一つ: 'ひとつ', 二つ: 'ふたつ', 直ぐ: 'すぐ', 既に: 'すでに', 殆ど: 'ほとんど', 丁度: 'ちょうど', 折角: 'せっかく', 流石: 'さすが', 矢張り: 'やはり', 暫く: 'しばらく', 早速: 'さっそく' };
export function kanaize(s, yomi) {
  const l = [...yomi, ...Object.entries(KANA)].sort((a, b) => b[0].length - a[0].length);
  let o = ''; for (let i = 0; i < s.length;) { const h = l.find(([k]) => s.startsWith(k, i)); if (h) { o += h[1]; i += h[0].length; } else o += s[i++]; }
  return norm(o);
}
/** 逐字比对，返回 [{t:'=',s}|{t:'-',s}|{t:'+',s}]：- 是漏听的，+ 是多写的 */
export function diff(a, b) {
  a = [...a]; b = [...b]; const n = a.length, m = b.length, d = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) d[i][j] = a[i] === b[j] ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
  const o = []; const add = (t, s) => { const l = o[o.length - 1]; l && l.t === t ? l.s += s : o.push({ t, s }); };
  let i = 0, j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { add('=', a[i]); i++; j++; }
    else if (i < n && (j >= m || d[i + 1][j] >= d[i][j + 1])) add('-', a[i++]);
    else add('+', b[j++]);
  }
  return o;
}
export const same = parts => { const eq = parts.filter(p => p.t === '=').reduce((a, p) => a + p.s.length, 0), all = parts.reduce((a, p) => a + p.s.length, 0); return all ? eq / all : 0; };
