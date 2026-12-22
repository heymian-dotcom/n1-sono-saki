"""青空文庫のテキストから文の台帳 corpus.db を作る。
使い方：aozora.py <aozorabunko_text を clone した場所> <corpus.db>
対象は没後の保護期間が終わった著名な著者（1967 年以前に没）の、現代仮名づかいの日本語作品だけ。翻訳は除く。
原文には手を加えない。ルビは [開始,終了,よみ] として別に持つ。"""
import sys,os,re,glob,json,sqlite3,multiprocessing as mp
AUTH={a:y for l in '''夏目漱石1916 森鴎外1922 芥川竜之介1927 芥川龍之介1927 太宰治1948 宮沢賢治1933 中島敦1942 坂口安吾1955 梶井基次郎1932 有島武郎1923 島崎藤村1943 国木田独歩1908 泉鏡花1939 永井荷風1959 谷崎潤一郎1965 菊池寛1948 織田作之助1947 林芙美子1951 宮本百合子1951 岡本かの子1939 堀辰雄1953 横光利一1947 寺田寅彦1935 中谷宇吉郎1962 北大路魯山人1959 柳田国男1962 柳田國男1962 折口信夫1953 和辻哲郎1960 三木清1945 戸坂潤1945 九鬼周造1941 西田幾多郎1945 内藤湖南1934 小川未明1961 新美南吉1943 鈴木三重吉1936 江戸川乱歩1965 夢野久作1936 小栗虫太郎1946 海野十三1949 甲賀三郎1945 浜尾四郎1935 岡本綺堂1939 吉川英治1962 野村胡堂1963 中里介山1944 直木三十五1934 佐々木味津三1934 林不忘1935 国枝史郎1943 山本周五郎1967 豊島与志雄1955 原民喜1951 葉山嘉樹1945 小林多喜二1933 黒島伝治1943 徳田秋声1943 正岡子規1902 高浜虚子1959 与謝野晶子1942 石川啄木1912 萩原朔太郎1942 高村光太郎1956 中原中也1937 室生犀星1962 斎藤茂吉1953 北原白秋1942 福沢諭吉1901 福澤諭吉1901 内村鑑三1930 幸田露伴1947 二葉亭四迷1909 田山花袋1930 近松秋江1944 葛西善蔵1928 牧野信一1936 嘉村礒多1933 岸田国士1954 岸田國士1954 久保田万太郎1963 正宗白鳥1962 木下杢太郎1945 薄田泣菫1945 長谷川時雨1941 伊藤左千夫1913 長塚節1915 平林初之輔1931 伊丹万作1946 辻潤1944 古川緑波1961 桑原隲蔵1931 喜田貞吉1939 津田左右吉1961 末弘厳太郎1951 石原純1947 牧野富太郎1957 丘浅次郎1944 南方熊楠1941 矢内原忠雄1961 美濃部達吉1948 穂積陳重1926 神西清1957 火野葦平1960 高見順1965 三好達治1964 佐藤春夫1964 河上肇1946 尾崎士郎1964 久生十蘭1957 橘外男1959 蘭郁二郎1944 田中貢太郎1941 田中英光1949 北条民雄1937 小酒井不木1929 倉田百三1943 阿部次郎1959 土田杏村1934 徳冨蘆花1927 徳富蘆花1927 上村松園1949 木村荘八1958 岸田劉生1929 宮城道雄1956 中井正一1952 桐生悠々1941 小出楢重1931 若山牧水1928 種田山頭火1940 山之口貘1963 柳宗悦1961 織田純一郎1919 相馬愛蔵1954 相馬黒光1955 渋沢栄一1931 新渡戸稲造1933 波多野精一1950 朝永三十郎1951 加藤道夫1953 水上滝太郎1940 里見岸雄0 大杉栄1923 伊藤野枝1923 平塚らいてう0 島木健作1945 十一谷義三郎1937 素木しづ1918 野上豊一郎1950 高田保1952 永井隆1951 山本勝治1929 吉野作造1933 長谷川伸1963 村井弦斎1927 佐藤垢石1956 森律子1961 中山晋平1952 知里幸恵1922 豊田三郎1959 富永太郎1925 鷹野つぎ1943 松永延造1938 下村湖人1955 下村千秋1955 橋本五郎1948 大阪圭吉1945 山中貞雄1938 本庄陸男1939 矢田津世子1944 武田麟太郎1946 宮島資夫1951'''.split('\n') for m in re.findall(r'([^\s\d]+)(\d+)',l) for a,y in [(m[0],int(m[1]))] if y}
OLD=re.compile(r'[ゐゑヰヱ]|[言思云會]ふ|だらう|でせう|ませう|やうに|やうな|さうし|つたの|つてゐ|かういふ|國|會|學|體|來|聲|讀|變|實|當|對|應|戀|發')
def parse(f):
    try: t=open(f,'rb').read().decode('cp932',errors='replace').replace('\r\n','\n')
    except Exception: return None
    head=[l.strip() for l in t.split('\n\n',1)[0].split('\n') if l.strip()][:8]
    if len(head)<2 or any('訳' in l for l in head[1:]): return None
    author=head[-1].replace(' ','').replace('　','')
    if author not in AUTH: return None
    title=head[0]+(('　'+head[1]) if len(head)>2 else '')
    i=t.find('\n底本：'); 
    if i<0: return None
    foot=t[i:].strip().split('\n'); body=t[:i]
    if any('クリエイティブ' in l or '著作権者' in l for l in foot): return None
    p=body.split('-------------------------------------------------------'); body=p[-1] if len(p)>=3 else body.split('\n\n',1)[-1]
    base=re.sub(r'^底本：','',foot[0]).strip(); pub=next((l.strip() for l in foot[1:4] if re.search(r'発行|刷',l)),'')
    y=re.search(r'(\d{4})（',pub); first=next((re.sub(r'^初出：','',l).strip() for l in foot if l.startswith('初出：')),'')
    m=re.search(r'cards/(\d+)/files/(\d+)_',f)
    if not m: return None
    plain=re.sub(r'《[^》]*》|［＃[^］]*］|｜','',body)
    n=len(plain)
    if n<300 or len(OLD.findall(plain))/n>0.0012: return None
    paras=[]
    for raw in body.split('\n'):
        raw=raw.strip('　 \u3000')
        if not raw or raw.startswith('［＃') and '］' in raw and len(re.sub(r'［＃[^］]*］','',raw))<2: continue
        if '※' in raw: # 外字を含む段落は使わない
            paras.append(None); continue
        raw=re.sub(r'［＃[^］]*］','',raw); out=''; ruby=[]; k=0; start=None
        while k<len(raw):
            c=raw[k]
            if c=='｜': start=len(out); k+=1; continue
            if c=='《':
                e=raw.find('》',k)
                if e<0: break
                yomi=raw[k+1:e]
                if start is None:
                    s=len(out)
                    while s>0 and re.match(r'[一-龯々〆ヶ仝]',out[s-1]): s-=1
                    if s==len(out):
                        while s>0 and re.match(r'[ァ-ヺーA-Za-zＡ-Ｚａ-ｚ]',out[s-1]): s-=1
                    start=s
                if start<len(out): ruby.append([start,len(out),yomi])
                start=None; k=e+1; continue
            out+=c; k+=1
        paras.append((out,ruby))
    return dict(person=m[1],work=int(m[2]),author=author,died=AUTH[author],title=title,base=base,pub=pub,first=first,n=n,paras=paras,file=f)
END='。！？'
def sents(p):
    t,rb=p; out=[]; s=0; depth=0; i=0
    while i<len(t):
        c=t[i]
        if c in '「『（': depth+=1
        elif c in '」』）': depth=max(0,depth-1)
        if c in END and depth==0:
            while i+1<len(t) and t[i+1] in END+'」』）': i+=1
            out.append((s,i+1)); s=i+1
        i+=1
    if s<len(t): out.append((s,len(t)))
    return [(t[a:b].strip('　 '),[[x-a-(len(t[a:b])-len(t[a:b].lstrip('　 '))),y-a-(len(t[a:b])-len(t[a:b].lstrip('　 '))),r] for x,y,r in rb if a<=x and y<=b]) for a,b in out]
if __name__=='__main__':
    src,db=sys.argv[1:3]; fs=sorted(glob.glob(src+'/cards/*/files/*/*.txt'))
    if os.path.exists(db): os.remove(db)
    con=sqlite3.connect(db); con.executescript('create table work(id integer primary key,person text,author text,died int,title text,base text,pub text,first text,n int);create table sent(id integer primary key,work int,para int,text text,ruby text);create table para(work int,para int,text text,ruby text);')
    seen=set(); nw=ns=0
    with mp.Pool(4) as pool:
        for w in pool.imap_unordered(parse,fs,chunksize=32):
            if not w or w['work'] in seen: continue
            seen.add(w['work']); nw+=1
            con.execute('insert into work values(?,?,?,?,?,?,?,?,?)',(w['work'],w['person'],w['author'],w['died'],w['title'],w['base'],w['pub'],w['first'],w['n']))
            for i,p in enumerate(w['paras']):
                if not p: continue
                con.execute('insert into para values(?,?,?,?)',(w['work'],i,p[0],json.dumps(p[1],ensure_ascii=False)))
                for t,r in sents(p):
                    if 8<=len(t)<=120: con.execute('insert into sent(work,para,text,ruby) values(?,?,?,?)',(w['work'],i,t,json.dumps(r,ensure_ascii=False) if r else '')); ns+=1
    con.execute('create index sw on sent(work,para)'); con.execute('create index pw on para(work,para)'); con.commit(); print(nw,'作品',ns,'文')
