from PIL import Image
import numpy as np, json, os
from collections import deque
def cutout(path):
    im=Image.open(path).convert('RGB'); a=np.asarray(im).astype(int)
    H,W=a.shape[:2]
    mn=a.min(-1); mx=a.max(-1)
    bgcand=(mn>225)&((mx-mn)<18)
    bg=np.zeros((H,W),bool)
    dq=deque()
    for x in range(W):
        for y in (0,H-1):
            if bgcand[y,x] and not bg[y,x]: bg[y,x]=True; dq.append((y,x))
    for y in range(H):
        for x in (0,W-1):
            if bgcand[y,x] and not bg[y,x]: bg[y,x]=True; dq.append((y,x))
    while dq:
        y,x=dq.popleft()
        for ny,nx in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
            if 0<=ny<H and 0<=nx<W and bgcand[ny,nx] and not bg[ny,nx]:
                bg[ny,nx]=True; dq.append((ny,nx))
    alpha=np.where(bg,0,255).astype(np.uint8)
    # 边缘柔化：与背景相邻的像素按亮度给部分透明
    rgba=np.dstack([a.astype(np.uint8),alpha])
    return Image.fromarray(rgba,'RGBA')
views={
 'angle_look_up':'_gen/angle_look_up_v4.jpg',
 'angle_look_down':'_gen/angle_look_down.png',
 'angle_turn_left_face_viewer':'_gen/angle_turn_left_face_viewer.png',
 'angle_turn_right_face_viewer':'_gen/angle_turn_right_face_viewer.png',
 'turn_three_quarter_left':'_gen/turn_three_quarter_left.png',
 'turn_three_quarter_right':'_gen/turn_three_quarter_right.png',
 'turn_side_left':'_gen/turn_side_left.png',
 'turn_side_right':'_gen/turn_side_right.png',
 'turn_back_three_quarter':'_gen/turn_back_three_quarter.png',
 'turn_back':'_gen/turn_back.png',
}
os.makedirs('_work/views',exist_ok=True)
front=Image.open('_src/composite.png').convert('RGBA')
fb=front.getbbox(); print('front bbox',fb, front.size)
FH=fb[3]-fb[1]
info={}
tiles=[]
for name,p in views.items():
    c=cutout(p); bb=c.getbbox()
    c=c.crop(bb)
    s=FH/c.height
    nw,nh=round(c.width*s),round(c.height*s)
    c=c.resize((nw,nh),Image.LANCZOS)
    canvas=Image.new('RGBA',front.size,(0,0,0,0))
    cx=(fb[0]+fb[2])//2
    canvas.alpha_composite(c,(cx-nw//2, fb[3]-nh))
    canvas.save(f'_work/views/{name}.png')
    info[name]={'source':p,'src_bbox':bb,'scale':s}
    bg=Image.new('RGBA',canvas.size,(255,0,255,255)); bg.alpha_composite(canvas)
    tiles.append(bg.convert('RGB').crop((100,350,1050,1800)).resize((238,363)))
sheet=Image.new('RGB',(238*5,363*2))
for i,t in enumerate(tiles): sheet.paste(t,((i%5)*238,(i//5)*363))
sheet.save('_work/views_sheet.png')
json.dump(info,open('_work/views/info.json','w'),indent=1)
