"""validate.py [deck…] : raw/<deck>.*.json の形式・読み・字体・設問を検査。引数なしで全 deck"""
import json, glob, sys, re, os, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lookup import words as entries
import fugashi
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
VOC='wago kango katakana kanyou yoji keiyou onoma doukei nandoku'.split()
ALL=VOC+'bunpou collo ruigi keigo honyaku sakubun kaiwa dokkai dictation choukai'.split()
POS='名 名・する 名・形動 自五 他五 自他五 自一 他一 自他一 サ変 イ形 ナ形 副 副・する 接続 連体 慣用 諺 四字 表現'.split()
REG=list('中書口硬俗')
KANA=re.compile(r'^[ぁ-ゖァ-ヺーゝゞ・、。！？「」\s〜]+$')
tg=fugashi.Tagger()
def hira(s): return ''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def kana(s): return hira(''.join((w.feature.kana or w.surface) if w.feature.kana not in (None,'*') else w.surface for w in tg(s)))
E=[];W=[]
def err(p,m): E.append(f'ERROR {p}: {m}')
def warn(p,m): W.append(f'WARN  {p}: {m}')
OKJ=set('―—–…‥〜～･•①②③④⑤')
def ja(p,s,f,req=True):
    if not isinstance(s,str) or not s.strip():
        if req: err(p,f'{f} が空')
        return
    bad=[c for c in s if c not in OKJ and not enc(c,'cp932')]
    if bad: err(p,f'{f} に日本語の字体でない文字 {"".join(sorted(set(bad)))} : {s[:40]}')
def enc(c,cs):
    try: c.encode(cs); return True
    except UnicodeEncodeError: return False
QUOTE=re.compile(r'「[^「」]*(?:「[^「」]*」[^「」]*)*」|『[^『』]*』')
def zh(p,s,f,req=True):
    if not isinstance(s,str) or not s.strip():
        if req: err(p,f'{f} 为空')
        return
    t=QUOTE.sub('',s)
    bad=[c for c in t if '\u4e00'<=c<='\u9fff' and not enc(c,'gb2312')]
    if bad: warn(p,f'{f} 引号外有非简体字 {"".join(sorted(set(bad)))} : {s[:50]}')
    k=re.findall(r'[ぁ-ゖァ-ヺ]{2,}',t)
    if k: warn(p,f'{f} 引号外有假名 {k[:3]} : {s[:50]}')
def lst(p,o,f,lo,hi):
    v=o.get(f)
    if not isinstance(v,list) or not lo<=len(v)<=hi: err(p,f'{f} 数量应为 {lo}–{hi}'); return []
    return v
def ex(p,e,i,w=None,r=None):
    q=f'{p}.ex{i}'
    ja(q,e.get('j'),'j'); zh(q,e.get('z'),'z')
    if not e.get('src'): err(q,'缺出处 src')
    m=re.findall(r'\{([^{}]+)\}',e.get('j') or '')
    if len(m)!=1 or (e['j'].count('{')!=1): err(q,'{} 必须恰好一处'); return
    a=e.get('a') or ''
    if not KANA.match(a): err(q,f'a 必须全假名: {a!r}'); return
    k=kana(m[0]); full=kana(e['j'].replace('{','').replace('}',''))
    if hira(a)!=k and hira(a) not in full: warn(q,f'「{m[0]}」的读音 a={a} ，分词器读作 {k}')
    if w:
        base=set(c for c in w if '\u4e00'<=c<='\u9fff') or set(w[:2])
        if not base & set(m[0]) and hira(a)[:2]!=hira(r or '')[:2] and hira(a)[:2] not in hira(r or ''): warn(q,f'圈住的「{m[0]}」看不出是「{w}」')
def ques(p,q,lo=4,blank=True):
    if not isinstance(q,dict): err(p,'q 不是对象'); return
    ja(p,q.get('s'),'s'); o=lst(p,q,'o',lo,4); y=lst(p,q,'why',len(o) or lo,len(o) or 4)
    for x in o: ja(p,x,'o')
    for x in y: zh(p,x,'why')
    if len(set(o))!=len(o): err(p,'选项重复')
    if not isinstance(q.get('a'),int) or not 0<=q['a']<len(o): err(p,'a 越界')
    if blank:
        if (q.get('s') or '').count('＿＿')!=1 or '＿＿＿' in q['s']: err(p,'s 必须恰好一处「＿＿」')
        zh(p,q.get('z'),'z')
        if not (q.get('src') or {}).get('k'): err(p,'题干缺出处 src')
    if any(re.search(r'[A-DＡ-Ｄ][项選选]|第[一二三四]个选项|选项[一二三四1-4A-D]',x or '') for x in y): err(p,'why 里用位置指代选项')
def voc(d,p,o):
    w,r=o.get('w'),o.get('r')
    ja(p,w,'w')
    if not r or not KANA.match(r): err(p,f'r 必须是假名: {r!r}')
    if o.get('pos') not in POS: err(p,f'pos 不在列表: {o.get("pos")}')
    if o.get('lv') not in (1,2,3): err(p,'lv 应为 1–3')
    if o.get('reg') not in REG: err(p,'reg 不对')
    zh(p,o.get('zh'),'zh'); ja(p,o.get('ja'),'ja'); zh(p,o.get('nu'),'nu')
    if len(o.get('nu') or '')<25: warn(p,'nu 太短')
    for c in lst(p,o,'col',1,4): ja(p,c,'col')
    for c in lst(p,o,'syn',0,4): ja(p,c,'syn')
    for i,e in enumerate(lst(p,o,'ex',1,2)): ex(p,e,i+1,w,r)
    if d=='doukei': zh(p,o.get('cn'),'cn'); zh(p,o.get('eq'),'eq')
    es=entries(w or '')
    if es:
        ks={hira(k) for e in es for k in e['kana']}
        if hira(r or '') not in ks: warn(p,f'读音 {r} 不在 JMdict: {sorted(ks)[:5]}')
    elif d not in ('kanyou','nandoku'): warn(p,'JMdict 里没有这个写法，请确认')
    elif d=='kanyou' and kana(w)!=hira(r or ''): warn(p,f'JMdict 无此条；分词器读作 {kana(w)}，你写 {r}')
def check(d):
    items=[]
    for f in sorted(glob.glob(f'{ROOT}/raw/{d}.*.json'),key=lambda f:int(re.findall(r'\.(\d+)\.json$',f)[0])):
        try: a=json.load(open(f,encoding='utf-8'))
        except Exception as x: E.append(f'ERROR {os.path.basename(f)}: JSON 解析失败 {x}'); continue
        items+=[(os.path.basename(f),i,o) for i,o in enumerate(a)]
    seen=collections.Counter()
    for f,i,o in items:
        key=o.get('w') or o.get('t') or o.get('s') or o.get('sit') or o.get('zh') or o.get('j') or '?'
        p=f'{f}[{i}] {key[:16]}'; seen[key]+=1
        if seen[key]==2: err(p,'同 deck 内重复')
        try:
            if d in VOC: voc(d,p,o)
            elif d=='bunpou':
                ja(p,o.get('w'),'w'); ja(p,o.get('form'),'form') ; zh(p,o.get('zh'),'zh'); ja(p,o.get('ja'),'ja'); zh(p,o.get('nu'),'nu')
                if not KANA.match(o.get('r') or ''): err(p,'r 必须是假名')
                if o.get('lv') not in (1,2,3) or o.get('reg') not in REG: err(p,'lv/reg')
                for c in lst(p,o,'cmp',1,8): ja(p,c.get('g'),'cmp.g'); zh(p,c.get('d'),'cmp.d')
                for k,e in enumerate(lst(p,o,'ex',3,3)): ex(p,e,k+1)
                for k,q in enumerate(lst(p,o,'q',2,2)): ques(f'{p}.q{k+1}',q,3)
            elif d=='collo':
                ques(p,o,3); ja(p,o.get('pt'),'pt')
                if o.get('k') not in ('搭配','助词','自他','接续','副词呼应'): err(p,'k')
            elif d=='ruigi':
                ja(p,o.get('t'),'t'); zh(p,o.get('sum'),'sum')
                for x in lst(p,o,'items',2,4): ja(p,x.get('w'),'w'); zh(p,x.get('d'),'d'); ja(p,x.get('ex'),'ex'); zh(p,x.get('ez'),'ez')
                for k,q in enumerate(lst(p,o,'q',2,2)): ques(f'{p}.q{k+1}',q,3) if len(o['items'])>2 else ques(f'{p}.q{k+1}',q,2)
            elif d=='keigo':
                zh(p,o.get('sit'),'sit'); ja(p,o.get('raw'),'raw'); zh(p,o.get('pt'),'pt')
                for g in lst(p,o,'good',2,3): ja(p,g,'good')
                for g in lst(p,o,'phr',1,4):
                    ja(p,g.get('w'),'phr.w'); zh(p,g.get('zh'),'phr.zh')
                    if not g.get('ex'): err(p,'phr 缺真实用例 ex')
                    else: ja(p,g['ex'].get('j'),'phr.ex.j'); zh(p,g['ex'].get('z'),'phr.ex.z')
                if not o.get('rule'): warn(p,'没有 rule')
                ques(p+'.q',o.get('q'))
            elif d=='honyaku':
                zh(p,o.get('zh'),'zh'); zh(p,o.get('trap'),'trap')
                ja(p,o.get('orig'),'orig')
                if o.get('alt'): ja(p,o['alt'],'alt')
                if not o.get('src'): err(p,'缺 src')
                for g in lst(p,o,'key',1,4): ja(p,g,'key')
                if o.get('lv') not in (1,2,3): err(p,'lv')
            elif d=='sakubun':
                ja(p,o.get('t'),'t'); zh(p,o.get('zh'),'zh')
                for g in lst(p,o,'hint',3,8): ja(p,g,'hint')
                for g in lst(p,o,'check',2,5): zh(p,g,'check')
                if o.get('type')=='要約' and not 350<=len(''.join(o.get('p') or []))<=800: err(p,'要約の原文の長さ')
                if o.get('type')=='意見文' and not o.get('quote'): err(p,'缺 quote')
            elif d=='kaiwa':
                ja(p,o.get('ai'),'ai'); ja(p,o.get('open'),'open'); ja(p,o.get('twist'),'twist')
                for f_ in ('t','me','goal'): zh(p,o.get(f_),f_)
                for g in lst(p,o,'keys',4,8): ja(p,g,'keys')
            elif d=='dokkai':
                ja(p,o.get('t'),'t'); ja(p,o.get('gist'),'gist'); zh(p,o.get('note'),'note')
                ps=lst(p,o,'p',3,9); body=''.join(ps)
                for x in ps: ja(p,x,'p')
                if not 450<=len(body)<=1300: err(p,f'正文 {len(body)} 字')
                zh(p,o.get('intro'),'intro')
                if not 70<=len(o.get('gist') or '')<=140: warn(p,f'gist {len(o.get("gist") or "")} 字')
                for k,q in enumerate(lst(p,o,'q',3,4)): ques(f'{p}.q{k+1}',q,4,False)
                for x in lst(p,o,'words',8,12):
                    ja(p,x.get('w'),'words.w'); zh(p,x.get('zh'),'words.zh')
                    es=entries(x.get('w') or '')
                    if es and hira(x['r']) not in {hira(z) for e in es for z in e['kana']}: warn(p,f'{x["w"]} 読み {x["r"]}')
                    st=(x.get('w') or '')[:2]
                    if st[:1] not in body: warn(p,f'words「{x.get("w")}」不在正文里')
            elif d=='dictation':
                ja(p,o.get('j'),'j'); zh(p,o.get('z'),'z'); zh(p,o.get('pt'),'pt')
                if not 10<=len(o['j'])<=55: warn(p,f'长度 {len(o["j"])}')
                if not o.get('src'): err(p,'缺 src')
            elif d=='choukai':
                ja(p,o.get('t'),'t'); zh(p,o.get('scene'),'scene'); zh(p,o.get('pt'),'pt')
                for x in lst(p,o,'lines',6,20):
                    ja(p,x.get('j'),'line')
                    if x.get('s') not in o['sp']: err(p,'说话人不在 sp 里')
                for k,q in enumerate(lst(p,o,'q',2,2)): ques(f'{p}.q{k+1}',q,4,False)
        except Exception as x: err(p,f'结构异常 {type(x).__name__} {x}')
    print(f'{d}: {len(items)} 条')
    return items
if __name__=='__main__':
    ds=[a for a in sys.argv[1:] if not a.startswith('-')] or ALL
    own=collections.defaultdict(list)
    for d in ds:
        for f,i,o in check(d):
            if d in VOC: own[o.get('w')].append(d)
    if len(ds)>1:
        for w,x in own.items():
            if len(set(x))>1: W.append(f'WARN  跨 deck 重复: {w} {x}')
    print('\n'.join(E+W)); print(f'—— ERROR {len(E)}  WARN {len(W)}')
