from PIL import Image, ImageFilter
import numpy as np
face=np.asarray(Image.open('_src/layers/Face.png').convert('RGBA')).astype(np.float32)
H,W=face.shape[:2]
box=(512,912,580,942)  # x0,y0,x1,y1 mouth search box
x0,y0,x1,y1=box
rgb=face[...,:3]; lum=rgb.max(-1)
skin=np.array([254.3,231.9,222.3])
# candidate: inside box, darker than skin, not transparent
cand=np.zeros((H,W),bool)
sub=lum[y0:y1,x0:x1]
cand[y0:y1,x0:x1]=(sub<200)&(face[y0:y1,x0:x1,3]>0)
# keep components touching the dark core
core=np.zeros((H,W),bool); core[y0:y1,x0:x1]=sub<90
# flood from core within cand
mask=core.copy(); st=list(zip(*np.nonzero(core)))
while st:
    y,x=st.pop()
    for dy in (-1,0,1):
        for dx in (-1,0,1):
            ny,nx=y+dy,x+dx
            if cand[ny,nx] and not mask[ny,nx]:
                mask[ny,nx]=True; st.append((ny,nx))
ys,xs=np.nonzero(mask); print('mouth mask bbox',xs.min(),ys.min(),xs.max(),ys.max(),mask.sum())
# dilate 1px for antialias fringe
dil=mask.copy()
for dy in (-1,0,1):
    for dx in (-1,0,1):
        dil|=np.roll(np.roll(mask,dy,0),dx,1)
dil[:y0-2]=False; dil[y1+2:]=False; dil[:, :x0-2]=False; dil[:, x1+2:]=False
# mouth layer: original pixels where mask, alpha scaled by darkness coverage
mouth=np.zeros_like(face)
# alpha of mouth = how much the pixel differs from skin toward line color
diff=np.clip((skin.max()-lum)/(skin.max()-10),0,1)
mouth[dil,:3]=face[dil,:3]
mouth[dil,3]=face[dil,3]*np.clip(diff[dil]*1.15,0,1)
# but keep original colors; where pixel is skin-ish alpha ~0
# face base: fill mouth area with skin; for fringe pixels blend
base=face.copy()
fill=dil
base[fill,:3]=skin
# smooth fill slightly by averaging neighbours outside mask (simple)
Image.fromarray(mouth.astype(np.uint8),'RGBA').save('_work/Mouth_Omega.png')
Image.fromarray(base.astype(np.uint8),'RGBA').save('_work/Face_Base.png')
