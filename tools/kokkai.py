"""国会会議録検索システム API から、議員と政府側の発言を集める（1 語 1 回、3 秒間隔、多重アクセスなし）。
使い方：kokkai.py <保存先ディレクトリ> [先に引く語,…]  途中で止めても続きから再開する"""
import sys,os,re,json,time,gzip,urllib.parse,urllib.request
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def query(c):
    """部分一致なので語幹で引く"""
    w=re.sub(r'（.*?）','',c['w'].replace('〜','').split('／')[0])
    if re.search(r'五|一$|イ形|慣用|諺|表現',c.get('pos','')) and len(w)>2: w=w[:-1]
    return w
if __name__=='__main__':
    out=sys.argv[1]; os.makedirs(out,exist_ok=True); cards=json.load(open(ROOT+'/data/cards.json',encoding='utf-8'))
    few=set(sys.argv[2].split(',')) if len(sys.argv)>2 else set(); R=['katakana','kango','nandoku','doukei']
    cards.sort(key=lambda c:(c['w'] not in few,R.index(c['d']) if c['d'] in R else 9))
    if len(sys.argv)>3: cards=json.load(open(sys.argv[3],encoding='utf-8'))+cards # 追加で引きたい語を先に
    for c in cards:
        f=f"{out}/{c['id']}.json.gz"
        if os.path.exists(f): continue
        u='https://kokkai.ndl.go.jp/api/speech?'+urllib.parse.urlencode({'any':c.get('q') or query(c),'from':'2000-01-01','maximumRecords':30,'recordPacking':'json'})
        try:
            d=json.load(urllib.request.urlopen(u,timeout=60)); rows=[]
            for r in d.get('speechRecord',[]) or []:
                role=r.get('speakerRole') or ''
                if r['speaker']=='会議録情報' or role in ('参考人','公述人','証人') or '議長' in (r.get('speakerPosition') or '') or not (r.get('speakerGroup') or r.get('speakerPosition')): continue # 議員と政府側の発言だけ
                rows.append(dict(sid=r['speechID'],who=r['speaker'],yomi=r.get('speakerYomi'),pos=r.get('speakerPosition') or '',house=r['nameOfHouse'],meet=r['nameOfMeeting'],no=r['issue'],date=r['date'],url=r['speechURL'],speech=re.sub(r'^○\S+?　','',r['speech'])))
            with gzip.open(f+'.t','wt',encoding='utf-8') as g: json.dump(dict(w=c['w'],n=d.get('numberOfRecords',0),rows=rows),g,ensure_ascii=False)
            os.replace(f+'.t',f)
        except Exception as e: print(c['w'],e,flush=True); time.sleep(15)
        time.sleep(3)
    print('完了',flush=True)
