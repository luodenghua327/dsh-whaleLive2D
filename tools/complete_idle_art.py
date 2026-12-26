"""补画正面待机时会露出的部位。只读取 assets/layers，输出派生图到 assets/idle。
运行时无需 Python。默认仅报告范围，显式指定 --write 才会写图。
每条曲线在角色原图的 1152 × 2048 坐标系中绘制。
"""
from pathlib import Path
import argparse
import json
import re
import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'assets'
SIZE = (1152, 2048)
INK = '#0c0a11'
DARK = '#0a0911'
NAVY = '#1d2949'
MILK = '#fffdfb'
HAIR = '#314878'
DEEP = '#18274b'
ICE = '#6d9ecf'
AA = 4


def raw(name):
    with Image.open(ASSETS / 'layers' / (name + '.png')) as im:
        return im.convert('RGBA')


def composite(*parts):
    result = Image.new('RGBA', SIZE)
    for part in parts:
        result.alpha_composite(raw(part) if isinstance(part, str) else part)
    return result


def points(text):
    """M、L、Q、C 路径，使用递增的弧长采样，描边端点取圆角。"""
    data = iter(re.findall(r'[MLQCZ]|-?[0-9]+(?:\.[0-9]+)?', text))
    def pair():
        return complex(float(next(data)), float(next(data)))
    pts = []
    for cmd in data:
        if cmd == 'Z':
            pts.append(pts[0])
        elif cmd in ('L', 'M'):
            pts.append(pair())
        else:
            a, b = pts[-1], pair()
            c = pair()
            d = pair() if cmd == 'C' else c
            n = max(8, int((abs(b-a) + abs(c-b) + abs(d-c)) / 2))
            for i in range(1, n+1):
                u, v = i/n, 1-i/n
                q = (v*v*a + 2*u*v*b + u*u*c) if cmd == 'Q' else (
                    v**3*a + 3*u*v*v*b + 3*u*u*v*c + u**3*d)
                pts.append(q)
    return pts


class Paint:
    """每次只对一个局部区域做四倍采样，保留原画的纹理和抗锯齿。"""
    def __init__(self, bounds):
        self.box = bounds
        x, y, x2, y2 = bounds
        self.org = complex(x, y)
        self.wh = (x2-x, y2-y)
        self.scaled = (self.wh[0]*AA, self.wh[1]*AA)
        self.img = Image.new('RGBA', self.wh)

    def mask(self, path, stroke=None, soft=0):
        pts = [(round((p-self.org).real*AA), round((p-self.org).imag*AA)) for p in points(path)]
        m = Image.new('L', self.scaled)
        d = ImageDraw.Draw(m)
        if stroke is None:
            d.polygon(pts, fill=255)
        else:
            w = max(1,round(stroke*AA))
            d.line(pts, fill=255, width=w, joint='curve')
            for a,b in (pts[0],pts[-1]):
                r=w/2
                d.ellipse((a-r,b-r,a+r,b+r),fill=255)
        m = m.resize(self.wh, Image.Resampling.LANCZOS)
        if soft:
            m = m.filter(ImageFilter.GaussianBlur(soft))
        return m

    def fill(self, path, color, edge=None, width=7, soft=0):
        layer = Image.new('RGBA', self.wh, color)
        layer.putalpha(ImageChops.multiply(layer.getchannel('A'), self.mask(path, soft=soft)))
        self.img.alpha_composite(layer)
        if edge:
            self.line(path, edge, width)
        return self

    def line(self, path, color=INK, width=7):
        layer = Image.new('RGBA', self.wh, color)
        layer.putalpha(ImageChops.multiply(layer.getchannel('A'), self.mask(path, stroke=width)))
        self.img.alpha_composite(layer)
        return self

    def outline(self, edge, color=INK, width=8):
        self.img.putalpha(ImageChops.multiply(self.img.getchannel('A'),self.mask(edge)))
        self.line(edge,color,width)
        return self

    def patch(self, original, area=None, soft=0):
        src = raw(original) if isinstance(original, str) else original
        src = src.crop(self.box)
        if area is not None:
            src.putalpha(ImageChops.multiply(src.getchannel('A'), self.mask(area,soft=soft)))
        self.img.alpha_composite(src)
        return self

    def finish(self, area=None, paper=False):
        if area:
            self.img.putalpha(ImageChops.multiply(self.img.getchannel('A'),self.mask(area)))
        if paper:
            # 在补绘的平涂上保留轻微的纸纹，固定随机种子以便重复生成。
            m = np.array(self.img)
            rng = np.random.default_rng(self.box)
            noise = rng.normal(0, .85, size=m.shape[:2])
            m[:,:,:3] = np.clip(np.rint(m[:,:,:3].astype(float) + noise[:,:,None]),0,255)
            m[m[:,:,3] == 0] = 0
            self.img = Image.fromarray(m)
        out = Image.new('RGBA', SIZE)
        out.paste(self.img,self.box[:2])
        return out


def bodice():
    # 肩线向颈后延伸，填入原来属于手、袖子和领结的透明区域。
    p = Paint((360,915,750,1290))
    p.fill('M510 929 L582 930 L588 1002 L550 1053 L508 1000 Z','#efb8ae',INK,7)
    p.fill('M516 959 L577 950 L584 989 L549 1008 L517 995 Z','#d89491')
    p.fill('M415 1005 Q450 974 497 985 L550 1003 L598 979 Q658 974 686 1017 '
           'L651 1166 L642 1247 L426 1244 L413 1131 Z','#f8f7f9',INK,8)
    p.fill('M428 1121 L440 1002 L500 990 L546 1017 L630 986 L658 1013 L636 1119 '
           'L548 1155 Z',MILK)
    p.fill('M491 991 L518 997 L548 1028 L550 1069 L540 1126 L532 1121 L538 1067 Z','#dedfe5')
    p.fill('M551 1024 L597 984 L626 999 L575 1060 L554 1118 Z','#ededf0')
    p.fill('M488 975 Q521 982 549 1002 L526 1040 Q500 1024 488 975 Z','#edecf0',INK,6)
    p.fill('M549 1002 Q579 980 608 973 Q598 1014 571 1035 Z','#e7e7ec',INK,6)
    # 复原两条背带，保留上方荷叶边和胸前原扣子。
    p.fill('M453 991 Q462 985 482 989 L451 1091 L426 1099 Z','#182443',INK,8)
    p.fill('M626 985 L649 988 L667 1108 L636 1093 Z','#1b2744',INK,8)
    p.fill('M461 997 L472 990 L445 1068 L437 1065 Z','#293862')
    p.fill('M634 993 L640 994 L654 1060 L647 1056 Z','#2d3d68')
    p.fill('M476 1001 C450 971 430 988 432 1025 Q424 1043 433 1061 L455 1049 Z',
           '#f9f8fa',INK,6)
    p.fill('M436 995 Q434 1016 439 1021 Q451 1022 458 1036 L471 1002 Q444 984 436 995 Z','#dedee5')
    p.fill('M469 998 L482 993 L458 1073 L438 1074 Q447 1033 469 998 Z','#192444',INK,6)
    p.fill('M457 1029 L464 1018 L451 1058 L443 1063 Z','#26365f')
    p.fill('M643 993 Q687 964 678 993 Q675 1004 683 1017 Q689 1041 670 1056 L649 1045 Z',
           '#f9f8fa',INK,6)
    p.fill('M650 1002 L675 986 Q670 1008 682 1017 L652 1026 Z','#dddde4')
    p.fill('M405 1041 L541 1124 L671 1053 L665 1164 L678 1240 Q554 1281 406 1234 Z',
           '#1e2b4b',INK,8)
    p.fill('M412 1067 L472 1113 Q451 1173 458 1229 L416 1227 Z','#111a33')
    p.fill('M618 1103 L667 1060 L661 1225 L632 1235 Q630 1167 618 1103 Z','#131c36')
    p.line('M410 1048 L541 1129 L663 1063',INK,14)
    p.line('M410 1048 L541 1129 L663 1063','#e1b676',6)
    p.fill('M514 977 Q544 992 581 977 L576 990 Q554 994 550 1004 Q547 993 516 992 Z','#e5a49e')
    p.line('M511 991 Q547 994 550 1006 Q555 993 589 986',INK,4.4)
    # 只截回四颗完整纽扣，避免袖子外圈和第二条金线粘在衣身上。
    for x,y in ((499,1141),(588,1144),(498,1193),(588,1196)):
        p.patch('Body_nosleeve',f'M{x-13} {y-14} L{x+13} {y-14} L{x+13} {y+14} L{x-13} {y+14} Z',1.7)
    return p.finish(paper=True)


def bow():
    # 把被右手带走的领结碎片拼回来，补齐被掌心压住的边和折面。
    p = Paint((461,988,641,1130))
    p.fill('M530 1032 Q496 1048 488 1074 L527 1098 L549 1044 Z','#1c1b22',INK,7)
    p.fill('M549 1041 L560 1098 L607 1077 Q606 1045 567 1029 Z','#202027',INK,7)
    p.fill('M543 1035 L524 1066 L530 1068 L548 1040 Z','#100f15')
    p.fill('M557 1033 L578 1065 L584 1061 L563 1032 Z','#0f0e14')
    p.fill('M545 1023 Q521 1007 486 1021 Q486 1044 497 1067 L542 1045 Z','#23222a',INK,7)
    p.fill('M555 1023 Q598 1006 617 1021 Q620 1033 608 1063 L558 1044 Z','#1d1d24',INK,7)
    original = composite('Body_nosleeve','Arm_L','Hand_R')
    # 仅取布料与胸针内部。左侧背带和右侧手掌不应跟随领结摆动。
    p.patch(original,'M490 1025 Q520 1011 538 1025 L558 1020 Q592 1012 611 1024 '
            'L606 1048 L598 1058 L593 1075 L564 1090 L552 1053 L534 1061 '
            'L524 1091 L493 1073 L502 1060 Z',1.2)
    p.fill('M573 1052 L598 1062 L598 1074 L585 1080 Z','#1d1c23')
    p.fill('M489 1073 L508 1055 L498 1077 Z','#201f26')
    p.line('M497 1065 Q512 1056 532 1044',INK,6)
    p.line('M572 1044 Q589 1051 608 1064',INK,6)
    jewel=('M549 1009 C568 1009 574 1051 555 1060 Q550 1070 544 1061 '
           'C523 1050 529 1011 549 1009 Z')
    p.fill(jewel,'#d2a361',INK,6)
    p.patch(original,'M534 1018 L543 1012 L550 1009 L558 1011 L568 1021 L569 1049 '
            'L555 1061 L550 1066 L542 1061 L530 1053 L529 1030 Z')
    return p.finish()


def palms(side):
    # 手掌顶端的深蓝和领结黑片并非手的一部分。闭合轮廓后贴回内部肤色。
    p=Paint((380,1012,710,1160))
    if side=='L':
        edge=('M445 1049 C421 1048 406 1070 406 1096 C406 1120 424 1138 446 1138 '
              'C471 1138 486 1117 486 1091 C486 1068 471 1049 445 1049 Z')
        inside='M445 1052 C417 1052 409 1070 410 1095 C407 1117 428 1134 446 1134 C489 1134 502 1052 445 1052 Z'
    else:
        edge=('M640 1046 C619 1046 599 1066 598 1093 C597 1119 614 1136 636 1136 '
              'C660 1136 678 1115 679 1090 C681 1065 666 1046 640 1046 Z')
        inside='M640 1049 C620 1049 602 1069 602 1094 C602 1149 673 1145 676 1090 C676 1068 664 1049 640 1049 Z'
    p.fill(edge,'#ffefe3',INK,9)
    p.patch('Hand_'+side,inside,1)
    p.line(edge,'#0c090e',8.3)
    return p.finish()


def sleeve(side):
    # 肩袖从肩头延续到手背下方，袖口内侧有完整包边。旧袖子只保留外部褶皱与面料。
    p = Paint((290,960,811,1294))
    if side=='L':
        shoulder=('M418 1025 Q375 1059 348 1115 L431 1164 L467 1052 Q443 1025 418 1025 Z')
        pleat='M430 1029 Q413 1048 410 1080 Q399 1076 391 1057 L414 1037 Z'
        edge=('M399 1089 Q414 1072 433 1069 Q461 1061 480 1089 Q488 1115 458 1162 '
              'C470 1208 430 1246 390 1245 C346 1245 325 1215 325 1170 '
              'Q325 1122 365 1102 Q381 1087 399 1089 Z')
        cuff=('M387 1110 C385 1146 427 1184 451 1167 Q459 1160 461 1152 '
              'L474 1123 Q453 1137 433 1129 L401 1102 Z')
        cfold='M397 1089 Q367 1088 342 1136'
        seam='M385 1114 Q390 1153 416 1163 M430 1168 Q438 1171 447 1166'
        patch='M335 1131 L360 1110 L388 1103 Q410 1156 454 1145 L455 1196 L420 1234 L379 1241 L344 1222 L328 1198 Z'
    else:
        shoulder=('M683 1019 Q726 1046 762 1125 L689 1172 L640 1077 Q657 1034 683 1019 Z')
        pleat='M677 1028 Q689 1052 693 1084 L712 1050 Q695 1034 677 1028 Z'
        edge=('M691 1090 Q673 1068 650 1065 C613 1061 596 1106 624 1157 '
              'C608 1208 656 1251 714 1252 C756 1253 776 1219 776 1169 '
              'Q774 1125 738 1104 Q713 1084 698 1092 Z')
        cuff=('M701 1110 Q687 1158 645 1169 Q623 1163 617 1116 Q654 1138 677 1102 Z')
        cfold='M681 1078 Q691 1081 696 1093 Q714 1082 738 1113'
        seam='M700 1111 Q701 1131 685 1148 M679 1154 Q653 1174 635 1164'
        patch='M639 1146 Q690 1154 706 1100 L737 1116 L770 1152 L769 1205 L742 1241 L694 1244 L645 1219 Z'
    p.fill(shoulder,'#fbfaf9',INK,8.5)
    p.fill(pleat,'#dcdae0')
    p.fill(edge,'#fdfbfa',INK,9)
    p.fill(cuff,'#e8e9ee')
    p.patch('Sleeve_'+side,patch,5)
    p.line(edge,'#0c0a10',8.8)
    p.line(cfold,'#100c11',7)
    for s in seam.split(' M'):
        p.line(s if s.startswith('M') else 'M'+s,'#c9c5d0',6)
    return p.finish(paper=True)

def skirt():
    # 边缘延续裙摆向腰部收拢的弧度。用实色的背布遮掉旧围裙边缘，再延伸裙褶。
    p = Paint((195,1166,890,1628))
    panel=('M435 1188 Q525 1176 643 1192 Q772 1290 841 1457 '
           'Q548 1625 239 1438 Q311 1282 435 1188 Z')
    p.fill(panel,'#1d2949',INK,9.5)
    p.fill('M372 1250 Q438 1199 537 1188 L653 1206 L716 1280 Q550 1313 372 1250 Z','#172440')
    p.fill('M665 1235 Q738 1346 775 1471 L752 1481 Q714 1344 665 1235 Z','#1a2541')
    p.fill('M558 1261 Q553 1413 545 1505 Q523 1397 558 1261 Z','#202d4c')
    p.fill('M369 1510 Q416 1380 489 1212 Q431 1385 388 1518 Z','#101831')
    p.fill('M620 1532 Q609 1347 585 1215 Q629 1389 645 1530 Z','#121a32')
    # 用未被围裙遮挡的裙面恢复原画明暗。淡入部分避开旧围裙自身的投影。
    p.patch('Skirt','M262 1436 L337 1326 Q325 1410 385 1446 L405 1467 '
            'Q533 1525 667 1475 Q754 1443 741 1331 L818 1445 L807 1479 '
            'L756 1510 L632 1544 L422 1551 L277 1488 Z',6)
    p.patch('Skirt','M185 1437 L234 1428 Q319 1501 410 1509 Q523 1534 623 1514 '
            'Q760 1497 854 1441 L902 1451 L896 1635 L180 1635 Z')
    p.line('M242 1436 Q311 1282 435 1188',INK,9.5)
    p.line('M643 1192 Q772 1290 841 1457',INK,9.5)
    # 原裙摆中央两处细小锯齿属于旧腿边。
    p.img.putalpha(ImageChops.multiply(p.img.getchannel('A'),p.mask(
        'M180 1168 L910 1168 L910 1620 L595 1618 L573 1605 Q559 1606 553 1601 '
        'Q541 1607 525 1607 L466 1620 L181 1620 Z')))
    return p.finish(paper=True)


def apron():
    # 白色腰结与围裙一道运动。原图从第一朵荷叶花瓣以下已带黑边，直接保留。
    p = Paint((320,1166,795,1500))
    p.fill('M642 1227 Q795 1178 774 1243 Q759 1298 757 1301 Q687 1250 637 1257 Z',
           '#f9f8fb',INK,8)
    p.fill('M675 1240 L771 1226 L756 1295 Z','#dedee5')
    p.fill('M387 1308 Q406 1249 443 1213 Q532 1246 641 1220 Q690 1247 707 1311 Z',
           '#faf9f9')
    p.patch('Apron_nosleeve',
            'M348 1300 L383 1300 Q401 1246 446 1215 Q535 1250 641 1221 Q684 1242 707 1307 '
            'L745 1307 L749 1489 L343 1489 Z')
    # 去掉被裁进原围裙的旧袖口半弧。布边与右腰结之间仍保留一层折影。
    p.fill('M621 1226 L640 1217 Q673 1232 685 1259 L660 1263 L640 1250 Z','#dfdee4')
    p.fill('M621 1226 Q638 1221 642 1219 Q662 1230 669 1247 L651 1253 L633 1241 Z','#f9f9f9')
    p.line('M616 1257 Q638 1254 664 1244','#cecbd5',6.7)
    p.line('M382 1306 Q407 1240 445 1211 Q539 1246 641 1219 Q691 1243 707 1313',INK,7.7)
    p.line('M585 1229 Q613 1227 640 1220',INK,9.3)
    return p.finish()


def legs():
    p=Paint((360,1460,750,1710))
    # 去掉原双腿顶端烙着的花边。向裙摆下方延伸，鞋口仍留在鞋图层。
    left='M399 1505 L530 1510 L536 1662 Q489 1642 451 1674 L431 1664 Z'
    right='M575 1510 L701 1504 L673 1668 L651 1677 Q610 1647 568 1660 Z'
    p.fill(left,'#e9b2aa',INK,8.6)
    p.fill(right,'#e9b2aa',INK,8.6)
    # 恢复裙下阴影，原图边缘有浅色抗锯齿，只有轮廓内部用于衔接。
    p.fill('M421 1610 Q481 1639 533 1630 L536 1662 Q489 1642 451 1674 L431 1664 Z','#ffede4')
    p.fill('M570 1628 Q599 1634 649 1615 Q659 1618 684 1611 L673 1668 L651 1677 Q610 1647 568 1660 Z','#ffede4')
    p.patch('Legs','M426 1601 L463 1607 L522 1613 L526 1645 Q467 1633 452 1663 L440 1653 Z',3)
    p.patch('Legs','M581 1614 L635 1601 L680 1599 L666 1658 L651 1666 Q622 1642 578 1646 Z',3)
    p.line(left,INK,8.7)
    p.line(right,INK,8.7)
    return p.finish(paper=True)


def tail():
    # 从裙摆后方延长尾根，保留原画尾鳍的高光和内侧弧度。
    p=Paint((590,1010,1130,1400))
    edge=('M636 1249 C833 1328 955 1290 945 1154 Q943 1109 915 1064 '
          'Q919 1046 930 1062 C951 1084 986 1080 991 1144 '
          'C1033 1105 1054 1159 1096 1139 C1111 1133 1106 1161 1082 1185 '
          'Q1044 1224 983 1223 C937 1368 822 1400 641 1325 Z')
    p.fill(edge,'#20568b')
    p.fill('M642 1254 Q835 1323 914 1252 Q851 1346 705 1324 Z','#1a487a')
    p.fill('M990 1189 Q1033 1189 1091 1154 Q1059 1216 987 1215 Z','#33649b')
    p.patch('Tail','M946 1095 L983 1112 L991 1163 L1055 1145 L1100 1149 '
            'Q1062 1225 973 1215 L936 1282 L903 1281 Q982 1190 946 1095 Z',4)
    p.outline(edge,'#0a0b15',8.6)
    return p.finish(paper=True)

def body_parts():
    return {
        'Tail':tail(), 'Legs':legs(), 'Skirt':skirt(),
        'Bodice':bodice(), 'Apron':apron(), 'Bow':bow(),
        'Sleeve_L':sleeve('L'), 'Sleeve_R':sleeve('R'),
        'Hand_L':palms('L'), 'Hand_R':palms('R')
    }



def hair_back():
    # 后脑和颈后发色相连，补掉原 Hair_Back 上残留的眼睛、嘴、呆毛、鳍及发带。
    p=Paint((230,460,865,1125))
    contour=('M306 784 C298 623 391 496 563 496 C710 496 808 626 806 802 '
             'Q813 932 758 986 Q728 1024 659 1040 L523 1080 L365 1030 Q300 976 306 784 Z')
    p.fill(contour,'#1a294b')
    # 后脑内侧延续主色过渡。即使前发与五官被隐藏也保留卷入耳后的发束。
    p.fill('M300 806 C298 535 491 456 667 523 Q814 570 807 818 '
           'Q737 664 655 668 Q505 594 421 695 Q355 769 300 806 Z','#253c65')
    p.fill('M352 682 Q426 493 598 516 Q409 524 352 682 Z','#344e7c')
    p.fill('M671 551 Q784 630 777 735 Q752 614 671 551 Z','#182b50')
    p.fill('M326 798 Q391 893 545 895 Q718 893 784 769 Q774 1022 559 1054 '
           'Q346 1032 326 798 Z','#284976')
    p.fill('M354 888 Q522 1007 755 862 Q702 1042 532 1051 Q411 1033 354 888 Z','#4578ac')
    p.fill('M360 877 Q425 965 449 1014 Q396 990 360 877 Z','#356091')
    p.fill('M748 850 Q699 949 632 1018 Q718 982 748 850 Z','#335882')
    p.fill('M411 938 Q490 1005 567 1017 Q474 1012 411 938 Z','#568ac2')
    p.outline(contour,INK,8)
    return p.finish(paper=True)


def cheek_locks(side):
    p=Paint((300,834,797,1080))
    if side=='L':
        edge=('M333 892 Q328 1000 397 1020 Q416 1025 395 1054 '
              'Q453 1019 426 1001 Q402 980 402 920 Z')
        light='M349 947 Q388 974 404 976 Q420 1001 429 1009 Q434 1026 403 1043 Q421 1019 396 1014 Q362 1004 349 947 Z'
        shade='M395 993 Q424 1007 423 1016 L416 1028 Q418 1008 395 993 Z'
    else:
        edge=('M695 906 Q688 961 679 982 Q658 1015 713 1031 Q692 1010 711 1002 '
              'C757 982 775 938 766 863 Z')
        light='M692 963 Q733 932 759 893 Q753 966 708 996 Q686 1006 704 1022 Q673 1010 686 986 Z'
        shade='M699 963 Q719 948 737 927 Q727 955 689 984 Z'
    p.fill(edge,'#1a2c50')
    p.fill(light,'#395986')
    p.fill(shade,'#4776ac')
    p.outline(edge,INK,7)
    return p.finish(paper=True)


def side_hair(side):
    # 整束头发一直延伸至肩后和裙后，底下的浅蓝面与深蓝发梢是同一连续轮廓。
    p=Paint((120,790,968,1430))
    if side=='L':
        edge=('M293 848 C281 965 268 1017 216 1071 C152 1137 165 1195 195 1237 '
              'C224 1275 198 1308 153 1314 Q181 1355 241 1341 '
              'C244 1399 358 1397 417 1328 Q440 1230 470 1133 Q499 969 393 862 Q349 819 293 848 Z')
        pale=('M355 925 Q364 991 324 1085 C276 1164 260 1178 286 1210 '
              'Q339 1293 244 1339 Q255 1389 355 1370 Q455 1339 454 1189 L474 1044 Z')
        sheen=('M355 960 Q335 1066 283 1131 Q241 1180 277 1216 Q329 1291 247 1336 '
               'Q258 1370 314 1372 Q274 1288 313 1172 Q331 1079 355 960 Z')
        source='M297 937 L333 942 Q342 979 364 1014 Q344 1060 318 1118 Q294 1196 352 1257 L305 1320 L265 1345 L233 1339 L147 1335 L156 1295 L193 1279 L132 1144 L225 989 Z'
        shade='M295 847 Q386 824 412 882 Q431 916 432 997 Q377 980 342 959 Q311 1001 269 1016 Z'
        accent='M255 1078 Q228 1150 267 1193 Q238 1139 260 1082 Z'
    else:
        edge=('M710 822 Q805 792 828 839 Q830 997 889 1085 C954 1182 893 1214 879 1268 '
              'C870 1301 899 1327 927 1332 Q903 1364 850 1350 '
              'Q831 1426 697 1333 Q646 1251 620 1070 Z')
        pale=('M738 895 Q799 1038 824 1112 Q847 1182 805 1228 Q766 1302 847 1347 '
              'Q821 1403 703 1327 L627 1081 Z')
        sheen=('M737 911 Q776 1045 817 1120 Q849 1166 800 1245 Q770 1313 841 1348 '
               'Q803 1396 742 1341 Q792 1257 760 1159 Q733 1014 737 911 Z')
        source='M761 938 L826 929 Q838 1006 880 1069 L953 1152 L898 1264 L939 1336 L859 1351 L826 1342 L797 1320 L781 1232 L797 1178 L788 1129 Z'
        shade='M706 818 Q799 794 831 837 L837 978 Q793 946 771 924 Q751 954 703 981 Z'
        accent='M843 1065 Q862 1122 826 1199 Q850 1117 837 1067 Z'
    p.fill(edge,HAIR)
    p.fill(pale,'#6199cc')
    p.fill(sheen,'#8ec2ea')
    p.fill(shade,'#17254a')
    if side=='L':
        p.fill('M328 939 Q367 1005 336 1091 Q359 1006 328 939 Z','#4f7fad')
        p.fill('M289 911 Q300 854 369 848 Q313 863 289 911 Z','#243859')
    else:
        p.fill('M773 903 Q744 946 781 1088 Q737 985 773 903 Z','#4e7eac')
        p.fill('M721 829 Q800 798 822 874 Q798 821 721 829 Z','#223858')
    p.fill(accent,'#203356')
    # 只复用发束内部的渐变，避开从旧图截下来的衣物轮廓。
    ref=raw('Hair_Side_'+side).crop(p.box)
    mask=np.array(ref.getchannel('A').filter(ImageFilter.MinFilter(19)))
    arr=np.array(ref)
    # 跳过成块的深色衣褶，防止头发摆动时露出旧尾根的黑边。
    mask[arr[:,:,0]<34]=0
    if side=='R':
        mask[1240-p.box[1]:,:827-p.box[0]]=0
    # 让原纹理在边缘自然退入补绘的发色，避免出现矩形接缝。
    y=np.arange(mask.shape[0]) + p.box[1]
    if side=='L':
        mask=(mask*np.clip((y[:,None]-1000)/54,0,1)).astype(np.uint8)
    else:
        mask=(mask*np.clip((1238-y[:,None])/68,0,1)).astype(np.uint8)
    ref.putalpha(Image.fromarray(mask).filter(ImageFilter.GaussianBlur(2)))
    ref.putalpha(ImageChops.multiply(ref.getchannel('A'),p.mask(source,soft=9)))
    p.img.alpha_composite(ref)
    p.outline(edge,DARK,9.5)
    return p.finish(paper=True)


def face():
    # 额头完整地延伸到刘海上方，原眼白、眼珠、眼眶、睫毛均单独叠加。
    p=Paint((310,560,798,1020))
    edge=('M352 804 C343 685 422 594 554 590 Q729 587 746 777 '
          'C747 855 735 903 695 942 Q616 998 501 988 '
          'Q410 980 388 937 Q350 885 352 804 Z')
    p.fill(edge,'#ffede3')
    p.fill('M354 818 Q356 842 386 886 Q401 931 464 966 Q421 961 392 934 Q351 891 354 818 Z',
           '#ffd6cc',soft=3)
    p.fill('M743 780 Q707 869 675 903 L637 958 Q713 938 729 891 Z',
           '#ffd5ca',soft=6)
    # 仅转用两个脸颊和鼻尖。整幅复制旧脸会把与前发共用的黑线复制进额头。
    p.fill('M366 850 Q410 896 462 899 Q481 915 477 941 Q468 961 413 956 Q374 930 366 850 Z',
           '#ffdfd6',soft=16)
    p.fill('M591 866 Q683 864 718 827 Q725 901 688 937 Q643 944 604 925 Z',
           '#ffe0d6',soft=13)
    # 原有黑色鬓发贴着两颊。用干净的红晕线分开处理两边的收笔。
    for x,y,d in ((424,929,-3),(442,929,-2),(458,929,-1),(634,905,-3),(654,905,-1),(671,904,1)):
        p.line(f'M{x} {y} L{x+d} {y+18}', '#ffb7ac', 5.8)
    p.patch('Face_NoEyes','M531 888 L551 888 L552 907 L531 908 Z',2)
    p.fill('M421 794 Q431 785 450 795 Q452 800 444 797 Q433 793 421 795 Z','#efa59c')
    p.fill('M595 783 Q612 765 624 767 Q630 768 620 773 L599 784 Z','#efaca3')
    p.outline(edge,INK,8)
    return p.finish(paper=True)


def fringe():
    # 上方头发、两鬓和前刘海用连续的轮廓重建。头顶不含呆毛，两侧不含鱼鳍或蝴蝶结。
    p=Paint((240,451,858,958))
    edge=('M275 826 C280 613 402 498 545 490 C708 477 813 600 816 743 '
          'C818 825 784 924 682 905 Q726 865 716 795 '
          'Q661 787 614 705 Q612 769 573 827 L586 849 Q571 854 541 848 '
          'Q523 861 508 854 Q518 843 517 833 L492 806 L505 838 '
          'C475 819 447 756 441 711 Q416 749 403 829 L392 803 '
          'C374 849 362 887 409 924 Q392 939 353 921 L363 936 '
          'Q310 930 291 864 L294 898 Q267 891 275 826 Z')
    p.fill(edge,'#324b78')
    # 原画大块的柔和渐变和额发高光。
    p.patch('Hair_Back','M318 677 Q340 555 450 510 L470 541 L525 557 L555 498 '
            'Q719 480 800 654 L723 668 L733 750 L710 782 L675 766 L622 698 '
            'L607 693 L600 743 L570 811 L577 843 L532 829 L485 786 L488 808 '
            'L461 762 L446 696 L431 705 L393 787 L371 838 L378 888 L390 925 '
            'Q340 912 304 841 L355 697 Z',4)
    p.fill('M285 717 C321 590 404 518 497 500 Q360 534 293 719 Z','#829ac6')
    p.fill('M290 694 Q346 551 465 506 Q329 552 290 694 Z','#adc3eb')
    p.fill('M450 520 Q492 497 576 493 Q530 500 489 529 Q460 541 450 520 Z','#2c436e',soft=4)
    p.fill('M678 560 Q750 620 762 695 Q769 616 678 560 Z','#21385d')
    p.fill('M307 805 Q308 907 390 921 Q330 918 328 909 Q303 893 307 805 Z','#1c3052')
    p.fill('M345 832 Q351 870 384 908 Q349 874 345 832 Z','#23365c')
    p.fill('M796 753 Q802 893 688 901 Q725 852 718 798 Q766 779 796 753 Z','#2a426e')
    p.fill('M765 751 Q777 818 718 885 Q742 841 720 793 Z','#334d7b')
    p.fill('M569 774 Q573 807 583 844 L555 842 Q510 829 489 799 L497 817 Q452 776 449 741 '
           'Q506 772 569 774 Z','#505d86',soft=7)
    p.fill('M560 773 Q569 815 586 847 L573 833 Q553 794 560 773 Z','#213456')
    p.fill('M493 802 Q537 855 585 848 L541 846 Q519 833 493 802 Z','#1a2748')
    p.fill('M516 833 L539 846 Q523 856 511 854 Z','#374369')
    p.line('M493 804 Q510 834 542 846', '#111426',5)
    p.fill('M436 719 C431 687 442 635 463 610 Q442 661 442 713 Z','#1c3153')
    p.fill('M612 702 L604 655 Q611 660 615 703 Z','#1e3156')
    p.fill('M384 829 Q356 798 370 748 Q360 824 380 850 Z','#1c3053')
    p.fill('M714 780 Q750 795 761 778 L729 757 Q711 681 687 667 Q708 706 714 780 Z','#435382')
    p.line('M691 684 Q714 702 729 758 L756 778 Q749 790 716 793','#263a60',4)
    p.outline(edge,'#0c0b15',7.6)
    p.line('M404 764 Q424 748 457 744','#191d36',5)
    p.line('M593 727 Q619 717 648 728','#171f3c',5)
    return p.finish(paper=True)


def tuft():
    p=Paint((423,362,675,570))
    edge=('M513 534 Q473 521 464 487 C451 443 588 353 631 439 '
          'C574 390 482 484 520 532 L512 523 Z')
    p.fill(edge,'#2f4674')
    p.fill('M468 481 Q496 420 563 410 Q504 414 468 481 Z','#6b8aba')
    p.fill('M499 457 Q568 384 618 424 Q580 418 536 471 Z','#27436c')
    p.patch('Hair_Back','M469 484 Q480 440 536 420 L528 439 Q505 455 504 518 L482 508 Z',4)
    p.fill('M541 435 Q577 395 613 421 Q594 406 541 435 Z','#182947')
    p.fill('M556 424 Q587 403 614 422 Q584 408 556 424 Z','#536a96')
    p.outline(edge,DARK,7.2)
    return p.finish(paper=True)


def fin(side):
    # 两鳍独立成图，根部向头后多画一段。原右鳍只有内部颜色，靠这里补齐鳍缘。
    p=Paint((100,675,1000,984))
    if side=='L':
        edge=('M333 756 C295 793 210 838 151 884 C129 900 168 919 192 920 '
              'Q213 942 238 933 Q255 947 271 937 Q294 942 313 926 L385 875 Z')
        split='M135 897 Q244 876 270 861 Q281 874 330 838 L365 893 L282 957 L180 947 Z'
        white='M184 933 Q224 918 252 866 L320 852 L350 935 L240 963 Z'
        h='M248 866 L287 855 L331 893 Q310 910 299 894 Q292 908 279 890 Q265 894 248 866 Z'
        s='M148 896 Q217 874 248 865 Q259 871 273 862 Q280 870 300 847'
    else:
        edge=('M750 723 Q850 773 945 829 C990 857 919 878 899 878 Q884 894 852 888 '
              'Q838 901 816 890 Q800 901 783 886 Q762 896 741 874 L718 780 Z')
        split='M962 849 Q894 826 815 824 L759 799 L721 860 L789 899 L929 898 Z'
        white='M736 796 L817 822 Q846 868 906 893 L808 918 L733 902 Z'
        h='M761 806 L825 823 L844 850 Q826 854 818 846 Q816 860 798 852 Q791 866 769 855 Z'
        s='M955 845 Q881 824 845 825 Q835 827 827 823 Q818 827 806 821 Q801 823 780 809'
    p.fill(edge,'#1f416a')
    p.fill(split,'#8bbfe5')
    p.fill(white,'#fffaf7')
    p.fill(h,'#c4c3d0')
    p.line(s,'#192b4c',5)
    if side=='L':
        p.fill('M147 895 Q210 870 253 865 Q211 876 147 895 Z','#192e50')
        p.fill('M221 924 Q244 910 250 881 Q257 906 221 924 Z','#fbf9f8')
    else:
        p.fill('M802 831 Q811 840 814 858 Q807 853 802 831 Z','#aaacbf')
    if side=='R':
        p.fill('M867 828 Q915 836 943 851 Q923 873 893 878 Z','#89bde3',soft=1.6)
    p.outline(edge,INK,9.7)
    return p.finish(paper=True)


def ribbon(side):
    p=Paint((210,625,890,837))
    if side=='L':
        p.patch('Ribbon_L','M225 711 L273 710 L279 714 L302 705 L349 709 L340 823 L220 819 Z')
        p.fill('M283 713 L294 715 L290 735 L279 733 Z','#344e89',INK,4)
    else:
        p.fill('M804 681 Q772 655 747 687 Q756 709 768 723 L806 698 Z','#3c64aa',INK,6)
        p.line('M752 687 Q774 669 795 681','#f8f7fa',6)
        p.line('M775 713 L797 690','#f8f7fa',4)
        p.patch('Ribbon_R','M768 685 L799 671 L816 665 L855 642 L877 767 L833 786 L762 782 Z')
        p.fill('M788 674 L801 669 L808 688 L796 694 Z','#375999',INK,4.6)
    return p.finish()


def fringe_shadow(top, skin):
    # 影子放在眼睛下方，和头发使用同一组静止锚点与形变参数。
    offset = Image.new('L',SIZE)
    offset.paste(top.getchannel('A'),(0,8))
    shade = offset.filter(ImageFilter.GaussianBlur(1.9))
    # 约束投影离脸部外轮廓至少 11 px，避免发梢形变时把红色带到后发上。
    safe = skin.getchannel('A').crop((310,560,798,1020)).filter(ImageFilter.MinFilter(23))
    alpha = Image.new('L',SIZE)
    alpha.paste(ImageChops.multiply(shade.crop((310,560,798,1020)),safe),(310,560))
    out = Image.new('RGBA',SIZE,'#dc827d')
    out.putalpha(alpha.point(lambda a: round(a*.48)))
    return out


def head_parts():
    cap=fringe()
    skin=face()
    return {
        'Hair_Back':hair_back(), 'Hair_Side_L':side_hair('L'), 'Hair_Side_R':side_hair('R'),
        'Lock_L':cheek_locks('L'), 'Lock_R':cheek_locks('R'),
        'Fin_L':fin('L'), 'Fin_R':fin('R'), 'Face':skin, 'Fringe':cap, 'Fringe_Shadow':fringe_shadow(cap,skin),
        'Ahoge':tuft(), 'Ribbon_L':ribbon('L'), 'Ribbon_R':ribbon('R'),
    }


# 顺序从后到前。Shoes 取自旧图。两个表情平面由渲染器在原坐标上动态生成。
ORDER = """Tail Hair_Back Hair_Side_L Hair_Side_R Legs Shoes Skirt Bodice Apron
Sleeve_L Sleeve_R Bow Hand_L Hand_R Lock_L Lock_R Fin_L Fin_R Face Fringe_Shadow
Features Fringe Ribbon_L Ribbon_R Accents Ahoge""".split()


def assemble():
    parts = {**body_parts(), **head_parts()}
    layers = []
    files = {}
    for name in ORDER:
        if name in ('Features', 'Accents'):
            layers.append(dict(id=name, plane=True, at=[352, 712], size=[400, 256]))
        elif name == 'Shoes':
            layers.append(dict(id=name, file='layers/Shoes.png', crop=True,
                               at=[416, 1640], size=[280, 104]))
        else:
            img = parts.pop(name)
            x, y, r, b = img.getbbox()
            # 保留 2 px 透明边，避免纹理边缘插值产生色线。
            img = img.crop((x-2, y-2, r+2, b+2))
            rgba = np.array(img)
            rgba[rgba[:,:,3]==0] = 0
            file = f'idle/{name}.png'
            files[file] = Image.fromarray(rgba)
            layers.append(dict(id=name, file=file, at=[x-2, y-2], size=list(img.size)))
    assert not parts
    return layers, files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true', help='写入补绘 PNG 并更新 model.json 的 idleLayers')
    args = parser.parse_args()
    layers, files = assemble()
    for l in layers:
        print(l['id'], l['at'], l['size'])
    print(len(files), 'PNG')
    if not args.write:
        return
    model = ROOT / 'runtime' / 'model.json'
    text = model.read_text(encoding='utf8')
    start = text.index('  "idleLayers": [') if '  "idleLayers": [' in text else text.index('  "pivots": {')
    end = text.index('  "pivots": {')
    block = ',\n'.join('    '+json.dumps(l,ensure_ascii=False) for l in layers)
    new = text[:start]+'  "idleLayers": [\n'+block+'\n  ],\n'+text[end:]
    assert json.loads(new)['idleLayers'] == layers
    (ASSETS / 'idle').mkdir(exist_ok=True)
    for file, img in files.items():
        img.save(ASSETS / file, compress_level=8)
    model.write_text(new, encoding='utf8', newline='\n')


if __name__ == '__main__':
    main()
