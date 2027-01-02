"""Reproduce paper strategy results. First run python research/download.py."""
from datetime import datetime, timezone
from pathlib import Path
import csv, hashlib, io, json, zipfile
import numpy as np
from numpy.lib.stride_tricks import sliding_window_view
from download import CACHE, PAIRS, ROOT, url, repairs

START=1640995200000
END=1798761600000
STEP=900000
COST=0.0007
OUT=ROOT/'results'
NAMES=['EMA cross','Channel breakout','EMA pullback','RSI recovery','Bollinger re-entry','Volume breakout','4h channel','4h momentum']
def utc(t):
    return datetime.fromtimestamp(int(t)/1000,timezone.utc).strftime('%Y-%m-%dT%H:%MZ')

def load(pair,kind):
    chunks=[]
    for y in range(2022,2027):
        for m in range(1,13):
            f=CACHE/url(pair,kind,f'{y}-{m:02}').split('/')[-1]
            if hashlib.sha256(f.read_bytes()).hexdigest()!=f.with_suffix('.zip.CHECKSUM').read_text().split()[0]:
                raise ValueError(f)
            with zipfile.ZipFile(f) as z:
                raw=z.read(z.namelist()[0])
                chunks.append(np.loadtxt(io.BytesIO(raw),delimiter=',',usecols=range(6 if kind=='15m' else 3),
                    skiprows=int(not raw[:1].isdigit()),ndmin=2))
    data=np.concatenate(chunks)
    assert np.isfinite(data).all()
    return data

def market(pair):
    k=load(pair,'15m')
    if pair=='SOL':
        for link in repairs():
            f=CACHE/link.split('/')[-1]
            assert hashlib.sha256(f.read_bytes()).hexdigest()==Path(str(f)+'.CHECKSUM').read_text().split()[0]
            with zipfile.ZipFile(f) as z:
                raw=z.read(z.namelist()[0])
                day=np.loadtxt(io.BytesIO(raw),delimiter=',',usecols=range(6),skiprows=int(not raw[:1].isdigit()),ndmin=2)
                k=np.vstack((k,day[~np.isin(day[:,0],k[:,0])]))
        k=k[k[:,0].argsort()]
    t,o,h,l,c,v=k.T
    assert np.array_equal(t,np.arange(START,END,STEP)), (pair,len(k),t[0],t[-1],t[1:][np.diff(t)!=STEP][:5])
    assert np.all((h>=np.maximum(o,c))&(l<=np.minimum(o,c))&(l>0)&(v>=0))
    f=load(pair,'fundingRate')
    idx=np.rint((f[:,0]-START)/STEP).astype(int)
    assert np.all(np.diff(idx)>0) and idx[0]==0 and len(o)-idx[-1]<=32 and np.max(np.diff(idx))<=32, (pair,len(f),idx[0],idx[-1],np.max(np.diff(idx)))
    assert np.max(np.abs(f[:,0]-START-idx*STEP))<60000
    funding=np.zeros(len(o))
    funding[idx]=o[idx]*f[:,2]
    print(pair,len(c),'bars',len(f),'funding observations',flush=True)
    return k,np.cumsum(funding)

def lag(x,n=1):
    return np.r_[np.full(n,np.nan),x[:-n]]
def rolling(x,n,fn):
    return np.r_[np.full(n-1,np.nan),fn(sliding_window_view(x,n),axis=1)]
def ema(x,n,alpha=None):
    a=alpha or 2/(n+1)
    y=x.copy()
    for i in range(1,len(x)):
        y[i]=a*x[i]+(1-a)*y[i-1]
    return y
def complete(x,n):
    # index i represents the close of bar i, never the forming parent candle
    return np.r_[np.full(n-1,np.nan),np.repeat(x,n)][:len(x)*n]
def atr(h,l,c):
    prev=np.r_[c[0],c[:-1]]
    return ema(np.maximum(h-l,np.maximum(abs(h-prev),abs(l-prev))),14,1/14)
def cross(x,y):
    d=x-y
    return ((d>0)&(lag(d)<=0)).astype(int)-((d<0)&(lag(d)>=0)).astype(int)
def channel(h,l,c):
    return (c>lag(rolling(h,20,np.max))).astype(int)-(c<lag(rolling(l,20,np.min))).astype(int)

def strategies(k):
    t,o,h,l,c,v=k.T
    hour=c[3::4]; four=c[15::16]
    def trend(x): return np.sign(ema(x,20)-ema(x,50))
    a,b=complete(trend(hour),4),complete(trend(four),16)
    regime=np.where(a==b,a,0)
    fast,slow=ema(c,9),ema(c,21)
    diff=np.diff(c,prepend=c[0])
    gain=ema(np.maximum(diff,0),14,1/14); loss=ema(np.maximum(-diff,0),14,1/14)
    rsi=100*gain/np.maximum(gain+loss,1e-15)
    mean=rolling(c,20,np.mean); std=rolling(c,20,np.std)
    breakout=channel(h,l,c)
    signals=[cross(fast,slow),breakout,cross(c,slow),
             (cross(rsi,30)>0).astype(int)-(cross(rsi,70)<0).astype(int),
             (cross(c,mean-2*std)>0).astype(int)-(cross(c,mean+2*std)<0).astype(int),
             breakout*(v>1.5*lag(rolling(v,20,np.mean)))]
    risk=2*atr(h,l,c)
    for name,s in zip(NAMES,signals):
        yield name,np.where(s==regime,s,0),risk,24
    high=h.reshape(-1,16).max(1); low=l.reshape(-1,16).min(1)
    for name,s in zip(NAMES[6:],[channel(high,low,four),cross(four,lag(four,42))]):
        sig=np.zeros(len(c),int);sig[15::16]=s
        yield name,np.where(sig==regime,sig,0),complete(2*atr(high,low,four),16),480

def simulate(k,funding,sig,risk,hold):
    t,o,h,l,c,v=k.T
    next_free=0
    for i in np.flatnonzero(sig):
        j=i+1
        if j<next_free or j<16*150 or j+hold>len(t):continue
        # Never train on a position with an outcome from a later evaluation year.
        if utc(t[j])[:4]!=utc(t[j+hold-1])[:4]: continue
        side=int(sig[i]);entry=o[j];dist=risk[i]
        if not np.isfinite(dist) or dist<=0:continue
        stop=entry-side*dist;target=entry+side*2*dist
        if min(stop,target)<=0:continue
        for z in range(j,j+hold):
            hit_stop=l[z]<=stop if side==1 else h[z]>=stop
            hit_tp=h[z]>=target if side==1 else l[z]<=target
            if hit_stop:
                price=o[z] if side*(o[z]-stop)<0 else stop
                reason='both-stop' if hit_tp else 'stop';break
            if hit_tp:
                price=target;reason='target';break
        else:
            price=c[z];reason='time'
        next_free=z+1
        # Enter after funding at j. A position open across the start of z pays at z.
        carry=side*(funding[z]-funding[j]);cost=COST*(entry+price)
        gross=side*(price-entry)
        size=min(1/entry,0.005/dist)
        yield dict(start=utc(t[j]),lastBar=utc(t[z]),side=side,entry=entry,stop=stop,target=target,
            exit=price,reason=reason,grossR=gross/dist,costR=cost/dist,fundingR=carry/dist,
            netR=(gross-cost-carry)/dist,ret=(gross-cost-carry)*size,stress=(gross-2*cost-carry)*size)

def summary(rows):
    r=np.array([x['ret'] for x in rows]);eq=np.r_[1,np.cumprod(1+r)]
    neg=-r[r<0].sum()
    return dict(n=len(rows),pct=round(100*(eq[-1]-1),3),
        stress=round(100*(np.prod([1+x['stress'] for x in rows])-1),3),
        win=round(100*(r>0).mean(),2) if len(rows) else None,
        pf=round(r[r>0].sum()/neg,3) if neg else None,
        dd=round(100*(1-eq/np.maximum.accumulate(eq)).max(),2),
        meanR=round(sum(x['netR'] for x in rows)/len(rows),4) if rows else None)

def main():
    OUT.mkdir(exist_ok=True)
    results=[];allrows=[]
    for pair in PAIRS:
        k,f=market(pair)
        for name,s,r,h in strategies(k):
            rows=list(simulate(k,f,s,r,h))
            holdout=[x for x in rows if x['start'][:4]>='2025']
            yearly={str(y):summary([x for x in rows if x['start'].startswith(str(y))])['pct'] for y in range(2022,2027)}
            results.append(dict(pair=pair,name=name,years=yearly,train=summary(rows[:-len(holdout)] if holdout else rows),
                test=summary(holdout),all=summary(rows)))
            allrows.extend(dict(pair=pair,strategy=name,**x) for x in rows)
    with (OUT/'trades.csv').open('w',newline='') as stream:
        w=csv.DictWriter(stream,fieldnames=allrows[0].keys());w.writeheader();w.writerows(allrows)
    (OUT/'study.json').write_text(json.dumps(results,indent=2)+'\n')
    for x in results: print(x['pair'],x['name'],x['test'])
if __name__=='__main__': main()
