# Film sesi: olay listesi (JSON) → gerçek çalgı örnekleriyle müzik (FluidSynth) + sentez efektler → stereo wav. Kod çalıştırmaz, yalnız veri okur.
import json, sys, subprocess, os, tempfile, numpy as np, mido
from scipy.signal import butter, sosfilt, fftconvolve
from scipy.io import wavfile
D=json.load(open(sys.argv[1])); CIK=sys.argv[2]; SR=44100; SURE=float(D['sure']); N=int(SR*(SURE+.5)); rg=np.random.default_rng(7)
CAL=dict(yaylilar=(48,58),yavasyay=(49,60),trem=(44,50),spic=(45,44),pizz=(45,46),keman=(40,50),viyola=(41,56),cello=(42,80),kontrbas=(43,74),flut=(73,70),obua=(68,56),klarnet=(71,72),fagot=(70,78),ney=(77,66),arp=(46,38),timpani=(47,64),taiko=(116,64),koro=(52,64),ooh=(53,64),bakir=(61,78),korno=(60,48),trompet=(56,74),trombon=(57,80),tuba=(58,76),piyano=(0,60),kalimba=(108,54),canlar=(14,70),glock=(9,76),muzikkutusu=(10,68),marimba=(12,50),gitar=(24,52),santur=(15,56),bas=(32,64),ped=(89,64),celesta=(8,70),akordeon=(21,60),vibrafon=(11,66))
uyari=[]; num=lambda v,d=0.: float(v) if isinstance(v,(int,float)) and np.isfinite(v) else d
muz=[m for m in (D.get('muzik') or []) if isinstance(m,list) and len(m)>=5][:12000]; sis=[s for s in (D.get('sis') or []) if isinstance(s,list) and len(s)>=5][:800]
kul=[]; 
for m in muz:
    if m[0]=='davul' or m[0] in kul: continue
    if m[0] not in CAL: uyari.append('bilinmeyen çalgı: '+str(m[0])[:30]); CAL[m[0]]=None; continue
    if CAL[m[0]]: kul.append(m[0])
if len(kul)>15: uyari.append('en fazla 15 çalgı; atlandı: '+', '.join(kul[15:])); kul=kul[:15]
KAN={k:(i if i<9 else i+1) for i,k in enumerate(kul)}; KAN['davul']=9
ev=[]
for k,c in KAN.items():
    if k!='davul': ev.append((0,-3,mido.Message('program_change',channel=c,program=CAL[k][0]))); ev.append((0,-2,mido.Message('control_change',channel=c,control=10,value=CAL[k][1])))
    for cc,v in ((91,70),(7,100),(11,110)): ev.append((0,-2,mido.Message('control_change',channel=c,control=cc,value=v)))
cv=lambda v,a,b:int(max(a,min(b,round(num(v)))))
for a,t,d,n_,v in (m[:5] for m in muz):
    if a not in KAN: continue
    t=num(t); d=max(.03,num(d,.3)); 
    if t<0 or t>SURE+.3: continue
    ev.append((t,1,mido.Message('note_on',channel=KAN[a],note=cv(n_,0,127),velocity=cv(v,1,127)))); ev.append((t+d,0,mido.Message('note_off',channel=KAN[a],note=cv(n_,0,127))))
for a,t0,t1,a0,a1 in (s[:5] for s in sis):
    if a in KAN:
        for i in range(25): ev.append((max(0,num(t0)+(num(t1)-num(t0))*i/24),-1,mido.Message('control_change',channel=KAN[a],control=11,value=cv(num(a0)+(num(a1)-num(a0))*i/24,0,127))))
M=np.zeros((N,2)); tmp=tempfile.mkdtemp()
if len(ev)>len(KAN)*5+2:
    ev.sort(key=lambda e:(e[0],e[1])); mf=mido.MidiFile(ticks_per_beat=1000); tr=mido.MidiTrack(); mf.tracks.append(tr); tr.append(mido.MetaMessage('set_tempo',tempo=1000000)); last=0
    for t,_,m in ev: T=int(round(t*1000)); tr.append(m.copy(time=max(0,T-last))); last=max(last,T)
    mf.save(tmp+'/m.mid'); subprocess.run(['fluidsynth','-ni','-q','-g','0.7','-r',str(SR),'-o','synth.reverb.room-size=0.78','-o','synth.reverb.level=0.55','-o','synth.reverb.width=0.9','-F',tmp+'/m.wav',os.environ.get('SF2','/usr/share/sounds/sf2/FluidR3_GM.sf2'),tmp+'/m.mid'],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    _,m=wavfile.read(tmp+'/m.wav'); m=m.astype(float)/32768; M[:min(N,len(m))]=m[:N]
# ---------- efektler: her üretici (süre, olay) → mono dizi ----------
F=np.zeros((N,2)); bp=lambda x,a,b: sosfilt(butter(2,[a,b],'band',fs=SR,output='sos'),x); lp=lambda x,a: sosfilt(butter(2,a,'low',fs=SR,output='sos'),x); hp=lambda x,a: sosfilt(butter(2,a,'high',fs=SR,output='sos'),x)
T=lambda d: np.arange(max(1,int(d*SR)))/SR; ns=lambda d: rg.standard_normal(max(1,int(d*SR)))
zarf=lambda d,a=.05,b=.1: np.clip(T(d)/max(a,.003),0,1)*np.clip((d-T(d))/max(b,.003),0,1)
sup=lambda f: np.sin(2*np.pi*np.cumsum(f)/SR)
def tekrar(d,ara,uret,jit=.4):
    o=np.zeros(int((d+1)*SR)); t=0
    while t<d: s=uret(); i=int(t*SR); s=s[:len(o)-i]; o[i:i+len(s)]+=s; t+=max(.004,ara*rg.uniform(1-jit,1+jit))
    return o[:int(d*SR)]
def adim(d,o): k=num(o.get('agir'),.5); d=.22; t=T(d); return sup((92-32*k)*np.exp(-t*7)+34)*np.exp(-t*(34-14*k))*(.6+.4*k)+bp(ns(d),300,2600)*np.exp(-t*48)*.34+bp(ns(d),3000,8000)*np.exp(-t*30)*.07
def ayaksesi(d,o): d=.16; t=T(d); return bp(ns(d),900,4200)*np.exp(-t*55)*.5+sup(110*np.exp(-t*20)+60)*np.exp(-t*45)*.6
def ruzgar(d,o): t=T(d); return bp(ns(d),num(o.get('alt'),250),num(o.get('ust'),1500))*(.65+.35*np.sin(2*np.pi*.23*t+1)*np.sin(2*np.pi*.11*t))*zarf(d,min(1,d/3),min(1.2,d/3))*.9
def yaprak(d,o): return bp(ns(d),1800,7000)*np.sin(np.pi*T(d)/d)**2*.7
def kus(d,o):
    f0=num(o.get('f'),rg.uniform(2600,4300)); r=np.zeros(int(1.2*SR))
    for j in range(rg.integers(2,6)): dd=rg.uniform(.06,.13); t=T(dd); s=sup(f0*(1+.16*np.sin(np.pi*t/dd*rg.uniform(1,2))))*np.sin(np.pi*t/dd)**2; i=int(j*rg.uniform(.12,.17)*SR); r[i:i+len(s)]+=s
    return r*.25
def kalp(d,o):
    r=np.zeros(int(.6*SR))
    for s_,a in((0,1),(.24,.7)): t=T(.3); i=int(s_*SR); s=np.sin(2*np.pi*(46+20*np.exp(-t*30))*t)*np.exp(-t*13)*a; r[i:i+len(s)]+=s
    return r
def kukreme(d,o):
    t=T(d); f0=num(o.get('f'),78); e=np.clip(t/.09,0,1)*np.clip((d-t)/(d*.55),0,1)**1.2; f=f0*(1+.32*np.sin(np.pi*(t/d)**.7))*(1+.3*lp(ns(d),30)); ph=2*np.pi*np.cumsum(f)/SR; s=sum(np.sin(ph*h)/h**.7 for h in range(1,26)); s=s*(1+.37*np.sign(np.sin(2*np.pi*27*t+24*lp(ns(d),9))))*.5+lp(ns(d),2600)*1.3; k=f0/78; s=bp(s,260*k**.5,620*k**.5)*1.7+bp(s,850,1350)+lp(s,170)*1.1+bp(s,2000,3200)*.35; return np.tanh(s*1.5)*e
def vuus(d,o): return bp(ns(d),350,num(o.get('ust'),3200))*np.sin(np.pi*T(d)/d)**2.2
def darbe(d,o): t=T(.8); return np.sin(2*np.pi*(40+60*np.exp(-t*22))*t)*np.exp(-t*7)+bp(ns(.8),200,2200)*np.exp(-t*14)*.5
def patlama(d,o): d=max(d,1.6); t=T(d); return np.tanh((lp(ns(d),420)*3*np.exp(-t*2.6)+bp(ns(d),300,3500)*np.exp(-t*6)*.8+np.sin(2*np.pi*(34+50*np.exp(-t*9))*t)*np.exp(-t*3))*1.3)
def kayma(d,o): t=T(d); return bp(ns(d),500,4200)*np.exp(-t*3/d)*(1+.5*np.sin(2*np.pi*31*t))*.8
def cakil(d,o): 
    def u(): t=T(.05); return np.sin(2*np.pi*rg.uniform(900,2300)*t)*np.exp(-t*110)*rg.uniform(.2,.6)
    return tekrar(d,num(o.get('ara'),.09),u)*np.linspace(1,.2,int(d*SR))
def nefes(d,o):
    w=max(.5,num(o.get('hiz'),1.8)); t=T(d); p=(t*w)%1; return (bp(ns(d),350,1500)+.4*bp(ns(d),1800,3600))*np.where(p<.45,np.sin(np.pi*p/.45)**1.5*.6,np.sin(np.pi*np.clip((p-.5)/.45,0,1))**1.5)*.7*zarf(d,.1,.3)
def yagmur(d,o): 
    def u(): t=T(.03); return np.sin(2*np.pi*rg.uniform(1500,5000)*t)*np.exp(-t*260)*rg.uniform(.05,.35)
    return (hp(ns(d),1200)*.16+lp(ns(d),700)*.12+tekrar(d,.012,u,.9)*.5)*zarf(d,min(.8,d/3),min(.8,d/3))
def gok(d,o): d=max(d,2.5); t=T(d); return np.tanh(lp(ns(d),190)*5*np.exp(-t*1.1)*(1+.8*lp(ns(d),5)*12)+bp(ns(d),400,3000)*np.exp(-t*9)*.6)*.9
def ates(d,o):
    def u(): t=T(.02); return hp(ns(.02),1500)*np.exp(-t*300)*rg.uniform(.1,.9)
    return (lp(ns(d),420)*.5+tekrar(d,.07,u,.95)*.7)*zarf(d,min(.6,d/3),min(.6,d/3))
def dalga(d,o): t=T(d); return (bp(ns(d),200,1800)*(.25+.75*np.clip(np.sin(2*np.pi*t/num(o.get('ara'),6)-1),0,1)**1.5)+lp(ns(d),220)*.5)*zarf(d,min(1,d/3),min(1,d/3))
def dere(d,o): t=T(d); return (bp(ns(d),500,2600)*.35+sum(np.sin(2*np.pi*(f*t+2.2*np.cumsum(lp(ns(d),6))/SR*f*.8))*np.clip(lp(ns(d),4)*40,0,1) for f in(520,760,1100,1480))*.06)*zarf(d,min(.8,d/3),min(.8,d/3))
def motor(d,o): t=T(d); f0=num(o.get('f'),45); f1=num(o.get('f2'),f0); ph=2*np.pi*np.cumsum(np.linspace(f0,f1,len(t))*(1+.02*lp(ns(d),8)*20))/SR; return np.tanh((sum(np.sin(ph*h+h)/h**.8 for h in range(1,14))*.6+lp(ns(d),500)*.8*(.6+.4*np.sin(ph)))*.8)*zarf(d,.15,.25)*.8
def elektrik(d,o): t=T(d); f0=num(o.get('f'),300); f1=num(o.get('f2'),f0*2); ph=2*np.pi*np.cumsum(np.linspace(f0,f1,len(t)))/SR; return (np.sin(ph)+.4*np.sin(ph*2.01)+.2*np.sin(ph*5.02))*.35*zarf(d,.2,.3)
def metal(d,o): d=max(d,.8); t=T(d); f=num(o.get('f'),620); return sum(np.sin(2*np.pi*f*k*t)*np.exp(-t*(4+3*i))/(1+i) for i,k in enumerate((1,2.76,5.4,8.93)))*.6+bp(ns(d),1500,7000)*np.exp(-t*70)*.5
def tik(d,o): t=T(.05); return np.sin(2*np.pi*num(o.get('f'),2100)*t)*np.exp(-t*130)
def kapi(d,o): d=.5; t=T(d); return sup(120*np.exp(-t*12)+55)*np.exp(-t*12)+bp(ns(d),200,1800)*np.exp(-t*30)*.8
def kanat(d,o): t=T(d); w=num(o.get('hiz'),7); return bp(ns(d),250,1900)*np.clip(np.sin(2*np.pi*w*t),0,1)**2*zarf(d,.05,.15)
def sicrama(d,o): d=max(d,.7); t=T(d); return bp(ns(d),400,5000)*np.exp(-t*6)*.8+sup(300*np.exp(-t*9)+120)*np.exp(-t*10)*.4
def yukselen(d,o): t=T(d); return (sup(110+420*(t/d)**2)*.35+bp(ns(d),500,5000)*.5)*(t/d)**2.2
def ugultu(d,o): t=T(d); f=num(o.get('f'),42); return (np.sin(2*np.pi*f*t)+.6*np.sin(2*np.pi*f*1.503*t)+.3*np.sin(2*np.pi*f*2.01*t))*.4*(.8+.2*np.sin(2*np.pi*.3*t))*zarf(d,min(1.5,d/3),min(1,d/3))
def pop(d,o): t=T(.14); return np.sin(2*np.pi*(500*t+2600*t*t))*np.exp(-40*t)
def cizirti(d,o): return hp(ns(d),2500)*(rg.random(int(d*SR))>.93)*zarf(d,.02,.05)*.6
UR=dict(adim=(adim,.3),ayaksesi=(ayaksesi,.3),ruzgar=(ruzgar,4),yaprak=(yaprak,.4),kus=(kus,1),kalp=(kalp,.6),kukreme=(kukreme,1.5),vuus=(vuus,.5),darbe=(darbe,.8),patlama=(patlama,2),kayma=(kayma,.7),cakil=(cakil,1),nefes=(nefes,3),yagmur=(yagmur,5),gokgurultusu=(gok,3),ates=(ates,4),dalga=(dalga,6),dere=(dere,5),motor=(motor,3),elektrik=(elektrik,2),metal=(metal,1),tik=(tik,.05),kapi=(kapi,.5),kanat=(kanat,1),sicrama=(sicrama,.8),yukselen=(yukselen,1.5),ugultu=(ugultu,5),pop=(pop,.14),cizirti=(cizirti,.5))
sayi={}
for o in (D.get('efekt') or [])[:3000]:
    if not isinstance(o,dict): continue
    ad=o.get('tip')
    if ad not in UR: uyari.append('bilinmeyen efekt: '+str(ad)[:30]); continue
    fn,d0=UR[ad]; d=max(.03,min(SURE,num(o.get('sure'),d0))); t0=num(o.get('t')); 
    if t0>SURE or t0+d<0: continue
    if t0<0: t0=0.
    try: s=fn(d,o)
    except Exception as e: uyari.append(f'{ad}: {e}'[:120]); continue
    s=np.nan_to_num(s)*max(0,min(1.5,num(o.get('g'),.4))); i=int(t0*SR); s=s[:max(0,N-i)]; p0=max(0,min(1,num(o.get('p'),.5))); p=np.linspace(p0,max(0,min(1,num(o.get('p2'),p0))),len(s))
    F[i:i+len(s),0]+=s*np.cos(p*np.pi/2)*1.3; F[i:i+len(s),1]+=s*np.sin(p*np.pi/2)*1.3; sayi[ad]=sayi.get(ad,0)+1
ir=np.exp(-T(1.1)*5.2)*ns(1.1); ir=lp(ir,4500); ir/=np.sqrt((ir**2).sum()); W=np.stack([fftconvolve(F[:,k],ir)[:N] for k in(0,1)],1)
or_=D.get('oran') or {}; X=M/(np.abs(M).max()+1e-9)*.95*num(or_.get('muzik'),1)+(F+.16*W)*.8*num(or_.get('efekt'),1); X=np.tanh(X*1.15)
X*=np.clip((SURE-np.arange(N)/SR)/.8,0,1)[:,None]; X/=max(1e-6,np.abs(X).max()*1.05); wavfile.write(CIK,SR,(X*32767).astype(np.int16))
db=lambda x: round(float(20*np.log10(np.sqrt((x**2).mean())+1e-6)),1); pl=D.get('planlar') or [{'t0':0,'ad':''}]
print(f'nota {len(muz)}, çalgı: '+', '.join(kul)+' | efekt: '+', '.join(f'{k}×{v}' for k,v in sayi.items()))
for i,p in enumerate(pl):
    a=p['t0']; b=pl[i+1]['t0'] if i+1<len(pl) else SURE; s=X[int(a*SR):max(int(a*SR)+10,int(b*SR))]; print(f"  {a:6.2f} {db(s):6.1f} dB (müzik {db(M[int(a*SR):int(b*SR)+10]):.0f}, efekt {db(F[int(a*SR):int(b*SR)+10]):.0f})  {p.get('ad','')[:50]}")
for u in sorted(set(uyari))[:12]: print('UYARI:',u)
