"""raw/*.json → data/*.json：分配稳定 id、补声调与异读、给文章分词注音。"""
import json, glob, re, os, sys, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lookup import words as entries, accents, con
import fugashi
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tg=fugashi.Tagger(); ACC=accents()
hira=lambda s:''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def fnv(s):
    h=0x811c9dc5
    for b in s.encode('utf-8'): h=((h^b)*0x01000193)&0xffffffff
    return format(h,'07x')[-7:]
ids=set(); STAMP='--stamp' in sys.argv
def mk(p,s,o=None):
    if o is not None and o.get('id'): ids.add(o['id']); return o['id']
    i=p+fnv(s)
    while i in ids: s+='#'; i=p+fnv(s)
    ids.add(i)
    if o is not None and STAMP: o['id']=i
    return i
SRC=json.load(open(f'{ROOT}/raw/sources.json',encoding='utf-8')) if os.path.exists(f'{ROOT}/raw/sources.json') else {}
RUBY=json.load(open(f'{ROOT}/raw/ruby.json',encoding='utf-8')) if os.path.exists(f'{ROOT}/raw/ruby.json') else {}
skey=lambda s:':'.join(str(s[k]) for k in ('k','work','para','to','id','doc','page') if k in s)
def cited(o):
    """src（出典の番号）を表示用データに置き換える"""
    if isinstance(o,dict): return {k:(SRC[skey(v)] if k in ('src','poll') and isinstance(v,dict) and skey(v) in SRC else cited(v)) for k,v in o.items() if k!='page'}
    return [cited(x) for x in o] if isinstance(o,list) else o
RAW={}
def rd(d):
    out=[]
    for f in sorted(glob.glob(f'{ROOT}/raw/{d}.*.json'),key=lambda f:int(re.findall(r'\.(\d+)\.json$',f)[0])): a=json.load(open(f,encoding='utf-8')); RAW[f]=a; out+=a
    return out
def dump(name,rows):
    rows=walk(cited(rows))
    with open(f'{ROOT}/data/{name}','w',encoding='utf-8') as f: f.write('[\n'+',\n'.join(json.dumps(r,ensure_ascii=False,separators=(',',':')) for r in rows)+'\n]\n')
    print(f'{name}: {len(rows)} 条 {os.path.getsize(f"{ROOT}/data/{name}")//1024} KB')
VOC='wago kango katakana kanyou yoji keiyou onoma doukei nandoku'.split()

def accent(w,r):
    alt=[(k,x) for e in entries(w) if hira(r) in [hira(z) for z in e['kana']] for k in e['kanji'] for x in (r,hira(r))]
    if re.search(r'(する|な|に|と)$',w) and len(w)>3: alt+=[(re.sub(r'(する|な|に|と)$','',w),re.sub(r'(する|な|に|と)$','',r))]
    for k in [(w,r),(w,hira(r)),(r,r),(r,'')]+alt:
        if k in ACC:
            ns=[int(x) for x in re.findall(r'\d+',ACC[k])]
            mora=len(re.findall(r'[^ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ]',r))
            ns=[n for n in dict.fromkeys(ns) if n<=mora]
            if ns: return ns[:2]
    return None
def altread(w,r):
    """JMdict 上の別読み（不規則・廃用を除く）"""
    out=[]
    for e in entries(w):
        if w not in e['kanji'] or hira(r) not in [hira(k) for k in e['kana']]: continue
        for k in e['kana']:
            bad=con.execute('select 1 from KNI n join Kana a on a.ID=n.kid where a.idseq=? and a.text=? and (n.text like "%irregular%" or n.text like "%out-dated%" or n.text like "%search%" or n.text in ("ik","ok","sk","rk"))',(e['id'],k)).fetchone()
            only=[x[0] for x in con.execute('select r.text from KNR r join Kana a on a.ID=r.kid where a.idseq=? and a.text=?',(e['id'],k))]
            if not bad and (not only or w in only) and hira(k)!=hira(r) and k not in out: out.append(k)
    return out[:3]
def cn_quote(o):
    """说明文字里引的是中文（含简体字或中文标点）时，把「」换成“”，页面据此决定字体"""
    if isinstance(o,str):
        def f(m):
            t=m.group(1)
            if re.search(r'[ぁ-ヺ]',t): return m.group(0)
            try: t.encode('cp932'); zh=bool(re.search(r'[，；：！？]',t))
            except UnicodeEncodeError: zh=True
            return '“'+t+'”' if zh else m.group(0)
        return re.sub(r'「([^「」]*)」',f,o)
    return [cn_quote(x) for x in o] if isinstance(o,list) else o
ZH=('zh','nu','cn','eq','d','why','sum','pt','trap','note','check','z','sit','scene','goal','me','ez')
def walk(o):
    if isinstance(o,str): return o.replace('／″＼','〴〵').replace('／＼','〳〵') # 底本の「くの字点」
    if isinstance(o,dict): return {k:(cn_quote(v) if k in ZH else walk(v)) for k,v in o.items()}
    return [walk(x) for x in o] if isinstance(o,list) else o
def altwrite(w,r):
    """JMdict 上の別表記（同じ読みのもの）：ねぎらう → 労う。填空判分用"""
    out=[]
    for e in entries(w):
        if hira(r) not in [hira(k) for k in e['kana']]: continue
        for k in e['kanji']:
            if k!=w and k not in out: out.append(k)
    return out[:6]
cards=[]; seen={}; quiz=[]
for d in VOC:
    for o in rd(d):
        if o['w'] in seen: print('跳过跨类重复',o['w'],seen[o['w']],d); continue
        seen[o['w']]=d
        c={'id':mk('w',o['w'],o),'d':d,**{k:o[k] for k in ('w','r','pos','zh','ja','nu','col','ex','syn','lv','reg','cn','eq','dict','poll') if o.get(k) not in (None,[],'')}}
        a=accent(o['w'],o['r']);  r2=altread(o['w'],o['r']) if re.search(r'[一-龯]',o['w']) else []
        if a: c['ac']=a
        if r2: c['r2']=r2
        al=altwrite(o['w'],o['r'])
        if al: c['alt']=al
        cards.append(c)
def q(c,o,ref=None,**x):
    i=mk('q',o['s']+'/'.join(o['o']),o)
    r={'id':i,'c':c,'s':o['s'],'z':o.get('z',''),'o':o['o'],'a':o['a'],'why':o['why'],**x}
    if ref: r['ref']=ref
    if o.get('src'): r['src']=o['src']
    quiz.append(r); return i
for o in rd('bunpou'):
    i=mk('g',o['w'],o); cards.append({'id':i,'d':'bunpou','pos':'文法',**{k:o[k] for k in ('w','r','form','zh','ja','nu','cmp','ex','lv','reg','dict') if o.get(k)}})
    for x in o['q']: q('语法',x,i,pt=o['w'])
for o in rd('collo'): q(o['k'],o,pt=o['pt'])
groups=[]
for o in rd('ruigi'):
    qs=[q('类义',x,pt=o['t']) for x in o['q']]
    groups.append({'id':mk('y',o['t'],o),'t':o['t'],'sum':o['sum'],'items':o['items'],'qs':qs})
out=[]
for o in rd('keigo'): q('敬语',o['q']); out.append({'type':'k','id':mk('k',o['sit']+o['raw'],o),**{k:o[k] for k in ('sit','raw','good','pt','rule','phr') if o.get(k)}})
for o in rd('honyaku'): out.append({'type':'h','id':mk('h',o['zh'],o),**{k:o[k] for k in ('zh','orig','src','alt','key','trap','lv','tag') if o.get(k)}})
for o in rd('sakubun'): out.append({'type':'s','id':mk('s',o['t']+o['type'],o),'t':o['t'],'t2':o['type'],'len':o['len'],'zh':o['zh'],'hint':o['hint'],'check':o['check'],**{k:o[k] for k in ('quote','p','src') if o.get(k)}})
for o in rd('kaiwa'): out.append({'type':'t','id':mk('t',o['t'],o),**{k:o[k] for k in ('t','ai','me','goal','open','keys','twist','lv')}})
KFIX=[('日本','にほん'),('私','わたし'),('興味深','きょうみぶか'),('先輩方','せんぱいがた'),('何、','なに、')]
def kana(s):
    for a,b in KFIX: s=s.replace(a,b)
    return hira(''.join((w.feature.kana if w.feature.kana not in (None,'*') else w.surface) for w in tg(s)))
FIX=json.load(open(f'{ROOT}/raw/yomi.json',encoding='utf-8')) if os.path.exists(f'{ROOT}/raw/yomi.json') else {}
NANI=re.compile(r'^[かもをがに]')
# 解析器が辞書形を取り違えた語（人が確かめたもの）
LEMMA={('射','射る'):['射','しゃ'],('廃し','廃する'):['廃し','よし','廃す','よす'],('鮮な','鮮ない'):['鮮な','あざやかな','鮮','あざやか'],('解せ','解する'):['解せ','かいせ','解する','かいする']}
def toks(p,title,words=()):
    res=[]; wr={w['w']:hira(w['r']) for w in words}
    fx=RUBY.get(p,[])+FIX.get(title,[]) # 原文のルビを優先して使う
    for w in tg(p):
        s=w.surface; k=w.feature.kana
        if re.search(r'[一-龯々]',s) and k and k!='*':
            l=(w.feature.orthBase if w.feature.orthBase not in (None,'*') else w.feature.lemma) or s
            l=re.sub(r'-.*$','',l); t=[s,hira(k)]+([l,hira(k),hira(w.feature.kanaBase or '')] if l!=s else [])
            if s in wr: t[1]=wr[s]
            if s=='日本': t[1]='にほん'
            if s=='私': t[1]='わたし'
            if s[0]=='言' and t[1][0]=='ゆ': t[1]='い'+t[1][1:]
            res.append(t)
        elif res and isinstance(res[-1],str): res[-1]+=s
        else: res.append(s)
    for a,b in zip(res,res[1:]):
        if a[0]=='何' and isinstance(a,list) and isinstance(b,str) and NANI.match(b) and not b.startswith('かの'): a[1]='なに'
    # 人工复核过的读音：[[表層, 読み], …] 按出现处覆盖；跨词的先合并
    for s,r in fx:
        full=''.join(t if isinstance(t,str) else t[0] for t in res); cut={x for m in re.finditer(re.escape(s),full) for x in m.span()}
        tmp=[]; at=0 # 表層の首尾が仮名の塊の途中にあるときは、そこで切り分ける
        for t in res:
            if isinstance(t,str):
                b=0
                for c in sorted(x-at for x in cut if at<x<at+len(t)): tmp.append(t[b:c]); b=c
                tmp.append(t[b:]); at+=len(t)
            else: tmp.append(t); at+=len(t[0])
        res=tmp; i=0
        while i<len(res):
            acc='';j=i
            while j<len(res) and len(acc)<len(s): acc+=res[j] if isinstance(res[j],str) else res[j][0]; j+=1
            if acc==s: res[i:j]=[[s,r]+(res[i][2:] if j==i+1 and isinstance(res[i],list) else [])]
            elif isinstance(res[i],list) and res[i][0].startswith(s) and not re.search(r'[一-龯々]',res[i][0][len(s):]) and not res[i][1].startswith(hira(r)): res[i][1]=r+hira(res[i][0][len(s):]) # 送り仮名つきの語：語幹だけのルビを生かす
            i+=1
    # [表層, 読み, 辞書形, 辞書形の読み]：ルビで読みを直した語は、辞書形の読みも同じ所を直す
    for t in res:
        if isinstance(t,list) and len(t)==5:
            s,r,l,k,b=t; n=len(os.path.commonprefix([k,b]))
            if r!=k: b=(r[:len(r)-len(k[n:])]+b[n:]) if r.endswith(k[n:]) else ''
            t[2:]=[l,b] if b else [l]
        if isinstance(t,list) and (t[0],t[2] if len(t)>2 else '') in LEMMA: t[:]=LEMMA[(t[0],t[2])]
    return res
read=[]
for o in rd('dokkai'):
    read.append({'id':mk('r',o['t'],o),'t':o['t'],'genre':o['genre'],'lv':o['lv'],'n':len(''.join(o['p'])),'p':[toks(p,o['t'],o['words']) for p in o['p']],'q':[{**x,'c':'读解'} for x in o['q']],'words':o['words'],'gist':o['gist'],'note':o['note'],'intro':o.get('intro',''),'src':o.get('src')})
lis=[]
for o in rd('dictation'): lis.append({'type':'d','id':mk('l',o['j'],o),'j':o['j'],'k':kana(o['j']).replace('わたくし','わたし'),'y':[[w.surface,hira(w.feature.kana).replace('わたくし','わたし')] for w in tg(o['j']) if re.search(r'[一-龯々]',w.surface) and w.feature.kana not in (None,'*')],'z':o['z'],'pt':o['pt'],'lv':o['lv'],'reg':o['reg'],'src':o.get('src')})
for o in rd('choukai'): lis.append({'type':'c','id':mk('c',o['t'],o),**{k:o[k] for k in ('t','scene','sp','lines','pt','src') if k in o},'q':[{k:v for k,v in x.items() if k!='id'} for x in o['q']]})
os.makedirs(f'{ROOT}/data',exist_ok=True)
dump('cards.json',cards); dump('quiz.json',quiz); dump('ruigi.json',groups); dump('output.json',out); dump('read.json',read); dump('listen.json',lis)
v=[c for c in cards if c['d']!='bunpou']; print('声调覆盖',sum('ac' in c for c in v),'/',len(v),' 异读',sum('r2' in c for c in v)); print(collections.Counter(c['d'] for c in cards))
if STAMP:
    for f,a in RAW.items(): open(f,'w',encoding='utf-8').write('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False) for o in a)+'\n]\n')
    print('已把 id 写进',len(RAW),'个原始文件')
