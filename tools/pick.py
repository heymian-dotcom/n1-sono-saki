"""選ばれた実例を検査して raw/ に反映する。
raw/pick/<組>.json : [{"id","ex":[{"c":"L3"} または {"src":{…},"j":"…"}, 共通に "key","a","z"],"dict":{"url","title","in":[…],"first":{"y","ti"}},"col":[…],"fix":{"nu","zh","ja",…},"want":[…],"drop":"理由"}]
使い方：pick.py check <組>…    pick.py apply"""
import sys,os,re,json,glob
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import cite
ROOT=cite.ROOT; BATCH=os.environ.get('N1_BATCH',os.path.join(cite.ROOT,'tools/.cache/batch'))
hira=lambda s:''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
KANA=re.compile(r'^[ぁ-ゖァ-ヺーゝゞ・、\s]+$')
def cards(): return {o['id']:o for f in glob.glob(ROOT+'/raw/*.json') for d in [json.load(open(f,encoding='utf-8'))] if isinstance(d,list) for o in d if isinstance(o,dict) and o.get('id','')[:1] in 'wg' and 'ex' in o}
def resolve(cid,e,full):
    """番号または src から (本文, src) を得る"""
    if e.get('c'):
        x=full[cid][e['c'][0]][int(e['c'][1:])-1]
        return x['t'],({'k':'a','work':x['work'],'para':x['para']} if e['c'][0]=='L' else {'k':'d','id':x['id']})
    return e['j'],e['src']
def attested(p):
    """連語が実際に使われているか：活用語尾を落として探す"""
    p=re.sub(r'（.*?）|〜','',p); s=re.sub(r'(する|な|だ|の|た|て)$','',p); s=s[:-1] if s==p and len(p)>3 and re.search(r'[うくぐすつぬぶむるい]$',p) else s
    n=cite.con.execute('select count(*) from (select 1 from sent where text like ? limit 3)',(f'%{s}%',)).fetchone()[0]
    return n or sum(s in r['speech'] for r in cite.diet().values())
def check(name,full,C):
    E=[]; rows=json.load(open(f'{ROOT}/raw/pick/{name}.json',encoding='utf-8'))
    for o in rows:
        i=o['id']; c=C.get(i)
        if not c: E.append(f'{i} 不存在'); continue
        p=f"{i} {c['w']}"
        if o.get('drop'): continue
        n=3 if c['id'][0]=='g' else 2
        if len(o.get('ex',[]))!=n: E.append(f'{p}: ex 应为 {n} 句')
        used=set()
        for e in o.get('ex',[]):
            try: t,s=resolve(i,e,full)
            except Exception as x: E.append(f'{p}: 找不到候选 {e.get("c")} {x}'); continue
            if not cite.ok(t,s): E.append(f'{p}: 与出处不一致 {t[:40]}')
            if t in used: E.append(f'{p}: 两句相同')
            used.add(t)
            if t.count(e.get('key') or '\0')!=1: E.append(f'{p}: key「{e.get("key")}」在句中出现 {t.count(e.get("key") or chr(0))} 次（应恰好 1 次）：{t[:60]}')
            if not KANA.match(e.get('a') or ''): E.append(f'{p}: a 不是假名')
            if not e.get('z'): E.append(f'{p}: 缺 z')
        d=o.get('dict')
        if d:
            if not re.match(r'^https://kotobank\.jp/(word|jeword|jaword)/',d.get('url','')): E.append(f'{p}: 词典链接不对')
            if not d.get('in') or not d.get('title'): E.append(f'{p}: dict 缺 in/title')
        elif not o.get('note'): E.append(f'{p}: 没有 dict，请在 note 说明')
        for x in o.get('col',[]):
            if not attested(x): E.append(f'{p}: 搭配「{x}」在语料里查不到')
        if not o.get('col') and i[0]!='g': E.append(f'{p}: 缺 col')
    return rows,E
if __name__=='__main__':
    full={}; C=cards()
    for f in glob.glob(BATCH+'/*.json'): full.update(json.load(open(f,encoding='utf-8')))
    if sys.argv[1]=='check':
        for n in sys.argv[2:]:
            rows,E=check(n,full,C); print('\n'.join(E)); print(f'{n}: {len(rows)} 条，问题 {len(E)}')
    else:
        P={}
        for f in glob.glob(ROOT+'/raw/pick/*.json'):
            for o in json.load(open(f,encoding='utf-8')): P[o['id']]=o
        D={o['id']:{k:o[k] for k in ('url','in','first') if o.get(k)} for f in glob.glob(ROOT+'/raw/dict/*.json') for o in json.load(open(f,encoding='utf-8'))}
        only=set(sys.argv[2:]); used=0; drop=[]
        if only: P={o['id']:o for f in glob.glob(ROOT+'/raw/pick/*.json') if os.path.basename(f)[:-5] in only for o in json.load(open(f,encoding='utf-8'))}
        for f in sorted(glob.glob(ROOT+'/raw/*.json')):
            d=json.load(open(f,encoding='utf-8'))
            if not isinstance(d,list) or not d or not isinstance(d[0],dict) or 'ex' not in d[0] or d[0].get('id','')[:1] not in 'wg': continue
            out=[]
            for o in d:
                p=P.get(o['id'])
                if p and p.get('drop'): drop.append(o['w']); continue
                if p:
                    ex=[]
                    for e in p['ex']:
                        t,s=resolve(o['id'],e,full); j=t.replace(e['key'],'{'+e['key']+'}',1); ex.append({'j':j,'a':e['a'],'z':e['z'],'src':s})
                    o['ex']=ex; used+=1
                    if p.get('col'): o['col']=p['col'][:4]
                    if p.get('dict'): o['dict']={k:p['dict'][k] for k in ('url','in','first') if p['dict'].get(k)}
                    for k,v in (p.get('fix') or {}).items(): o[k]={'k':'g',**v} if k=='poll' else v
                    if p.get('q'): o['q']=p['q']
                if not o.get('dict') and o['id'] in D: o['dict']=D[o['id']]
                out.append(o)
            open(f,'w',encoding='utf-8').write('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False) for o in out)+'\n]\n')
        print('反映',used,'条；去掉',drop)
