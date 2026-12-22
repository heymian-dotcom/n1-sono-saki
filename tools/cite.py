"""出典の逐字照合と書き込み。raw/ のすべての実例について、本文が出典どおりか確かめ、出典の表示用データを付ける。
raw 側の書き方（選んだ人が書くのは src だけ、または src と本文）：
  青空文庫  {"k":"a","work":752,"para":12}            para は段落番号（corpus.db の para 表）
  国会会議録 {"k":"d","id":"122203895X00320261209_080"}  speechID
  文化庁文書 {"k":"g","doc":"keigo_tosin","page":26}
使い方：cite.py check <deck>…   cite.py find 文字列 [--n 20] [--author 名]   cite.py para <work> <from> [to]   cite.py works <著者|題名>"""
import sys,os,re,json,gzip,glob,sqlite3,unicodedata,functools
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB=os.environ.get('N1_CORPUS',ROOT+'/tools/.cache/corpus.db'); KD=os.environ.get('N1_KOKKAI',ROOT+'/tools/.cache/kokkai'); GD=os.environ.get('N1_BUNKA',ROOT+'/tools/.cache/bunka')
con=sqlite3.connect(f'file:{DB}?mode=ro',uri=True)
DOC={'keigo_tosin':('文化審議会答申「敬語の指針」（2007年）','https://www.bunka.go.jp/seisaku/bunkashingikai/kokugo/hokoku/pdf/keigo_tosin.pdf'),'93651301_01':('文化審議会建議「公用文作成の考え方」（2022年）','https://www.bunka.go.jp/seisaku/bunkashingikai/kokugo/hokoku/pdf/93651301_01.pdf')}
Y={'94441001_01':'令和7年度','94433201_01':'令和6年度','94116401_01':'令和5年度','93945901_01':'令和4年度','93774501_01':'令和3年度','93398901_01':'令和2年度','92531901_01':'令和元年度','r1393038_02':'平成30年度','r1393038_01':'平成29年度',**{f'h{n}_chosa_kekka':f'平成{n}年度' for n in range(21,29)}}
for k,y in Y.items(): DOC[k]=(f'文化庁 {y}「国語に関する世論調査」',f'https://www.bunka.go.jp/tokei_hakusho_shuppan/tokeichosa/kokugo_yoronchosa/pdf/{k}.pdf')
plain=lambda s:re.sub(r'[{}]','',s)
@functools.lru_cache(None)
def diet():
    d={}
    for f in glob.glob(KD+'/*.gz'):
        try:
            for r in json.load(gzip.open(f,'rt',encoding='utf-8'))['rows']: d[r['sid']]=r
        except EOFError: pass
    return d
@functools.lru_cache(None)
def pages(doc): return open(f'{GD}/{doc}.txt',encoding='utf-8').read().split('\f')
sq=lambda s:re.sub(r'\s','',unicodedata.normalize('NFKC',s))
def text(src):
    k=src['k']
    if k=='a':
        a,b=src['para'],src.get('to',src['para']); return '\n'.join(r[0] for r in con.execute('select text from para where work=? and para between ? and ? order by para',(src['work'],a,b)))
    if k=='d': r=diet().get(src['id']); return r and r['speech']
    if k=='g': p=pages(src['doc']); i=src['page']-1; return p[i] if 0<=i<len(p) else None
def ok(t,src):
    """本文が出典に一字一句そのまま有るか"""
    s=text(src)
    if not s: return False
    return plain(t) in s if src['k']!='g' else sq(plain(t)) in sq(s)
def gaiji(t):
    """作品名・底本名に残る青空文庫の外字注記を、JIS X 0213 の面区点から本来の文字に戻す"""
    def ch(m):
        men,ku,ten=map(int,m.group('c').split('-')); b=bytes([0xA0+ku,0xA0+ten]); return (b'\x8f'+b if men==2 else b).decode('euc_jis_2004')
    t=re.sub(r'※［＃[^］]*?(?P<c>\d-\d+-\d+)］',ch,t)
    return re.sub(r'(?P<x>.)［＃「(?P=x)」はローマ数字、(?P<c>\d-\d+-\d+)］',ch,t)
def full(src):
    """表示用：w 誰の h 何 u リンク b 底本 f 初出 y 日付"""
    if src['k']=='a':
        r=con.execute('select person,author,title,base,pub,first from work where id=?',(src['work'],)).fetchone(); yr=re.search(r'(\d{4})',r[4] or ''); base=gaiji(re.sub(r'　+',' ',r[3]))+(f'、{yr[1]}年' if yr else '')
        o={'k':'a','w':r[1],'h':gaiji(re.sub(r'　+',' ',r[2])),'u':f"{r[0]}/{src['work']}",'b':base}
        if r[5]: o['f']=re.sub(r'^下記以外','',gaiji(re.sub(r'　+',' ',r[5])))[:70]
        return o
    if src['k']=='d': r=diet()[src['id']]; return {'k':'d','w':r['who']+(f"（{r['pos']}）" if r['pos'] else ''),'h':f"{r['house']} {r['meet']} {r['no']}",'y':r['date'],'u':r['url'].replace('https://kokkai.ndl.go.jp/txt/','')}
    d=DOC[src['doc']]; return {'k':'g','w':'文化庁','h':d[0],'u':d[1]+f"#page={src['page']}",'p':src['page']}
def ruby(src,t):
    """青空文庫のルビから、この文にかかる読みを返す"""
    if src['k']!='a': return []
    t=plain(t)
    for tx,rb in con.execute('select text,ruby from para where work=? and para between ? and ?',(src['work'],src['para'],src.get('to',src['para']))):
        i=tx.find(t)
        if i>=0: return [[tx[a:b],y] for a,b,y in json.loads(rb) if i<=a and b<=i+len(t)]
    return []
def walk(o,path=''):
    """src を持つ対象をすべて返す：(場所, 本文の並び, src)"""
    if isinstance(o,dict):
        if isinstance(o.get('src'),dict) and 'k' in o['src']:
            ts=[o[k] for k in ('j','orig','ex') if isinstance(o.get(k),str)]+([o['s'].replace('＿＿',o['o'][o['a']])] if isinstance(o.get('s'),str) and isinstance(o.get('o'),list) else [])+[x['j'] for x in o.get('lines',[]) if isinstance(x,dict)]+(o['p'] if isinstance(o.get('p'),list) else [])
            yield path,ts,o['src']
        if isinstance(o.get('poll'),dict) and 'k' in o['poll']: yield path+'.poll',[None],o['poll']
        for k,v in o.items():
            if k not in ('src','poll'): yield from walk(v,f'{path}.{k}')
    elif isinstance(o,list):
        for i,v in enumerate(o): yield from walk(v,f'{path}[{i}]')
key=lambda s:':'.join(str(s[k]) for k in ('k','work','para','to','id','doc','page') if k in s)
def fill():
    """raw/ に出てくる出典の表示データとルビを書き出す（build.py と audio.py はこれだけを使う）"""
    S={}; R={}
    for f in sorted(glob.glob(ROOT+'/raw/*.json')):
        if os.path.basename(f) in ('sources.json','ruby.json','say.json','yomi.json'): continue
        for p,ts,s in walk(json.load(open(f,encoding='utf-8'))):
            S[key(s)]=full(s)
            for t in ts:
                r=t and ruby(s,t)
                if r: R[plain(t)]=r
    for n,d in (('sources',S),('ruby',R)): json.dump(d,open(f'{ROOT}/raw/{n}.json','w',encoding='utf-8'),ensure_ascii=False,indent=0)
    print('出典',len(S),'ルビ付き',len(R))
if __name__=='__main__':
    c,a=sys.argv[1],sys.argv[2:]
    if c=='fill': fill()
    if c=='check':
        bad=n=0
        a=a or sorted({os.path.basename(f).split('.')[0] for f in glob.glob(ROOT+'/raw/*.*.json')})
        for d in a:
            for f in sorted(glob.glob(f'{ROOT}/raw/{d}.*.json')):
                for p,ts,s in walk(json.load(open(f,encoding='utf-8'))):
                    if not ts: print('本文なし',os.path.basename(f),p); bad+=1
                    for t in ts:
                        if t is None: # 調査報告への参照：ページが実在するかだけ確かめる
                            if not text(s): bad+=1; print('✗ ページなし',os.path.basename(f),p,s)
                            continue
                        n+=1
                        if not ok(t,s): bad+=1; print('✗',os.path.basename(f),p,s,plain(t)[:50])
        print(f'照合 {n}　不一致 {bad}')
    elif c=='find':
        n=int(a[a.index('--n')+1]) if '--n' in a else 20; au=a[a.index('--author')+1] if '--author' in a else None; q=a[0]; m=0
        for w,p,t,who,ti in con.execute('select s.work,s.para,s.text,w.author,w.title from sent s join work w on w.id=s.work where s.text like ?'+(' and w.author=?' if au else '')+' limit ?',(f'%{q}%',*([au] if au else []),n)): print(f'a work={w} para={p} 【{who}「{ti}」】{t}'); m+=1
        k=0
        for sid,r in diet().items():
            for t in re.findall(r'[^。\r\n]+。',r['speech']):
                if q in t and k<n: k+=1; print(f"d id={sid} 【{r['who']} {r['pos']} {r['date']} {r['meet']}】{t.strip('　 ')}")
        if not m and not k: print('見つからない')
    elif c=='para':
        for p,t in con.execute('select para,text from para where work=? and para between ? and ? order by para',(int(a[0]),int(a[1]),int(a[2]) if len(a)>2 else int(a[1])+12)): print(f'[{p}] {t}')
    elif c=='works':
        for r in con.execute('select id,author,title,n,first,base from work where author like ? or title like ? order by n limit 120',(f'%{a[0]}%',)*2): print(r)
