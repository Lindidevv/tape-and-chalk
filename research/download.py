"""Download official Binance USD-M quarterly study inputs. No credentials."""
import concurrent.futures as cf
import hashlib, subprocess, time, zipfile
from pathlib import Path

ROOT=Path(__file__).resolve().parent
CACHE=ROOT/'cache'
PAIRS=['BTC','ETH','SOL','LINK']
BASE='https://data.binance.vision/data/futures/um/monthly/'
def url(pair,kind,month):
    sym=pair+'USDT'
    prefix='klines/'+sym+'/15m/' if kind=='15m' else 'fundingRate/'+sym+'/'
    return BASE+prefix+sym+'-'+kind+'-'+month+'.zip'

def repairs():
    return [url('SOL','15m','2022-'+day).replace('/monthly/','/daily/') for day in ['02-26','02-27','02-28','04-01','04-02']]

def download(link):
    f=CACHE/link.split('/')[-1]
    for retry in range(4):
        try:
            for ext in ('','.CHECKSUM'):
                p=Path(str(f)+ext)
                if not p.exists():
                    tmp=p.with_suffix(p.suffix+'.part')
                    subprocess.run(['curl','-fsSL','--max-time','40',link+ext,'-o',str(tmp)],check=True,stderr=subprocess.PIPE)
                    tmp.replace(p)
            if hashlib.sha256(f.read_bytes()).hexdigest()!=Path(str(f)+'.CHECKSUM').read_text().split()[0]:
                raise ValueError('Checksum mismatch')
            with zipfile.ZipFile(f) as z:
                if z.testzip(): raise ValueError('CRC')
            return
        except Exception as e:
            if retry==3: return (link,str(e)[:90])
            time.sleep(retry+1)

if __name__=='__main__':
    CACHE.mkdir(exist_ok=True)
    jobs=[url(p,k,f'{y}-{m:02}') for y in range(2022,2027) for m in range(1,13) for p in PAIRS for k in ['15m','fundingRate']]
    with cf.ThreadPoolExecutor(max_workers=10) as pool:
        failures=[r for r in pool.map(download,jobs+repairs()) if r]
    print(len(jobs)+len(repairs())-len(failures),'verified;',len(failures),'failed',failures[:6])
    if failures: raise SystemExit(1)
