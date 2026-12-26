from PIL import Image, ImageDraw
import numpy as np
def load(p): return np.asarray(Image.open(p).convert('RGBA')).astype(int).copy()
M=np.load('_work/arms_masks.npz')
body=load('_src/layers/Body.png'); apron=load('_src/layers/Apron.png')
comp=load('_src/composite.png')
def dilate(m,r):
    out=m.copy()
    for dy in range(-r,r+1):
        for dx in range(-r,r+1):
            if dx*dx+dy*dy<=r*r: out|=np.roll(np.roll(m,dy,0),dx,1)
    return out
def erode(m,r): return ~dilate(~m,r)
H,W=body.shape[:2]
out={}
for side,src,name in (('L',body,'Body'),('R',apron,'Apron')):
    m=M[side]
    arm=np.zeros_like(src); arm[m]=src[m]
    rest=src.copy(); rest[m]=0
    # 补绘：被袖子挡住的区域，用边界外侧本层像素的颜色向内扩散
    inner=dilate(m,3)
    known=(rest[...,3]>200)&~inner
    fillmask=inner.copy()
    filled=rest.copy()
    todo=fillmask&(filled[...,3]<=200)
    # 也把 fillmask 中原本属于袖子的像素重置
    filled[fillmask]=0; known=(filled[...,3]>200)
    it=0
    while todo.any() and it<200:
        it+=1
        newpix=[]
        ys,xs=np.nonzero(todo)
        for y,x in zip(ys,xs):
            vals=[]
            for dy in (-1,0,1):
                for dx in (-1,0,1):
                    ny,nx=y+dy,x+dx
                    if 0<=ny<H and 0<=nx<W and known[ny,nx]: vals.append(filled[ny,nx])
            if vals: newpix.append((y,x,np.median(np.array(vals),axis=0)))
        if not newpix: break
        for y,x,v in newpix:
            filled[y,x]=v; known[y,x]=True; todo[y,x]=False
    print(side,'iters',it,'remaining',todo.sum())
    out[side]=(arm,filled)
Image.fromarray(out['L'][0].astype(np.uint8),'RGBA').save('_work/Sleeve_L.png')
Image.fromarray(out['R'][0].astype(np.uint8),'RGBA').save('_work/Sleeve_R.png')
Image.fromarray(out['L'][1].astype(np.uint8),'RGBA').save('_work/Body_nosleeve.png')
Image.fromarray(out['R'][1].astype(np.uint8),'RGBA').save('_work/Apron_nosleeve.png')
# check: body/apron without sleeve on magenta
s=Image.new('RGB',(1000,660),(255,0,255))
for i,p in enumerate(['_work/Body_nosleeve.png','_work/Apron_nosleeve.png','_work/Sleeve_L.png','_work/Sleeve_R.png']):
    im=Image.open(p); b=Image.new('RGBA',im.size,(255,0,255,255)); b.alpha_composite(im)
    s.paste(b.crop((300,980,800,1310)).convert('RGB'),((i%2)*500,(i//2)*330))
# recomposite with sleeves in original order: sleeve drawn where body/apron were
order=["Tail","Hair_Back","Hair_Side_L","Hair_Side_R","Fin_L","Fin_R","Ribbon_L","Ribbon_R","Body","Apron","Skirt","Legs","Shoes","Arm_L","Arm_R","Hand_L","Hand_R","Face","Eyes","Ahoge"]
c=Image.new('RGBA',(W,H),(0,0,0,0))
for n in order:
    if n=='Body':
        c.alpha_composite(Image.open('_work/Body_nosleeve.png')); c.alpha_composite(Image.open('_work/Sleeve_L.png'))
    elif n=='Apron':
        c.alpha_composite(Image.open('_work/Apron_nosleeve.png')); c.alpha_composite(Image.open('_work/Sleeve_R.png'))
    elif n=='Fin_L': c.alpha_composite(Image.open('_work/Fin_L_clean.png'))
    else: c.alpha_composite(Image.open(f'_src/layers/{n}.png').convert('RGBA'))
o=Image.open('_src/composite.png').convert('RGBA')
d=np.abs(np.asarray(c).astype(int)-np.asarray(o).astype(int)).max(-1)
print('recomposite diff px', (d>8).sum(), 'max', d.max())
bg=Image.new('RGBA',c.size,(255,255,255,255)); bg.alpha_composite(c)
s2=Image.new('RGB',(1000,660),'white'); s2.paste(s,(0,0))
s.save('_work/arms_split_check.png')
bg.crop((300,980,800,1310)).save('_work/arms_recomp.png')
diff=Image.fromarray((np.clip(d*4,0,255)).astype(np.uint8)).crop((300,980,800,1310)); diff.save('_work/arms_diff.png')
