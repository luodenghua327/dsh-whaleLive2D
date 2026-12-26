# 由 v6 Face / Eyes 层派生表情部件：嘴型、眼型、腮红、附加符号。全部在 1152x2048 全画布坐标。
from PIL import Image, ImageDraw, ImageFilter
import numpy as np, os, json
OUT='_work/expr'; os.makedirs(OUT, exist_ok=True)
W,H=1152,2048; S=4
LINE=(14,10,12,255)
SKIN=(254,232,222,255)
TONGUE=(232,120,130,255)
MOUTH_IN=(92,28,40,255)
BLUSH=(246,150,150,255)
MX,MY=547,927   # 嘴中心

def new(): return Image.new('RGBA',(W*S,H*S),(0,0,0,0))
def done(im): return im.resize((W,H),Image.LANCZOS)
def P(pts): return [(x*S,y*S) for x,y in pts]

def stroke_curve(d, pts, width):
    d.line(P(pts), fill=LINE, width=int(width*S), joint='curve')
    r=width*S/2
    for x,y in (pts[0],pts[-1]):
        d.ellipse((x*S-r,y*S-r,x*S+r,y*S+r), fill=LINE)

def bezier(p0,p1,p2,n=40):
    out=[]
    for i in range(n+1):
        t=i/n; u=1-t
        out.append((u*u*p0[0]+2*u*t*p1[0]+t*t*p2[0], u*u*p0[1]+2*u*t*p1[1]+t*t*p2[1]))
    return out

mouths={}
mouths['omega']=Image.open('_work/Mouth_Omega.png').convert('RGBA')
# closed: 小横线
im=new(); d=ImageDraw.Draw(im); stroke_curve(d,[(MX-13,MY+1),(MX+13,MY+1)],7); mouths['closed']=done(im)
# smile: 上扬弧线
im=new(); d=ImageDraw.Draw(im); stroke_curve(d,bezier((MX-24,MY-7),(MX,MY+16),(MX+24,MY-7)),7); mouths['smile']=done(im)
# frown: 下弯弧线
im=new(); d=ImageDraw.Draw(im); stroke_curve(d,bezier((MX-16,MY+6),(MX,MY-8),(MX+16,MY+6)),7); mouths['frown']=done(im)
# wavy: 紧张波浪
im=new(); d=ImageDraw.Draw(im)
pts=bezier((MX-20,MY),(MX-10,MY-8),(MX,MY))+bezier((MX,MY),(MX+10,MY+8),(MX+20,MY))[1:]
stroke_curve(d,pts,6); mouths['wavy']=done(im)
# open small: 小圆口
im=new(); d=ImageDraw.Draw(im)
d.ellipse(((MX-11)*S,(MY-12)*S,(MX+11)*S,(MY+13)*S),fill=MOUTH_IN,outline=LINE,width=int(4*S))
d.chord(((MX-8)*S,(MY+1)*S,(MX+8)*S,(MY+12)*S),0,180,fill=TONGUE)
mouths['open_small']=done(im)
# open wide: 张大嘴
im=new(); d=ImageDraw.Draw(im)
d.ellipse(((MX-19)*S,(MY-15)*S,(MX+19)*S,(MY+22)*S),fill=MOUTH_IN,outline=LINE,width=int(4.5*S))
d.chord(((MX-14)*S,(MY+2)*S,(MX+14)*S,(MY+21)*S),0,180,fill=TONGUE)
mouths['open_wide']=done(im)
# grin: 开口笑（D 形）
im=new(); d=ImageDraw.Draw(im)
d.chord(((MX-22)*S,(MY-18)*S,(MX+22)*S,(MY+18)*S),0,180,fill=MOUTH_IN,outline=LINE,width=int(4.5*S))
d.chord(((MX-13)*S,(MY+3)*S,(MX+13)*S,(MY+18)*S),0,180,fill=TONGUE)
d.line(P([(MX-22,MY),(MX+22,MY)]),fill=LINE,width=int(4*S))
mouths['grin']=done(im)
# pout: 小撇嘴
im=new(); d=ImageDraw.Draw(im); stroke_curve(d,bezier((MX-9,MY+3),(MX,MY-6),(MX+11,MY+2)),7); mouths['pout']=done(im)
for k,v in mouths.items(): v.save(f'{OUT}/mouth_{k}.png')

# ---------- 眼睛 ----------
face=np.asarray(Image.open('_work/Face_Base.png').convert('RGBA')).astype(int)
eyes=np.asarray(Image.open('_src/layers/Eyes.png').convert('RGBA')).astype(int)
EYE={'L':(404,796,494,920),'R':(596,770,690,894)}  # viewer-left eye, viewer-right eye
def eye_masks(side):
    x0,y0,x1,y1=EYE[side]
    reg=np.zeros((H,W),bool); reg[y0:y1,x0:x1]=True
    iris=(eyes[...,3]>40)&reg
    white=(face[...,3]>200)&(face[...,:3].min(-1)>215)&reg
    dark=(face[...,3]>100)&(face[...,:3].max(-1)<110)&reg
    return iris, white, dark
def dilate(m,r):
    out=m.copy()
    for dy in range(-r,r+1):
        for dx in range(-r,r+1):
            if dx*dx+dy*dy<=r*r: out|=np.roll(np.roll(m,dy,0),dx,1)
    return out

ELLIPSE={'L':(448,861,49,64),'R':(645,833,52,64)}  # cx, cy, rx, ry：眼睛外轮廓（含黑边）
comp=np.asarray(Image.open('_src/composite.png').convert('RGBA')).astype(int)
def skinlike(px):
    r,g,b,a=px
    return a>200 and r>225 and 190<g<248 and 180<b<245 and r>=g>=b-6
def cover_layer(sides, extra_dark=True):
    """皮肤覆盖层：用平滑椭圆盖住整只眼睛，颜色取眼睛外侧紧邻的肤色，只画在皮肤/眼睛像素上"""
    img=Image.new('RGBA',(W*S,H*S),(0,0,0,0)); d=ImageDraw.Draw(img)
    yy,xx=np.mgrid[0:H,0:W]
    for s in sides:
        cx,cy,rx,ry=ELLIPSE[s]
        # 采样椭圆外侧一圈的肤色
        ring=((xx-cx)/(rx+9))**2+((yy-cy)/(ry+9))**2
        ring2=((xx-cx)/(rx+3))**2+((yy-cy)/(ry+3))**2
        sel=(ring<1)&(ring2>=1)
        cols=[tuple(comp[y,x,:3]) for y,x in zip(*np.nonzero(sel)) if skinlike(comp[y,x])]
        col=tuple(int(v) for v in np.median(np.array(cols),axis=0)) if cols else SKIN[:3]
        print('skin',s,col,len(cols))
        d.ellipse(((cx-rx)*S,(cy-ry)*S,(cx+rx)*S,(cy+ry)*S), fill=col+(255,))
    out=done(img)
    arr=np.asarray(out).copy()
    # 只保留落在脸部皮肤可见处：合成图里是肤色/眼睛的像素；防止盖到前面的头发
    allow=np.zeros((H,W),bool)
    for s in sides:
        cx,cy,rx,ry=ELLIPSE[s]
        e=((xx-cx)/(rx+2))**2+((yy-cy)/(ry+2))**2<1
        allow|=e
    arr[~allow]=0
    return Image.fromarray(arr,'RGBA'), allow

def lash_curve(d, pts, width=7):
    stroke_curve(d, pts, width)

eye_sets={}
def make_eye(name, sides, draw_fn, lashes=True):
    cov,_=cover_layer(sides)
    im=new(); d=ImageDraw.Draw(im)
    draw_fn(d)
    top=done(im)
    out=cov.copy(); out.alpha_composite(top)
    out.save(f'{OUT}/eyes_{name}.png')
    eye_sets[name]=sides

def closed_shape(d, s, happy=False):
    x0,y0,x1,y1=EYE[s]; cx=(x0+x1)/2; cy=(y0+y1)/2+6
    if happy:  # ^ ^
        lash_curve(d, bezier((cx-30,cy+10),(cx,cy-22),(cx+30,cy+10)), 8)
    else:      # 向下弯的闭眼线
        lash_curve(d, bezier((cx-32,cy+4),(cx,cy-12),(cx+32,cy+4)), 8)
        # 睫毛
        for sx in (-1,1):
            d.line(P([(cx+sx*30,cy+1),(cx+sx*40,cy-7)]),fill=LINE,width=int(5*S))

make_eye('closed',['L','R'],lambda d:[closed_shape(d,s) for s in ('L','R')])
make_eye('happy',['L','R'],lambda d:[closed_shape(d,s,True) for s in ('L','R')])
make_eye('wink_l',['L'],lambda d:closed_shape(d,'L'))
make_eye('wink_r',['R'],lambda d:closed_shape(d,'R'))

def sleepy(d):
    # 在原眼上盖上半部分：用皮肤盖上眼睑以下到中线，画一条平直上眼睑
    pass

# sleepy: 半闭眼 —— 只盖住眼睛上半部
def half_cover(sides, frac=0.5, slant=None):
    covimg,cov=cover_layer(sides)
    arr=np.asarray(covimg).copy()
    keep=np.zeros((H,W),bool)
    lines={}
    for s in sides:
        x0,y0,x1,y1=EYE[s]
        yc=y0+(y1-y0)*frac
        for x in range(x0-4,x1+5):
            yy=yc
            if slant: yy=yc+slant*(x-(x0+x1)/2)/((x1-x0)/2)*10
            keep[y0-4:int(yy),x]=True
        lines[s]=(x0,x1,yc)
    a=arr[...,3]>0
    arr[~(a&keep)]=0
    return Image.fromarray(arr,'RGBA'), lines

def make_half(name, frac, slant=0, brow=None):
    img,lines=half_cover(['L','R'],frac,slant)
    im=new(); d=ImageDraw.Draw(im)
    for s,(x0,x1,yc) in lines.items():
        pts=[]
        for x in np.linspace(x0-2,x1+2,30):
            yy=yc+(slant*(x-(x0+x1)/2)/((x1-x0)/2)*10 if slant else 0)
            pts.append((x,yy))
        lash_curve(d,[tuple(p) for p in pts],8)
    img.alpha_composite(done(im)); img.save(f'{OUT}/eyes_{name}.png'); eye_sets[name]=['L','R']
make_half('sleepy',0.55)
make_half('angry',0.38,slant=-1.0)   # 内侧（靠鼻）压低
make_half('sad',0.40,slant=+1.0)

# surprised: 缩小虹膜？用原眼即可，另加高光 —— 直接不覆盖

# ---------- 腮红 ----------
def blush(alpha=150, extra=False):
    im=new(); d=ImageDraw.Draw(im, 'RGBA')
    for cx,cy in ((452,905),(672,888)):
        d.ellipse(((cx-30)*S,(cy-14)*S,(cx+30)*S,(cy+14)*S), fill=BLUSH[:3]+(alpha,))
        if extra:
            for k in (-16,0,16):
                d.line(P([(cx+k-5,cy+8),(cx+k+5,cy-8)]),fill=(220,80,90,220),width=int(3*S))
    out=done(im).filter(ImageFilter.GaussianBlur(3 if not extra else 1))
    return out
blush(120).save(f'{OUT}/blush_soft.png')
blush(170,True).save(f'{OUT}/blush_strong.png')

# ---------- 附加符号 ----------
im=new(); d=ImageDraw.Draw(im)
# 汗滴 右上
cx,cy=716,760
d.polygon(P([(cx,cy-22),(cx-12,cy+4),(cx+12,cy+4)]),fill=(120,190,240,255))
d.ellipse(((cx-12)*S,(cy-6)*S,(cx+12)*S,(cy+18)*S),fill=(120,190,240,255),outline=(30,70,120,255),width=int(3*S))
d.polygon(P([(cx,cy-24),(cx-13,cy+3),(cx+13,cy+3)]),fill=(120,190,240,255))
done(im).save(f'{OUT}/fx_sweat.png')
im=new(); d=ImageDraw.Draw(im)
# 怒气符号（井字变形）左上
cx,cy=392,760; R=(220,50,60,255)
for ox,oy in ((0,0),):
    for k in (-7,7):
        d.line(P([(cx-18,cy+k),(cx+18,cy+k)]),fill=R,width=int(5*S))
        d.line(P([(cx+k,cy-18),(cx+k,cy+18)]),fill=R,width=int(5*S))
done(im).save(f'{OUT}/fx_anger.png')
im=new(); d=ImageDraw.Draw(im)
# 泪滴
for cx,cy in ((420,905),(676,880)):
    d.ellipse(((cx-7)*S,(cy-4)*S,(cx+7)*S,(cy+14)*S),fill=(130,200,245,230))
    d.polygon(P([(cx,cy-14),(cx-6,cy),(cx+6,cy)]),fill=(130,200,245,230))
done(im).save(f'{OUT}/fx_tear.png')
json.dump({'mouths':sorted(mouths),'eyes':sorted(eye_sets)},open(f'{OUT}/parts.json','w'),indent=1)
print('ok', sorted(mouths), sorted(eye_sets))
