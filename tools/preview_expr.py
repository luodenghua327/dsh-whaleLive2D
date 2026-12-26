"""按运行时模型预览静止正脸。保留原画分辨率，关闭待机、视线偏移和自动眨眼。"""
import json
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
MODEL = json.loads((ROOT / "runtime/model.json").read_text(encoding="utf-8"))
MID_X = 547
FACE = (330, 700, 760, 1010)


def layer_order(classic=False):
    if classic:
        yield from MODEL["layers"]
        return
    for item in MODEL["idleLayers"]:
        if not item.get("plane"):
            yield item
            continue
        for l in MODEL["layers"]:
            slot = l.get("slot")
            if slot and (slot in ("mouth", "fx")) == (item["id"] == "Accents"):
                yield l


OFFSETS = {l["file"]: l["at"] for l in MODEL["idleLayers"] if l.get("file", "").startswith("idle/")}


def expression_layers(name, classic=False):
    """按绘制顺序返回 (素材路径, 需要裁剪的一侧或 None)。"""
    expr = MODEL["expressions"][name]
    eyes = expr["eyes"]
    open_side = {"wink_l": "R", "wink_r": "L"}.get(eyes)
    for layer in layer_order(classic):
        slot = layer.get("slot")
        if not slot:
            yield layer["file"], None
        elif slot == "blush" and expr["blush"]:
            yield f"expr/blush_{expr['blush']}.png", None
        elif slot in ("eyesOpen", "eyesBase", "eyesOrbit"):
            if not eyes or open_side:
                yield layer["file"], open_side
        elif slot == "lash":
            if not eyes or layer["side"] == open_side:
                yield layer["file"], None
        elif slot == "eyes" and eyes:
            iris = MODEL.get("eyeIris", {}).get(eyes)
            if iris:
                yield iris, None
            yield f"expr/eyes_{eyes}.png", None
        elif slot == "mouth":
            yield f"expr/mouth_{expr['mouth']}.png", None
        elif slot == "fx":
            for effect in expr["fx"]:
                yield f"expr/fx_{effect}.png", None


def load_layer(path, box):
    x, y = OFFSETS.get(path, (0, 0))
    box = box[0]-x, box[1]-y, box[2]-x, box[3]-y
    with Image.open(ROOT / "assets" / path) as image:
        return image.crop(box).convert("RGBA")


def render_expression(name, box=None, load=load_layer, classic=False):
    """返回 RGBA 图。省略 box 时输出完整画布。"""
    if box is None:
        box = (0, 0, MODEL["canvas"]["width"], MODEL["canvas"]["height"])
    x0, y0, x1, y1 = box
    result = Image.new("RGBA", (x1 - x0, y1 - y0))
    for path, side in expression_layers(name, classic):
        left = max(x0, MID_X) if side == "R" else x0
        right = min(x1, MID_X) if side == "L" else x1
        if right > left:
            part = load(path, (left, y0, right, y1))
            result.alpha_composite(part, (left - x0, 0))
    return result


def label_font():
    for path in ("msyh.ttc", "NotoSansCJK-Regular.ttc", "PingFang.ttc"):
        try:
            return ImageFont.truetype(path, 18), True
        except OSError:
            continue
    return ImageFont.load_default(), False


def make_sheet(classic=False):
    expressions = MODEL["expressions"]
    cols, label_height, gap = 4, 38, 6
    rows = (len(expressions) + cols - 1) // cols
    width, height = FACE[2] - FACE[0], FACE[3] - FACE[1]
    sheet = Image.new("RGB", (cols * (width + gap) + gap,
                              rows * (height + label_height + gap) + gap), "#e0e7f2")
    font, chinese = label_font()
    draw = ImageDraw.Draw(sheet)
    load_crop = lru_cache(maxsize=80)(load_layer)
    for i, (name, expr) in enumerate(expressions.items()):
        x = gap + i % cols * (width + gap)
        y = gap + i // cols * (height + label_height + gap)
        draw.rectangle((x, y, x + width - 1, y + label_height - 1), fill="#f6f9ff")
        label = f"{expr['label']}    {name}" if chinese else name
        draw.text((x + 12, y + label_height // 2), label, fill="#223e66", font=font, anchor="lm")
        tile = render_expression(name, FACE, load_crop, classic=classic)
        sheet.paste(tile, (x, y + label_height), tile)
    return sheet


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--classic", action="store_true", help="使用旧版正面图层")
    args = parser.parse_args()
    out = ROOT / "demo/screenshots" / ("expr_sheet_split.png" if args.classic else "11_idle_expressions.png")
    make_sheet(args.classic).save(out)
    print(out)
