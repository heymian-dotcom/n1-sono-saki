"""見出し語ごとに、実例の候補（番号つき）と実際に使われている連語の頻度表を作る。
選ぶ人は番号だけを返し、本文は apply.py が台帳から写す。
使い方：cands.py <corpus.db> <kokkai のディレクトリ> <出力先>"""
import sys,os,re,json,gzip,glob,sqlite3,collections,multiprocessing as mp
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from match import forms
import ahocorasick, fugashi
DB,KD,OUT,LST=(sys.argv+['','','',''])[1:5]
TOP={a:i for i,a in enumerate('夏目漱石 芥川龍之介 太宰治 森鴎外 宮沢賢治 谷崎潤一郎 寺田寅彦 島崎藤村 中島敦 有島武郎 永井荷風 坂口安吾 福沢諭吉 福澤諭吉 菊池寛 和辻哲郎 柳田国男 梶井基次郎 織田作之助 林芙美子 江戸川乱歩 吉川英治 山本周五郎 中谷宇吉郎 岡本かの子 堀辰雄 横光利一 三木清 高村光太郎 新美南吉 北大路魯山人 正岡子規 幸田露伴 泉鏡花 宮本百合子 室生犀星 徳田秋声 九鬼周造 折口信夫 萩原朔太郎 夢野久作 久生十蘭 原民喜 内村鑑三 薄田泣菫 岸田国士 岸田國士'.split())}
BAD=re.compile(r'支那|土人|気違|気狂|狂人|めくら|盲|唖|つんぼ|びっこ|跛|かたわ|不具|乞食|穢多|非人|女郎|淫|姦|妾|情婦|娼|裸|陵辱|強姦|朝鮮人|鮮人|黒ん坊|未開人|蛮人|畜生|自殺|首を吊|癩|屠|下郎|毛唐|売春|心中し')
OLD=re.compile(r'[ゐゑヰヱ]|ふ。|[一-龯]ふ[、。]|だらう|でせう|やうに|つてゐ|候|ござる|拙者|いたす所存|じゃろう|なされい|でおじゃ')
JOYO=re.compile(r'[一-龯]')
def score(t,au,rb):
    n=len(t); s=0
    s-=abs(n-38)*0.06 if n>38 else abs(n-38)*0.05
    s+=3-TOP[au]*0.05 if au in TOP else 0.3
    s-=0.7*len([r for r in rb if len(r)>2])
    if re.match(r'^(が、|と、|で、|は、|も、|を|に、|また、|——|…)',t): s-=3
    if t[-1] not in '。！？」』': s-=3
    if t.count('「')!=t.count('」') or t.count('『')!=t.count('』'): s-=6
    if re.search(r'[A-Za-zＡ-Ｚａ-ｚ０-９]',t): s-=1
    if re.search(r'ませぬ|おりまする|じゃ[、。]|のじゃ|ぬか[。？]|まする',t): s-=2
    if re.search(r'けり|たり[。、]|[^あ]なり[。、]|べし|ざる|せしめ|しむる|[きしる]に非|[一-龯]す。|ぬるも|つつあり。|にして、|いわんや|るものなり|[るう]べから|ごとし|[^な]き[。]|せり|れり',t): s-=2.5
    if len(re.findall(r'[一-龯]',t))/n>.45: s-=1.5
    return s
tg=None
hira=lambda s:''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def valid(t,m,c):
    """語の切れ目から始まり、一語なら辞書形の読みも合っているものだけを実例と認める"""
    global tg
    tg=tg or fugashi.Tagger(); k=0; a,b=m.span()
    for x in tg(t):
        i=t.find(x.surface,k); k=i+len(x.surface)
        if i==a:
            if c['d'] in ('bunpou','collo') or re.search(r'四字|慣用|諺|表現',c.get('pos','')) or (k<b and (b-a>=5 or len(re.findall(r'[一-龯]',t[a:b]))>=2)): return True
            f=x.feature; r=hira(c['r']); base={hira(y) for y in (f.kanaBase,f.lForm,f.kana) if y and y!='*'}
            return any(y==r or r.startswith(y) and len(r)-len(y)<=2 and len(y)>=2 for y in base)
        if i>a: return c['d']=='bunpou'
    return False
def colloc(ts,pat,verbal):
    """見出し語の直前（名詞＋助詞）または直後（助詞＋述語）の形を数える"""
    global tg
    tg=tg or fugashi.Tagger(); N=collections.Counter()
    for t in ts[:500]:
        m=pat.search(t)
        if not m: continue
        a,b=m.span()
        w=[]; k=0
        for x in tg(t): i=t.find(x.surface,k); k=i+len(x.surface); w.append((i,k,x))
        if verbal:
            pre=[x for x in w if x[1]<=a][-4:]
            if len(pre)>=2 and pre[-1][2].feature.pos1=='助詞':
                j=len(pre)-2; s=''
                while j>=0 and pre[j][2].feature.pos1 in ('名詞','接尾辞','接頭辞'): s=pre[j][2].surface+s; j-=1
                if s: N[s+pre[-1][2].surface+'＋']+=1
            elif pre and pre[-1][2].feature.pos1 in ('副詞','形容詞','形状詞'): N[pre[-1][2].surface+'＋']+=1
        post=[x for x in w if x[0]>=b][:4]
        if not verbal and len(post)>=2:
            if post[0][2].feature.pos1=='助詞' and post[0][2].surface in 'をにがのとな' and post[1][2].feature.pos1 in ('動詞','形容詞','名詞','形状詞'): N['＋'+post[0][2].surface+(post[1][2].feature.orthBase or post[1][2].surface)]+=1
            elif post[0][2].feature.pos1=='動詞': N['＋'+(post[0][2].feature.orthBase or post[0][2].surface)]+=1
            elif post[0][2].feature.pos1=='名詞': N['＋'+post[0][2].surface]+=1
        if verbal and pat.pattern and post and post[0][2].feature.pos1=='名詞': N['＋'+post[0][2].surface]+=1
    return N.most_common(14)
def load():
    cards=json.load(open(LST or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))+'/data/cards.json',encoding='utf-8')); P=[]
    A=ahocorasick.Automaton()
    for i,c in enumerate(cards):
        fs=[]
        if c['d']=='bunpou':
            for x in re.split(r'[／/]',re.sub(r'（.*?）','',c['w'])):
                x=re.sub(r'^〜|〜$','',x).replace('…','〜')
                fs.append('.{0,12}?'.join(re.escape(y) for y in x.split('〜') if y))
                if x.endswith(('る','い','う','く','す')) and len(x)>4: fs.append(re.escape(x.split('〜')[-1][:-1]) if '〜' not in x else fs[-1])
            for e in c['ex']:
                k=re.search(r'\{(.+?)\}',e['j'])
                if k and len(k[1])>=3: fs.append(re.escape(k[1]))
            fs=list(dict.fromkeys(f for f in fs if f))
        elif c.get('pat'): fs=c['pat']
        else: fs=forms(c['w'],c['pos'],c['r'])
        P.append(re.compile('|'.join(sorted(fs,key=len,reverse=True))))
        for f in fs:
            lit=re.sub(r'\\(.)',r'\1',re.split(r'\[|\(|\.\{',f)[0])
            if A.exists(lit): A.get(lit).append(i)
            else: A.add_word(lit,[i])
    A.make_automaton(); return cards,P,A
def scan(k):
    cards,P,A=load(); con=sqlite3.connect(DB); W={r[0]:r[1:] for r in con.execute('select id,person,author,title,base,pub,first,died from work')}
    lit=collections.defaultdict(list); cnt=collections.Counter(); txt=collections.defaultdict(list)
    for work,para,t,rb in con.execute('select work,para,text,ruby from sent where id%4=?',(k,)):
        for i in {i for _,l in A.iter(t) for i in l}:
            m=P[i].search(t)
            if not m: continue
            cnt[i]+=1
            if len(txt[i])<150: txt[i].append(t)
            if not 14<=len(t)<=84 or BAD.search(t) or OLD.search(t): continue
            r=json.loads(rb) if rb else []; au=W[work][1]
            lit[i].append((round(score(t,au,[x for x in r if not (m.start()<=x[0]<m.end())]),2),work,para,t,r))
            if len(lit[i])>600: lit[i]=sorted(lit[i],key=lambda x:-x[0])[:300]
    return dict(lit),dict(cnt),dict(txt)
def diet():
    cards,P,A=load(); out=collections.defaultdict(list); cnt=collections.Counter(); txt=collections.defaultdict(list); seen=set()
    for f in glob.glob(KD+'/*.gz'):
        try: rows=json.load(gzip.open(f,'rt',encoding='utf-8'))['rows']
        except EOFError: continue
        for r in rows:
            if r['sid'] in seen: continue
            seen.add(r['sid'])
            for p in r['speech'].split('\r\n'):
                for t in re.findall(r'[^。]+。',p.strip('　 ')):
                    t=t.strip('　 ')
                    if not 14<=len(t)<=110: continue
                    for i in {i for _,l in A.iter(t) for i in l}:
                        if not P[i].search(t): continue
                        cnt[i]+=1; 
                        if len(txt[i])<200: txt[i].append(t)
                        if len(t)<=90 and not BAD.search(t): out[i].append((-abs(len(t)-42)*.05-(2 if re.match(r'^(そ|こ)[れのう]|^で、|^また、',t) else 0)-(1.5 if re.search(r'自民党|与党|野党|総理は|政権|安倍|岸田|石破|高市|菅|維新|共産党|民主党|法案',t) else 0)-(1 if re.search(r'[０-９〇一二三四五六七八九]{3,}',t) else 0),r['who'],r['pos'],r['house'],r['meet'],r['no'],r['date'],r['url'],t,r['sid']))
    return out,cnt,txt,len(seen)
if __name__=='__main__':
    cards,P,A=load(); os.makedirs(OUT,exist_ok=True); con=sqlite3.connect(DB); W={r[0]:r[1:] for r in con.execute('select id,person,author,title,base,pub,first,died from work')}
    with mp.Pool(4) as pool: d=pool.apply_async(diet); R=pool.map(scan,range(4)); D,DC,DT,ns=d.get()
    full={}; stat=[]
    for i,c in enumerate(cards):
        l=sorted((x for r in R for x in r[0].get(i,[])),key=lambda x:-x[0]); pick=[]; per=collections.Counter(); seen=set()
        for x in l:
            au=W[x[1]][1]; h=x[3][:14]
            if per[au]>=2 or h in seen: continue
            m=P[i].search(x[3])
            if not m or not valid(x[3],m,c): continue
            per[au]+=1; seen.add(h); pick.append(x)
            if len(pick)>=(24 if c['d']=='bunpou' else 13): break
        dd=[]; who=set()
        for x in sorted(D.get(i,[]),key=lambda x:-x[0]):
            if x[1] in who: continue
            m=P[i].search(x[8])
            if not m or not valid(x[8],m,c): continue
            who.add(x[1]); dd.append(x)
            if len(dd)>=(12 if c['d']=='bunpou' else 8): break
        verbal=bool(re.search(r'五|一$|サ変|慣用|表現',c.get('pos',''))); nl=sum(r[1].get(i,0) for r in R)
        lt=[t for r in R for t in r[2].get(i,[])][:400]; vt=[t for t in lt if valid(t,P[i].search(t),c)]; nl=round(nl*len(vt)/len(lt)) if lt else 0
        dt=[t for t in DT.get(i,[]) if valid(t,P[i].search(t),c)]
        rec={'n_lit':nl,'n_diet':round(DC.get(i,0)*len(dt)/max(1,len(DT.get(i,[])))),'L':[dict(work=x[1],para=x[2],t=x[3],ruby=x[4],person=W[x[1]][0],who=W[x[1]][1],ti=W[x[1]][2],base=W[x[1]][3],pub=W[x[1]][4],first=W[x[1]][5]) for x in pick],'D':[dict(zip(('who','pos','house','meet','no','date','url','t','id'),x[1:])) for x in dd]}
        rec['col']=[] if c['d']=='bunpou' else colloc(vt+dt,P[i],verbal)
        full[c['id']]=rec; stat.append((c['d'],len(pick),len(dd)))
    json.dump(full,open(OUT+'/full.json','w'),ensure_ascii=False)
    by=collections.defaultdict(lambda:[0,0,0])
    for d,a,b in stat: by[d][0]+=1; by[d][1]+=a+b>=2; by[d][2]+=a+b>=6
    print('会議録の発言',ns,dict(by)); print('候補が 2 未満：',[c['w'] for c in cards if len(full[c['id']]['L'])+len(full[c['id']]['D'])<2])
