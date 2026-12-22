"""blind.py make N / blind.py score : 选择题盲解。出题时不带答案和解说，解题者可多选；比对后列出有争议的题"""
import json,glob,re,sys,random,os
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); D=ROOT+'/tools/.cache/blind'; os.makedirs(D,exist_ok=True)
def rd(d):
    for f in sorted(glob.glob(f'{ROOT}/raw/{d}.*.json')):
        for i,o in enumerate(json.load(open(f,encoding='utf-8'))): yield os.path.basename(f),i,o
def allq():
    for f,i,o in rd('bunpou'):
        for k,q in enumerate(o['q']): yield f,i,k,q,None
    for f,i,o in rd('collo'): yield f,i,None,o,None
    for f,i,o in rd('ruigi'):
        for k,q in enumerate(o['q']): yield f,i,k,q,None
    for f,i,o in rd('keigo'): yield f,i,None,o['q'],None
    for f,i,o in rd('dokkai'):
        for k,q in enumerate(o['q']): yield f,i,k,q,'\n'.join(o['p'])
    for f,i,o in rd('choukai'):
        for k,q in enumerate(o['q']): yield f,i,k,q,o['scene']+'\n'+'\n'.join(l['s']+'：'+l['j'] for l in o['lines'])
if sys.argv[1]=='make':
    n=int(sys.argv[2]); R=random.Random(11); Q=list(allq())
    if len(sys.argv)>3: seen={(v['s'],tuple(sorted(v['o']))) for v in json.load(open(sys.argv[3])).values()}; Q=[x for x in Q if (x[3]['s'],tuple(sorted(x[3]['o']))) not in seen]
    key={}; parts=[[] for _ in range(n)]; ctx=None
    for m,(f,i,k,q,c) in enumerate(Q):
        o=list(range(len(q['o']))); R.shuffle(o); key[m]=dict(f=f,i=i,k=k,right=o.index(q['a']),s=q['s'],o=[q['o'][x] for x in o])
        x={'n':m,'s':q['s'],'o':{'ABCD'[j]:q['o'][y] for j,y in enumerate(o)}}
        if c and c!=ctx: x={'文章':c,**x}
        ctx=c; parts[m*n//len(Q)].append(x)
    json.dump(key,open(D+'/key.json','w'),ensure_ascii=False)
    for j,p in enumerate(parts): open(f'{D}/q{j+1}.json','w').write('[\n'+',\n'.join(json.dumps(x,ensure_ascii=False) for x in p)+'\n]')
    print(len(Q),[len(p) for p in parts])
else:
    key=json.load(open(D+'/key.json')); bad={}; n=0
    for f in sorted(glob.glob(D+'/a*.json')):
        for x in json.load(open(f)):
            k=key[str(x['n'])]; n+=1; a=''.join(sorted(set(x['ok']))); r='ABCD'[k['right']]
            if a!=r: bad.setdefault(k['f'].split('.')[0],[]).append(dict(文件=k['f'],第几条=k['i'],第几题=k['k'],题干=k['s'],标准答案=k['o'][k['right']],盲解认为成立=[k['o']['ABCD'.index(c)] for c in a],理由=x.get('note','')))
    for d,l in bad.items(): json.dump(l,open(f'{D}/dispute_{d}.json','w'),ensure_ascii=False,indent=1)
    print('已解',n,'/',len(key),'争议',{d:len(l) for d,l in bad.items()})
