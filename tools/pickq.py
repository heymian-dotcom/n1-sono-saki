"""文法・類義語・連語の設問を、実例から作り直す。
raw/pickq/<組>.json
 文法  {"id":"g…","ex":[{c|src+j,key,a,z}×3],"q":[{c|src+j,"key","o":[…],"a":0,"why":[…],"z"}×2],"dict":{…},"fix":{…}}
 類義語 {"id":"y…","sum":…,"items":[{"k":0,"c"|src+j,"ez","d"?}],"q":[{"k":0,"c"|src+j,"key","o","a","why","z"}×2]}
 連語  {"id":"q…","c"|src+j,"key","o","a","why","z","pt"?,"kd"?}
設問の題干は、実例の key を＿＿に置き換えたもの。o[a] は key と同じでなければならない。
使い方：pickq.py check <組>…   pickq.py apply"""
import sys,os,re,json,glob
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import cite, pick
ROOT=cite.ROOT
def load():
    full={}
    for f in glob.glob(pick.BATCH+'/*.json'): full.update(json.load(open(f,encoding='utf-8')))
    return full
def mkq(cid,q,full):
    t,s=pick.resolve(cid,q,full); return {'s':t.replace(q['key'],'＿＿',1),'z':q['z'],'o':q['o'],'a':q['a'],'why':q['why'],'src':s}
def ckq(p,cid,q,full,E):
    try: t,s=pick.resolve(cid,q,full)
    except Exception as x: E.append(f'{p}: 找不到候选 {x}'); return
    if not cite.ok(t,s): E.append(f'{p}: 与出处不一致')
    if t.count(q.get('key') or '\0')!=1: E.append(f'{p}: key「{q.get("key")}」应恰好出现 1 次：{t[:50]}')
    o=q.get('o') or []; 
    if not 3<=len(o)<=4 or len(set(o))!=len(o): E.append(f'{p}: 选项 3–4 个且不重复')
    elif not isinstance(q.get('a'),int) or not 0<=q['a']<len(o) or o[q['a']]!=q['key']: E.append(f'{p}: o[a] 必须等于 key')
    if len(q.get('why') or [])!=len(o): E.append(f'{p}: why 数量不对')
    if not q.get('z'): E.append(f'{p}: 缺 z')
def raw(deck): return {o['id']:o for f in glob.glob(f'{ROOT}/raw/{deck}.*.json') for o in json.load(open(f,encoding='utf-8'))}
def check(n,full,C):
    E=[]; rows=json.load(open(f'{ROOT}/raw/pickq/{n}.json',encoding='utf-8'))
    for o in rows:
        i=o['id']; c=C.get(i); p=f"{i} {(c or {}).get('w') or (c or {}).get('t') or (c or {}).get('pt')}"
        if not c: E.append(f'{i} 不存在'); continue
        if i[0]=='g':
            if len(o.get('ex',[]))!=3: E.append(f'{p}: ex 应为 3 句')
            ts=[]
            for e in o.get('ex',[]):
                try: t,s=pick.resolve(i,e,full)
                except Exception as x: E.append(f'{p}: 找不到候选 {x}'); continue
                ts.append(t)
                if not cite.ok(t,s): E.append(f'{p}: 与出处不一致 {t[:30]}')
                if t.count(e.get('key') or '\0')!=1: E.append(f'{p}: key「{e.get("key")}」应恰好出现 1 次：{t[:50]}')
                if not pick.KANA.match(e.get('a') or ''): E.append(f'{p}: a 不是假名')
                if not e.get('z'): E.append(f'{p}: 缺 z')
            if len(o.get('q',[]))!=2: E.append(f'{p}: q 应为 2 题')
            for q in o.get('q',[]):
                ckq(p+' q',i,q,full,E)
                try:
                    if pick.resolve(i,q,full)[0] in ts: E.append(f'{p}: 题目与例句用了同一句')
                except Exception: pass
        elif i[0]=='y':
            if sorted(x['k'] for x in o['items'])!=list(range(len(c['items']))): E.append(f'{p}: items 不齐')
            for x in o['items']:
                try: t,s=pick.resolve(f"{i}_{x['k']}",x,full); cite.ok(t,s) or E.append(f'{p}: 与出处不一致')
                except Exception as y: E.append(f'{p}: 找不到候选 {y}')
                if not x.get('ez'): E.append(f'{p}: 缺 ez')
            if len(o.get('q',[]))!=2: E.append(f'{p}: q 应为 2 题')
            for q in o.get('q',[]): ckq(p+' q',f"{i}_{q.get('k',0)}",q,full,E)
        else: ckq(p,i,o,full,E)
    return rows,E
if __name__=='__main__':
    full=load(); C={**raw('bunpou'),**raw('ruigi'),**raw('collo')}
    if sys.argv[1]=='check':
        for n in sys.argv[2:]:
            rows,E=check(n,full,C); print('\n'.join(E)); print(f'{n}: {len(rows)} 条，问题 {len(E)}')
    else:
        P={o['id']:o for f in glob.glob(ROOT+'/raw/pickq/*.json') for o in json.load(open(f,encoding='utf-8'))}; n=0
        for d in ('bunpou','ruigi','collo'):
            for f in sorted(glob.glob(f'{ROOT}/raw/{d}.*.json')):
                L=json.load(open(f,encoding='utf-8'))
                for o in L:
                    p=P.get(o['id'])
                    if not p: continue
                    n+=1
                    if d=='bunpou':
                        ex=[]
                        for e in p['ex']: t,s=pick.resolve(o['id'],e,full); ex.append({'j':t.replace(e['key'],'{'+e['key']+'}',1),'a':e['a'],'z':e['z'],'src':s})
                        o['ex']=ex; o['q']=[mkq(o['id'],q,full) for q in p['q']]
                        if p.get('dict'): o['dict']={k:p['dict'][k] for k in ('url','in','first') if p['dict'].get(k)}
                        o.update(p.get('fix') or {})
                    elif d=='ruigi':
                        if p.get('sum'): o['sum']=p['sum']
                        for x in p['items']:
                            t,s=pick.resolve(f"{o['id']}_{x['k']}",x,full); y=o['items'][x['k']]; y.update(ex=t,ez=x['ez'],src=s)
                            if x.get('d'): y['d']=x['d']
                        o['q']=[mkq(f"{o['id']}_{q.get('k',0)}",q,full) for q in p['q']]
                    else:
                        q=mkq(o['id'],p,full); o.update(q); o.pop('id') # 題が替わったので新しい id にする
                        for a,b in (('pt','pt'),('kd','k')):
                            if p.get(a): o[b]=p[a]
                open(f,'w',encoding='utf-8').write('[\n'+',\n'.join(json.dumps(o,ensure_ascii=False) for o in L)+'\n]\n')
        print('反映',n)
