"""見出し語の実例を台帳から探すための照合：活用語は語幹、表記ゆれは JMdict の別表記で拾う"""
import re,json,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lookup import words as entries
KJ=re.compile(r'[一-龯々〆ヶ]')
ROWS={'う':'わいうえおっ','く':'かきくけこい','ぐ':'がぎぐげごい','す':'さしすせそ','つ':'たちつてとっ','ぬ':'なにぬねのん','ぶ':'ばびぶべぼん','む':'まみむめもん','る':'らりるれろっ'}
def forms(w,pos,r,kana_ok=True):
    """[正規表現の素]。w の活用形を拾えるパターン"""
    ws=[w]
    hira=lambda s:''.join(chr(ord(c)-0x60) if 'ァ'<=c<='ヶ' else c for c in s)
    for e in entries(w):
        if hira(r) in [hira(k) for k in e['kana']]: ws+=[k for k in e['kanji'] if k not in ws]+([r] if kana_ok and len(r)>=4 and r not in ws else [])
    out=[]
    for x in ws:
        x=x.replace('〜','').strip()
        if re.search(r'五|慣用|諺|表現',pos) and x[-1:] in ROWS and len(x)>1: out.append(re.escape(x[:-1])+'['+ROWS[x[-1]]+(('る' if x[-1]!='る' else '')+']'))
        elif '一' in pos and x.endswith('る') and len(x)>2: out.append(re.escape(x[:-1])+r'(?=[るれろよてたなぬずらまさつ、。」])')
        elif re.search(r'イ形|慣用|表現',pos) and x.endswith('い') and len(x)>1: out.append(re.escape(x[:-1])+'(?:い|く|かっ|けれ|さ|き|う|げ|そう)')
        elif x.endswith('する') and len(x)>3: out.append(re.escape(x[:-2])+'[さしすせ]')
        elif re.search(r'ナ形|形動',pos) and x.endswith(('な','だ')): out.append(re.escape(x[:-1]))
        else: out.append(re.escape(x))
    return list(dict.fromkeys(out))
