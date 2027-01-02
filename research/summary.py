"""Aggregate returns by calendar month to preserve within-month dependence in resampling."""
from study import OUT, np, csv, json
import zipfile
from collections import defaultdict

def summarize():
    data=json.loads((OUT/'study.json').read_text())
    rows=defaultdict(list)
    with (OUT/'trades.csv').open() as src:
        for r in csv.DictReader(src):
            if r['start'][:4]>='2025': rows[r['pair'],r['strategy']].append(r)
    rng=np.random.default_rng(383)
    sample=rng.integers(0,24,(10000,24))
    with (OUT/'results.csv').open('w',newline='') as stream:
        writer=csv.writer(stream)
        writer.writerow(['pair','strategy','2022 %','2023 %','2024 %','2025 %','2026 %','2022-24 %','2025-26 %','2022-26 %','test trades','test win %','profit factor','closed drawdown %','mean R','2x costs %','without 3 best %','monthly bootstrap low %','monthly bootstrap high %'])
        for item in data:
            p=item['pair'];s=item['name']; r=rows[p,s];test=item['test']
            monthly=np.zeros(24)
            for trade in r:
                y,m=map(int,trade['start'][:7].split('-'))
                monthly[(y-2025)*12+m-1]+=np.log1p(float(trade['ret']))
            assert abs(np.expm1(monthly.sum())*100-test['pct'])<.001
            lo,hi=np.round(100*np.quantile(np.expm1(monthly[sample].sum(axis=1)),[.025,.975]),2)
            trimmed=round(100*(np.prod(sorted([1+float(tr['ret']) for tr in r])[:-3])-1),2)
            writer.writerow([p,s,*item['years'].values(),item['train']['pct'],test['pct'],item['all']['pct'],test['n'],test['win'],test['pf'],test['dd'],test['meanR'],test['stress'],trimmed,lo,hi])
            if test['pct']>0: print(p,s,'without top three',trimmed,'bootstrap',lo,hi)
    with zipfile.ZipFile(OUT/'trades.zip','w',zipfile.ZIP_DEFLATED) as f:
        for name in ['trades.csv','results.csv','study.json']: f.write(OUT/name,name)
if __name__=='__main__':summarize()
