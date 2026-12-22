"""lookup.py 語… : JMdict の表記・読み・品詞・語義と、辞書アクセントを表示"""
import sqlite3, sys, os, urllib.request
import jamdict_data
CACHE=os.path.join(os.path.dirname(os.path.abspath(__file__)),'.cache'); os.makedirs(CACHE,exist_ok=True)
ACCENTS='https://raw.githubusercontent.com/mifunetoshiro/kanjium/master/data/source_files/raw/accents.txt'
DB=os.path.join(os.path.dirname(jamdict_data.__file__),'jamdict.db')
con=sqlite3.connect(f'file:{DB}?mode=ro',uri=True)
_idx=None
def index():
    """表記・読み → 見出し番号。全件を一度だけ読み込む"""
    global _idx
    if _idx is None:
        by={}; kj={}; kn={}
        for t,d in (('Kanji',kj),('Kana',kn)):
            for i,x in con.execute(f'select idseq,text from {t} order by ID'):
                d.setdefault(i,[]).append(x); by.setdefault(x,[]).append(i)
        _idx=(by,kj,kn)
    return _idx
import functools
@functools.lru_cache(None)
def words(w):
    by,kj,kn=index(); return [dict(id=i,kanji=kj.get(i,[]),kana=kn.get(i,[])) for i in sorted(set(by.get(w,[])))]
def entries(w):
    ids=[r[0] for r in con.execute('select distinct idseq from Kanji where text=? union select distinct idseq from Kana where text=?',(w,w))]
    out=[]
    for i in ids:
        kj=[r[0] for r in con.execute('select text from Kanji where idseq=? order by ID',(i,))]
        kn=[r[0] for r in con.execute('select text from Kana where idseq=? order by ID',(i,))]
        gl=[r[0] for r in con.execute('select g.text from Sense s join SenseGloss g on g.sid=s.ID where s.idseq=? and (g.lang="eng" or g.lang="") limit 8',(i,))]
        ps=[r[0] for r in con.execute('select distinct p.text from Sense s join pos p on p.sid=s.ID where s.idseq=?',(i,))]
        out.append(dict(id=i,kanji=kj,kana=kn,gloss=gl,pos=ps))
    return out
_acc=None
def accents():
    global _acc
    if _acc is None:
        _acc={}
        f=CACHE+'/accents.txt'
        if not os.path.exists(f): urllib.request.urlretrieve(ACCENTS,f)
        for l in open(f,encoding='utf-8'):
            p=l.rstrip('\n').split('\t')
            if len(p)>=3: _acc[(p[0],p[1])]=p[2]
    return _acc
if __name__=='__main__':
    for w in sys.argv[1:]:
        es=entries(w)
        if not es: print(f'■ {w}  —— JMdict に無し'); continue
        for e in es[:5]:
            print(f"■ {w}  表記={'/'.join(e['kanji']) or '-'}  読み={'/'.join(e['kana'])}  品詞={'; '.join(e['pos'])[:90]}\n    {'; '.join(e['gloss'])}")
