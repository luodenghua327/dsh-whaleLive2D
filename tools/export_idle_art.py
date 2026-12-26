"""将默认静止正面整理为可编辑图层。在插件目录运行
python tools/export_idle_art.py --out /path/to/neutral.psd
或把文件名改为 neutral.ora，供 Krita、GIMP 等支持 OpenRaster 的绘图软件使用。
只导出可见的正面默认表情，保留图层位置和透明度。不会覆盖已有文件。
"""
from argparse import ArgumentParser
from io import BytesIO
from pathlib import Path
from struct import pack
import xml.etree.ElementTree as ET
from zipfile import ZipFile, ZIP_STORED

from PIL import Image
from preview_expr import ROOT, OFFSETS, MODEL, expression_layers, render_expression

SIZE = (MODEL["canvas"]["width"], MODEL["canvas"]["height"])
NAMES = {
    "Tail":"尾巴", "Hair_Back":"后发", "Hair_Side_L":"左长发", "Hair_Side_R":"右长发",
    "Legs":"双腿", "Shoes":"鞋子", "Skirt":"裙摆", "Bodice":"上衣与背带",
    "Apron":"围裙与腰结", "Sleeve_L":"左袖", "Sleeve_R":"右袖", "Bow":"领结与胸针",
    "Hand_L":"左手", "Hand_R":"右手", "Lock_L":"左鬓发", "Lock_R":"右鬓发",
    "Fin_L":"左鳍", "Fin_R":"右鳍", "Face":"脸底", "Fringe_Shadow":"刘海投影",
    "Eyes_Open":"眼白", "Eyes_Iris":"虹膜与高光", "Eyes_Orbit":"眼眶",
    "Eyes_Lash_L":"左睫毛", "Eyes_Lash_R":"右睫毛", "Fringe":"前发与刘海",
    "Ribbon_L":"左发带", "Ribbon_R":"右发带", "mouth_omega":"默认嘴型", "Ahoge":"呆毛"
}


def visible_layers():
    """从后至前。运行时已有裁切图的两像素边距原样保留。"""
    for path, side in expression_layers("neutral"):
        assert side is None
        key = Path(path).stem
        with Image.open(ROOT / "assets" / path) as source:
            part = source.convert("RGBA")
        if path in OFFSETS:
            x, y = OFFSETS[path]
        else:
            bbox = part.getbbox()
            x, y = bbox[:2]
            part = part.crop(bbox)
        yield key, NAMES[key]+"  "+key, x, y, part


def composite(layers):
    image = Image.new("RGBA", SIZE)
    for _, _, x, y, art in layers:
        image.alpha_composite(art, (x, y))
    return image


def png(image):
    buf = BytesIO()
    image.save(buf, "PNG")
    return buf.getvalue()


def open_raster(layers, merged, stream):
    image = ET.Element("image", version="0.0.3", w=str(SIZE[0]), h=str(SIZE[1]), name="鲸鱼娘")
    stack = ET.SubElement(image, "stack")
    with ZipFile(stream, "w", compression=ZIP_STORED) as out:
        out.writestr("mimetype", "image/openraster")
        for key, display, x, y, part in reversed(layers):
            filename = "data/"+key+".png"
            ET.SubElement(stack, "layer", name=display, src=filename, x=str(x), y=str(y),
                          opacity="1.0", visibility="visible", **{"composite-op":"svg:src-over"})
            out.writestr(filename, png(part))
        out.writestr("stack.xml", ET.tostring(image, encoding="utf-8", xml_declaration=True))
        out.writestr("mergedimage.png", png(merged))
        thumb = merged.copy()
        thumb.thumbnail((256, 256), Image.Resampling.LANCZOS)
        out.writestr("Thumbnails/thumbnail.png", png(thumb))


def block(data):
    return pack(">I", len(data)) + data


def padded(data, n):
    return data + bytes(-len(data) % n)


def psd(layers, merged, stream):
    """PSD v1，8 位 RGB 普通像素层。原始通道避免压缩和额外的图像依赖。"""
    width, height = SIZE
    stream.write(pack(">4sH6xHIIHH", b"8BPS", 1, 4, height, width, 8, 3))
    stream.write(block(b"") + block(b""))
    records = bytearray()
    channels = bytearray()
    for key, display, x, y, art in layers:
        w, h = art.size
        # 保持通道起点为偶数偏移，兼容有此要求的读取器。
        if w*h % 2:
            wider = Image.new("RGBA", (w+1,h))
            wider.paste(art)
            art = wider
            w += 1
        records.extend(pack(">iiiiH", y, x, y+h, x+w, 4))
        for cid, channel in zip((0, 1, 2, -1), art.split()):
            data = bytes(2) + channel.tobytes()
            records.extend(pack(">hI",cid,len(data)))
            channels.extend(data)
        ascii_name = key.encode("ascii")
        name = padded(bytes([len(ascii_name)])+ascii_name,4)
        unicode_name = display.encode("utf-16-be")
        luni = padded(pack(">I",len(unicode_name)//2)+unicode_name,4)
        extra = bytes(8) + name + b"8BIMluni" + block(luni)
        records.extend(b"8BIMnorm" + bytes([255,0,8,0]) + block(extra))
    # 负层数表示合并图的第四通道为透明度。
    info = pack(">h",-len(layers)) + records + channels
    stream.write(block(block(padded(info,2)) + block(b"")))
    stream.write(bytes(2))
    for channel in merged.split():
        stream.write(channel.tobytes())


def main():
    parser = ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    path = parser.parse_args().out
    writer = {".psd":psd, ".ora":open_raster}.get(path.suffix.lower())
    if not writer:
        parser.error("请选择 .psd 或 .ora 文件")
    layers = list(visible_layers())
    merged = composite(layers)
    assert merged.tobytes() == render_expression("neutral").tobytes()
    with path.open("xb") as stream:
        writer(layers, merged, stream)
    print(path, len(layers), "layers", path.stat().st_size, "bytes")


if __name__ == "__main__":
    main()
