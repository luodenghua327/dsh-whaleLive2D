from PIL import Image
import numpy as np
def load(n): return np.asarray(Image.open(f'_src/layers/{n}.png').convert('RGBA')).astype(int)
def flood(mask, seed):
    H,W=mask.shape; out=np.zeros_like(mask); st=[seed]; out[seed]=True
    while st:
        y,x=st.pop()
        for ny,nx in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
            if 0<=ny<H and 0<=nx<W and mask[ny,nx] and not out[ny,nx]:
                out[ny,nx]=True; st.append((ny,nx))
    return out
def dilate(m,r):
    out=m.copy()
    for dy in range(-r,r+1):
        for dx in range(-r,r+1):
            if dx*dx+dy*dy<=r*r: out|=np.roll(np.roll(m,dy,0),dx,1)
    return out
res={}
for side,layer,seed,roi in (('L','Body',(1170,370),(1080,1300,310,470)),('R','Apron',(1150,720),(1010,1300,640,790))):
    a=load(layer); lum=a[...,:3].max(-1)
    y0,y1,x0,x1=roi
    box=np.zeros(lum.shape,bool); box[y0:y1,x0:x1]=True
    light=(a[...,3]>128)&(lum>120)&box
    reg=flood(light, seed)
    ys,xs=np.nonzero(reg); print(side, layer, 'interior', reg.sum(), (xs.min(),ys.min(),xs.max(),ys.max()))
    # 加上外圈黑描边：膨胀 7px 内的暗像素，且属于本层
    dark=(a[...,3]>0)&(lum<=120)
    outline=dilate(reg,7)&dark
    full=dilate(reg|outline,1)&(a[...,3]>0)&dilate(reg|outline,1)
    full= (reg|outline)
    # 包含描边外侧的抗锯齿
    full=dilate(full,1)&(a[...,3]>0)&dilate(reg,8)
    ys,xs=np.nonzero(full); print(side,'full',full.sum(),(xs.min(),ys.min(),xs.max(),ys.max()))
    res[side]=(layer,full)
# 输出检查图
comp=Image.open('_src/composite.png').convert('RGBA')
base=Image.new('RGBA',comp.size,(255,0,255,255)); base.alpha_composite(comp)
arr=np.asarray(base).copy()
for side,(layer,full) in res.items():
    arr[full,:3]=[0,255,0] if side=='L' else [255,255,0]
Image.fromarray(arr).crop((300,980,800,1310)).save('_work/arms_mask.png')
np.savez('_work/arms_masks.npz', L=res['L'][1], R=res['R'][1])
