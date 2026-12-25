"""Train a compact grade classifier. Supply a private manifest; never commit inputs."""
import argparse,json
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import LeaveOneGroupOut

KEYS=["turf","dirt","sprint","mile","medium","long","front","pace","late","end"]
CENTERS=[(x,y) for y,count in [(0.124,2),(0.184,4),(0.244,4)] for x in [.366,.554,.743,.932][:count]]

def locate(a):
 h,w,_=a.shape
 r,g,b=a.transpose(2,0,1).astype(int)
 green=(g>130)&(g>r+25)&(g>b+60)
 ys=np.flatnonzero((green[:,::4].sum(axis=1)*4>=w*.60)&(np.arange(h)>=int(h*.18))&(np.arange(h)<h*.58))
 groups=np.split(ys,np.where(np.diff(ys)>1)[0]+1)
 for group in groups:
  if not len(group):continue
  top,bottom=int(group[0]),int(group[-1])+1
  if not w*.018<=bottom-top<=w*.065:continue
  xs=np.flatnonzero(green[(top+bottom)//2])
  width=int(xs[-1]-xs[0])
  if width>=w*.72 and bottom+width*.085<h:return int(xs[0]),bottom,width
 return None

def crop(a, bounds, center):
 l,b,w=bounds
 x,y=center
 # nearest neighbor sampling identical to browser inference
 xs=np.floor(l+w*(x-.018+(.036*(np.arange(15)+.5)/15))).astype(int)
 ys=np.floor(b+w*(y-.021+(.042*(np.arange(15)+.5)/15))).astype(int)
 if xs.min()<0 or ys.min()<0 or xs.max()>=a.shape[1] or ys.max()>=a.shape[0]:return None
 return a[np.ix_(ys,xs)]

def features(c):
 c=c.astype(float)/255
 # 5x5 spatial mean RGB; chroma histogram captures the distinct class colors
 result=c.reshape(5,3,5,3,3).mean(axis=(1,3)).ravel()
 dark=(c.min(axis=2)<.84)
 if dark.sum()<8:return None
 # threshold on nonwhite, compute color means and quantiles; no source pixels exported
 return np.r_[result,c[dark].mean(axis=0),np.quantile(c[dark],[.25,.5,.75],axis=0).ravel(),dark.mean()]

def main():
 p=argparse.ArgumentParser();p.add_argument("manifest");p.add_argument("output");p.add_argument("--audit-dir");args=p.parse_args()
 data=json.loads(Path(args.manifest).read_text())
 X,Y,groups=[],[],[];audit=[];skips=0
 for entry in data:
  apt=entry['labels']['aptitudes'];y={**apt['surface'],**apt['distance'],**apt['strategy']}
  for name in entry['images']:
   a=np.asarray(Image.open(name).convert('RGB'));bounds=locate(a)
   if not bounds:skips+=1;continue
   for key,center in zip(KEYS,CENTERS):
    c=crop(a,bounds,center);f=features(c) if c is not None else None
    if f is None:continue
    X.append(f);Y.append(y[key]);groups.append(entry['groupKey']);audit.append((c,y[key],entry['id'],key))
 X=np.array(X);Y=np.array(Y);groups=np.array(groups)
 if args.audit_dir:
  d=Path(args.audit_dir);d.mkdir(parents=True,exist_ok=True)
  for label in sorted(set(Y)):
   rows=[r for r in audit if r[1]==label];sheet=Image.new('RGB',(10*57,((len(rows)+9)//10)*75),'white');draw=ImageDraw.Draw(sheet)
   for i,(c,_,id,key) in enumerate(rows):
    x=(i%10)*57;y=(i//10)*75;sheet.paste(Image.fromarray(c).resize((45,45),Image.Resampling.NEAREST),(x,y));draw.text((x,y+45),id[3:]+' '+key[:3],fill='black')
   sheet.save(d/f'{label}.png')
 pred=[];truth=[];conf=[];dist=[]
 for tr,va in LeaveOneGroupOut().split(X,Y,groups):
  m=LogisticRegression(C=30,max_iter=2000).fit(X[tr],Y[tr])
  prob=m.predict_proba(X[va]);top=np.argmax(prob,axis=1)
  pred.extend(m.classes_[top]);truth.extend(Y[va]);conf.extend(prob.max(axis=1))
  centroids=np.array([X[tr][Y[tr]==label].mean(axis=0) for label in m.classes_]);dist.extend(np.sqrt(np.mean((X[va]-centroids[top])**2,axis=1)))
 pred=np.array(pred);truth=np.array(truth);conf=np.array(conf);dist=np.array(dist)
 model=LogisticRegression(C=30,max_iter=2000).fit(X,Y)
 threshold=.80;max_distance=.09
 accepted=(conf>=threshold)&(dist<=max_distance)
 print('groups',len(set(groups)),'crops',len(Y),'no-band images',skips)
 for label in sorted(set(Y)):
  mask=truth==label;print(label,'n',int(mask.sum()),'correct',int((mask&(pred==truth)&accepted).sum()),'abstain',int((mask&(~accepted)).sum()),'wrong',int((mask&(pred!=truth)&accepted).sum()))
 print('all threshold',threshold,'correct',int(((pred==truth)&accepted).sum()),'abstain',int((~accepted).sum()),'wrong',int(((pred!=truth)&accepted).sum()))
 Path(args.output).write_text(json.dumps(dict(classes=model.classes_.tolist(),weights=model.coef_.round(6).tolist(),bias=model.intercept_.round(6).tolist(),threshold=threshold,centroids=[X[Y==label].mean(axis=0).round(6).tolist() for label in model.classes_],maxDistance=max_distance),separators=(',',':'))+'\n')
if __name__=='__main__':main()
