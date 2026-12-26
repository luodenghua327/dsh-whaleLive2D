from PIL import Image
import numpy as np
M=np.load('_work/arms_masks.npz')
def dilate(m,r):
    out=m.copy()
    for dy in range(-r,r+1):
        for dx in range(-r,r+1):
            if dx*dx+dy*dy<=r*r: out|=np.roll(np.roll(m,dy,0),dx,1)
    return out
C=np.asarray(Image.open('_work/nosleeve_comp.png').convert('RGBA')).astype(int)
U0=np.asarray(Image.open('_work/Arms_Underpaint.png').convert('RGBA')).astype(int)
region=U0[...,3]>0
H,W=C.shape[:2]
R_,G,B_=C[...,0],C[...,1],C[...,2]
op=C[...,3]>=250
lum=C[...,:3].max(-1)
cls={}
cls['hair']=op&(B_-R_>45)&(B_>120)&(lum>90)
cls['skin']=op&(R_>200)&(R_-B_>18)&(G>150)
cls['white']=op&(lum>205)&(R_-B_<=18)&(B_-R_<=18)&(np.abs(R_-G)<25)
cls['navy']=op&(lum<=110)&(lum>40)&(B_>=R_)
for k,v in cls.items(): print(k,v.sum())
xs_grid=np.arange(W)[None,:]
near=dilate(region,50)
ry,rx=np.nonzero(region)
def dist_to(mask):
    sy,sx=np.nonzero(mask&near)
    best=np.full(len(ry),1e18)
    for i in range(0,len(sy),400):
        dy=ry[:,None]-sy[None,i:i+400]; dx=rx[:,None]-sx[None,i:i+400]
        d=(dy*dy+dx*dx).min(1)
        best=np.minimum(best,d)
    return np.sqrt(best), (sy,sx)
D={}; S={}
for k,v in cls.items():
    D[k],S[k]=dist_to(v)
    print(k,'sources',len(S[k][0]))
names=list(cls)
Dm=np.stack([D[k] for k in names],1)
lab=Dm.argmin(1)
U=np.zeros_like(C)
for li,k in enumerate(names):
    sel=lab==li
    if not sel.any(): continue
    # 该类别的代表色：取该类别源像素的中位色（分左右）
    for side,cond in (('L',rx<560),('R',rx>=560)):
        s=sel&cond
        if not s.any(): continue
        sy,sx=S[k]
        ss=(sx<560) if side=='L' else (sx>=560)
        if ss.sum()==0: ss=np.ones_like(ss)
        col=np.median(C[sy[ss],sx[ss],:3],axis=0)
        U[ry[s],rx[s],:3]=col
        print(k,side,int(s.sum()),col)
U[region,3]=255
Image.fromarray(U.astype(np.uint8),'RGBA').save('_work/Arms_Underpaint2.png')
bg=Image.new('RGBA',(W,H),(255,0,255,255)); bg.alpha_composite(Image.fromarray(U.astype(np.uint8),'RGBA'))
bg.crop((270,960,870,1340)).save('_work/dbg_under2.png')
