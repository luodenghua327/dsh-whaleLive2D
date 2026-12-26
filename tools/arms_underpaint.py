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
H,W=C.shape[:2]
lum=C[...,:3].max(-1)
holes=dilate(M['L'],4)|dilate(M['R'],4)
# 需要补的区域：袖子覆盖范围（含少量外扩）内，去掉袖子后仍透明或半透明的像素；再把与之相邻的洞一起纳入（袖子移开后露出的缝）
region=holes.copy()
transp=C[...,3]<250
# 把 holes 附近、与 holes 连通的透明区域纳入
cand=transp & dilate(holes,40)
# 连通扩展
for _ in range(60):
    grown=dilate(region,1)&cand
    if (grown&~region).sum()==0: break
    region|=grown
region|=holes&transp
src=(C[...,3]>=250)&~region&(lum>60)
# 最近邻：对每个 region 像素，找最近的 src 像素
sy,sx=np.nonzero(src)
ry,rx=np.nonzero(region)
# 限定 src 在区域附近以加速
near=dilate(region,60)
sel=near[sy,sx]
sy,sx=sy[sel],sx[sel]
print('region',len(ry),'src',len(sy))
best=np.full(len(ry),1e18); bi=np.zeros(len(ry),int)
for i in range(0,len(sy),400):
    dy=ry[:,None]-sy[None,i:i+400]; dx=rx[:,None]-sx[None,i:i+400]
    d=dy*dy+dx*dx
    j=d.argmin(1); dm=d[np.arange(len(ry)),j]
    upd=dm<best
    best[upd]=dm[upd]; bi[upd]=j[upd]+i
U=np.zeros_like(C)
U[ry,rx,:3]=C[sy[bi],sx[bi],:3]
U[ry,rx,3]=255
Image.fromarray(U.astype(np.uint8),'RGBA').save('_work/Arms_Underpaint.png')
bg=Image.new('RGBA',(W,H),(255,0,255,255)); bg.alpha_composite(Image.fromarray(U.astype(np.uint8),'RGBA'))
bg.crop((270,960,870,1340)).save('_work/dbg_under.png')
