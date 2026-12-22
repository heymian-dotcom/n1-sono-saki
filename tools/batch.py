"""候補を担当ごとの読みやすい一覧に分ける：batch.py <cand/full.json> <出力先> <組の大きさ> <deck,…>"""
import sys,os,json
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); full=json.load(open(sys.argv[1])); out=sys.argv[2]; size=int(sys.argv[3]); decks=sys.argv[4].split(',')
LST=sys.argv[5] if len(sys.argv)>5 else ROOT+'/data/cards.json'
cards=[c for d in decks for c in json.load(open(LST,encoding='utf-8')) if c['d']==d]; os.makedirs(out,exist_ok=True); n=-(-len(cards)//size)
for b in range(n):
    rows=cards[b*len(cards)//n:(b+1)*len(cards)//n]
    with open(f'{out}/{decks[0]}-{b+1}.txt','w',encoding='utf-8') as f:
        for c in rows:
            r=full[c['id']]; f.write(f"\n### {c['id']}　{c['w']}　（{c['r']}）　{c.get('pos','')}　[{c['d']}]\n")
            for k in ('form','zh','ja','nu','cn','eq'): 
                if c.get(k): f.write(f'{k}: {c[k]}\n')
            if c.get('cmp'): f.write('cmp: '+'；'.join(f"{x['g']}＝{x['d']}" for x in c['cmp'])+'\n')
            if c.get('col'): f.write('现有搭配: '+'／'.join(c['col'])+'\n')
            f.write(f"真实用例数: 名家 {r['n_lit']}　国会 {r['n_diet']}\n")
            if r['col']: f.write('真实搭配（出现次数）: '+'　'.join(f'{a}{b}' for a,b in r['col'])+'\n')
            for i,x in enumerate(r['L'],1): f.write(f"L{i}　{x['t']}　【{x['who']}「{x['ti']}」{x['first'][:16]}】\n")
            for i,x in enumerate(r['D'],1): f.write(f"D{i}　{x['t']}　【{x['who']}{('（'+x['pos']+'）') if x['pos'] else ''} {x['date']} {x['meet']}】\n")
    json.dump({c['id']:full[c['id']] for c in rows},open(f'{out}/{decks[0]}-{b+1}.json','w',encoding='utf-8'),ensure_ascii=False)
print(n,[os.path.getsize(f'{out}/{decks[0]}-{b+1}.txt')//1024 for b in range(n)],'KB')
