"""内置朗读：用 Open JTalk（mei_normal）离线合成，打包成 audio/NN.mp3 + data/audio.json。
在没有日语语音的环境（例如部分手机应用）里作后备。用法：audio.py [--check]  --check 只比对读音"""
import json, re, sys, os, glob, multiprocessing as mp, hashlib
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE=ROOT+'/tools/.cache/clips'
hira=lambda s:''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
def fnv(s):
    h=0x811c9dc5
    b=s.encode('utf-16-le')
    for i in range(0,len(b),2): h=((h^(b[i]|b[i+1]<<8))*0x01000193)&0xffffffff
    return h
plain=lambda s:re.sub(r'[{}〜~]','',s)
repeat=lambda s:re.sub(r'(.)(.)〴〵',lambda m:m[0][:2]+m[1].translate(str.maketrans('かきくけこさしすせそたちつてとはひふへほ','がぎぐげござじずぜぞだぢづでどばびぶべぼ'))+m[2],re.sub(r'(..)〳〵',r'\1\1',s)) # くの字点を読みに開く
def ld(f): return json.load(open(f'{ROOT}/data/{f}',encoding='utf-8'))
SAY=json.load(open(f'{ROOT}/raw/say.json',encoding='utf-8')) if os.path.exists(f'{ROOT}/raw/say.json') else {}
def items():
    """[(组, 文字, 说话人, 实际送去合成的文字)]，同组放进同一个文件"""
    out=[]; n=0
    for c in ld('cards.json'):
        g=f'c{n//12}'; n+=1
        if c['d']!='bunpou': out.append((g,c['w'],0,('w',c['w'],c['r'])))
        for e in c['ex']: out.append((g,plain(e['j']),0,('s',e['j'],e['a'])))
    for i,x in enumerate(ld('ruigi.json')):
        for y in x['items']: out.append((f'y{i//20}',plain(y['ex']),0,None))
    for i,x in enumerate(ld('output.json')):
        for t in ([x['orig']] if x.get('orig') else [])+[p['ex']['j'] for p in x.get('phr',[]) if p.get('ex')]: out.append((f'o{i//40}',plain(t),0,None))
        if x['type']=='t': out.append(('ot',plain(x['open']),0,None))
    for i,x in enumerate(ld('read.json')):
        for p in x['p']: out.append((f'r{i//2}',plain(''.join(t if isinstance(t,str) else t[0] for t in p)),0,('p',p)))
    for i,q in enumerate(ld('quiz.json')): out.append((f'q{i//20}',plain(q['s'].replace('＿＿',q['o'][q['a']])),0,None))
    # 精読で触れる語：同じ字でも読みが違うので「字|読み」で引く
    cards={}; n=0
    for c in ld('cards.json'): cards.setdefault(c['w'],c['r'])
    for x in ld('read.json'):
        gl={w['w']:w['r'] for w in x['words']}
        for t in [t for p in x['p'] for t in p if not isinstance(t,str)]:
            b=t[2] if len(t)>2 else t[0]; r=gl.get(b) or gl.get(t[0]) or cards.get(b) or (t[3] if len(t)>3 else t[1])
            out.append((f'k{n//600}',b+'|'+r,0,('w',b,r))); n+=1
    k=0
    for x in ld('listen.json'):
        if x['type']=='d': out.append((f'l{k//30}',plain(x['j']),0,None)); k+=1
        else:
            sp=list(x['sp'])
            for l in x['lines']:
                w=sp.index(l['s']); out.append((f"t{x['id']}",plain(l['j']),1 if w else 0,None))
                if w: out.append((f"t{x['id']}",plain(l['j']),0,None))
    return out
import pyopenjtalk
norm=lambda s:re.sub(r'[^ぁ-ゖー]','',hira(s))
def long(s):
    """長音の書き方をそろえて比べる（こう/こー、せい/せー、は/わ、を/お、へ/え）"""
    s=norm(s).replace('わたくし','わたし').replace('とゆう','という').replace('あした','あす').replace('を','お').replace('は','わ').replace('へ','え').replace('づ','ず').replace('ぢ','じ')
    row={**{c:'あ' for c in 'あかさたなはまやらわがざだばぱゃぁ'},**{c:'い' for c in 'いきしちにひみりぎじびぴぃ'},**{c:'う' for c in 'うくすつぬふむゆるぐずぶぷゅぅゔ'},**{c:'え' for c in 'えけせてねへめれげぜでべぺぇ'},**{c:'お' for c in 'おこそとのほもよろごぞどぼぽょぉ'}}
    o=''
    for c in s:
        p=row.get(o[-1]) if o else None
        if c=='ー' and p: c={'え':'い','お':'う'}.get(p,p)
        elif c=='え' and p=='え': c='い'
        elif c=='お' and p=='お': c='う'
        o+=c
    return o
def g2p(s): return pyopenjtalk.g2p(s,kana=True)
kata=lambda s:''.join(chr(ord(c)+0x60) if 'ぁ'<=c<='ゖ' else c for c in s)
RUBY=json.load(open(f'{ROOT}/raw/ruby.json',encoding='utf-8')) if os.path.exists(f'{ROOT}/raw/ruby.json') else {}
MISS=[]
def spoken(text,src): return repeat(spoken0(text,src))
def spoken0(text,src):
    if text not in SAY and re.search('云|這入|幸子',text): # 合成が必ず読み違える書き方
        t=text.replace('云','言').replace('這入','ハイ').replace('幸子','さちこ'); r=spoken1(t,src and (src[0],src[1].replace('云','言').replace('這入','ハイ').replace('幸子','さちこ') if isinstance(src[1],str) else src[1],*src[2:]),text); return r
    return spoken1(text,src,text)
def spoken1(text,src,orig):
    """原文にルビがあれば、読み違えている語だけをルビで置き換えてから合成に渡す"""
    t=say(text,src)
    if text in SAY: return t
    for a,y in RUBY.get(orig,[]):
        if a in t and long(y) not in long(g2p(t)): t=t.replace(a,y,1)
    return t
def say(text,src):
    """合成に渡す文字。読みが合えば原文のまま、違えば平仮名・片仮名に置き換えたうちで正しく読まれるもの"""
    if text in SAY: return SAY[text]
    if not src or src[0]=='p': return text
    want=long(src[2])
    if src[0]=='w': cand=[src[1],src[2],kata(src[2])]; ok=lambda c:long(g2p(c))==want
    else: cand=[text]+[plain(re.sub(r'\{.+?\}',f(src[2]),src[1])) for f in (str,kata)]; ok=lambda c:want in long(g2p(c))
    for c in cand:
        if ok(c): return c
    MISS.append(text); return text if src[0]=='s' else kata(src[2])
def clip(a):
    text,who,say=a
    f=f"{CACHE}/{hashlib.md5(f'{who}|{say}|v2'.encode()).hexdigest()}.mp3"
    if not os.path.exists(f):
        import numpy as np, lameenc
        x,sr=pyopenjtalk.tts(say,speed=1.0,half_tone=-5.0 if who else 0.0)
        x=np.asarray(x,dtype=np.float64); loud=np.where(np.abs(x)>250)[0]
        if len(loud): x=x[max(0,loud[0]-1400):loud[-1]+4800]
        x=(x/max(1,np.abs(x).max())*26000)
        n=len(x)//2*2; x=x[:n].reshape(-1,2).mean(1) # 48k→24k（合成声の帯域は十分低い）
        e=lameenc.Encoder(); e.silence(); e.set_bit_rate(24); e.set_in_sample_rate(24000); e.set_channels(1); e.set_quality(3)
        d=e.encode(x.astype(np.int16).tobytes())+e.flush(); open(f+'.t','wb').write(d); os.replace(f+'.t',f)
    return open(f,'rb').read()
if __name__=='__main__':
    os.makedirs(CACHE,exist_ok=True)
    it=[(g,t,w,spoken(t,s)) for g,t,w,s in items()]
    seen=set(); it=[x for x in it if not ((x[1],x[2]) in seen or seen.add((x[1],x[2])))]
    print('読みを確かめられなかったもの',len(MISS),MISS[:30])
    if '--check' in sys.argv:
        import fugashi; tg=fugashi.Tagger(); bad=[]
        for g,t,w,s in it:
            if w or t in SAY: continue
            a=long(g2p(s)); b=long(''.join((m.feature.pron if getattr(m.feature,'pron',None) not in (None,'*') else m.surface) for m in tg(t)))
            if a!=b: bad.append({'t':t,'say':s if s!=t else None,'jtalk':hira(g2p(s)),'unidic':b})
        json.dump(bad,open(ROOT+'/tools/.cache/yomi_diff.json','w'),ensure_ascii=False,indent=0); print(len(it),'条，两个分析器读法不同',len(bad)); sys.exit()
    with mp.Pool(max(1,min(8,mp.cpu_count()-1))) as p: clips=p.map(clip,[(t,w,s) for _,t,w,s in it],chunksize=16)
    for f in glob.glob(f'{ROOT}/audio/*.mp3'): os.remove(f)
    os.makedirs(f'{ROOT}/audio',exist_ok=True); names=[]; idx=[]; bufs={}
    for (g,t,w,_),d in zip(it,clips):
        if g not in bufs: bufs[g]=bytearray(); names.append(g)
        idx.append([fnv(t+('#1' if w else '')),names.index(g),len(bufs[g]),len(d)]); bufs[g]+=d
    # 中身が変われば名前も変わる。古い索引が新しい音声の別の位置を鳴らさないように
    fs=[f'{i:03d}-{hashlib.md5(bufs[g]).hexdigest()[:6]}.mp3' for i,g in enumerate(names)]
    for f,g in zip(fs,names): open(f'{ROOT}/audio/{f}','wb').write(bufs[g])
    assert len({x[0] for x in idx})==len(idx),'键冲突'
    with open(f'{ROOT}/data/audio.json','w') as f: f.write('{"files":'+json.dumps(fs)+',\n"clips":[\n'+',\n'.join(json.dumps(x,separators=(',',':')) for x in idx)+'\n]}\n')
    print(len(idx),'段',len(names),'个文件',sum(map(len,bufs.values()))//1048576,'MB，最大',max(map(len,bufs.values()))//1024,'KB')
