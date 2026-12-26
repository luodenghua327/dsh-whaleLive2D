"""Draw the eye parts from the v6 source, without writing to Eyes.png or Face_Base.

Coordinates are in the 1152 × 2048 artwork. Run with --write to replace only
the derived eye assets. Requires Pillow and numpy. No browser dependencies.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ASSETS = Path(__file__).resolve().parents[1] / "assets"
SIZE = (1152, 2048)
S = 6
INK = (12, 9, 13, 255)
EYES = {"L": (448, 861, 1), "R": (644, 836, -1)}
# Local x points towards the nose. Both eyes use the same line weights.
T = np.linspace(0, 1, 100)[:, None]
B = np.hstack([(1 - T)**3, 3 * T * (1 - T)**2, 3 * T**2 * (1 - T), T**3])


def path(start, *commands):
    points = [start]
    for cmd in commands:
        if len(cmd) == 2:
            points.append(cmd)
        else:
            points.extend(B[1:] @ np.array([points[-1], *np.reshape(cmd, (3, 2))]))
    return np.array(points)


def shape(size, points):
    m = Image.new("L", size)
    ImageDraw.Draw(m).polygon([tuple(p) for p in np.rint(points * S).astype(int).tolist()], fill=255)
    return m


def finish(img):
    # Area averaging at the native scale avoids dark halos on the skin.
    return img.resize((img.width // S, img.height // S), Image.Resampling.BOX)


def overlay(im, color, alpha):
    paint = Image.new("RGBA", im.size, color)
    paint.putalpha(alpha)
    im.alpha_composite(paint)


def face_layers():
    face = Image.open(ASSETS / "layers/Face_Base.png").convert("RGBA")
    # The old upper arc crosses the outer hairline. Restore the two tips and
    # the cheek shadows under the eyes, leaving the pink brows untouched.
    box = (360, 745, 730, 935)
    origin = np.array(box[:2])
    w, h = box[2] - box[0], box[3] - box[1]
    size = (w * S, h * S)

    def mask(*commands):
        return shape(size, path(*commands) - origin)

    left = mask((389, 812), (397, 818), (402, 827), (407, 811), (411, 807),
                (413, 800), (445, 797), (468, 809), (481, 827), (492, 838),
                (507, 896, 476, 924, 439, 919),
                (404, 917, 387, 894, 381, 872),
                (380, 862, 374, 852, 389, 812))
    right = mask((589, 813), (600, 788), (638, 768), (653, 769),
                 (662, 773), (678, 785), (694, 792), (713, 795),
                 (713, 844, 704, 865, 686, 883),
                 (667, 903, 608, 906, 600, 868),
                 (595, 857, 588, 826, 589, 813))
    under = ImageChops.lighter(left, right)
    shadow = mask((394, 790), (415, 792), (383, 864, 391, 896, 448, 927),
                  (370, 920), (370, 782))
    shadow_r = mask((655, 763), (722, 777), (732, 912), (632, 900),
                    (705, 883, 708, 831, 704, 803), (674, 791), (655, 763))
    shadow = ImageChops.lighter(shadow, shadow_r).filter(ImageFilter.GaussianBlur(S * 2))
    # Blend a little cheek colour into the filled area instead of a flat oval.
    y, x = np.mgrid[box[1]:box[3], box[0]:box[2]]
    warmth = sum(np.exp(-((x - cx)/54)**2 - ((y - cy)/28)**2)
                 for cx, cy in [(432, 935), (654, 911)])
    skin = np.array([254, 237, 228]) - warmth[..., None] * [0, 23, 17]
    skin = Image.fromarray(skin.astype("uint8")).convert("RGBA")
    skin = skin.resize(size, Image.Resampling.BICUBIC)
    overlay(skin, (255, 211, 201), shadow)
    # Feather outwards only where the fill meets clean cheek skin.
    y, x = np.ogrid[box[1]:box[3]:1/S, box[0]:box[2]:1/S]
    transition = ((x > 400) & (x < 510) & (y > 882)) | ((x > 588) & (x < 697) & (y > 863))
    soft = under.filter(ImageFilter.GaussianBlur(3.5 * S))
    under = Image.fromarray(np.where(transition, np.maximum(np.array(under),
                            np.minimum(255, np.array(soft, int)*2)), under).astype("uint8"))
    skin.putalpha(under)
    face.alpha_composite(finish(skin), box[:2])

    # Continue the actual hair border through the spots covered by the old wings.
    tip = mask((391, 801), (397, 811, 400, 815, 401, 818),
               (405, 811, 406, 798, 410, 786), (415, 786),
               (410, 815, 406, 831, 403, 831),
               (399, 832, 393, 815, 391, 804))
    edge = mask((383, 819), (375, 842, 370, 854, 379, 877), (383, 877),
                (375, 855, 389, 825, 393, 806), (388, 805))
    rtip = mask((644, 752), (663, 774, 687, 790, 713, 790),
                (718, 794), (717, 798),
                (686, 799, 662, 779, 644, 760))
    ink = Image.new("RGBA", size, INK)
    ink.putalpha(ImageChops.lighter(ImageChops.lighter(tip, edge), rtip))
    face.alpha_composite(finish(ink), box[:2])
    ImageDraw.Draw(face).ellipse((389, 800, 393, 806), INK)
    # Cover just the tips embedded in the back plate using adjacent hair.
    hair = Image.open(ASSETS / "layers/Hair_Back.png").convert("RGBA")
    for x0, y0, x1, y1, dy in [(367, 848, 373, 863, -15), (719, 802, 725, 822, 21)]:
        sample = hair.crop((x0, y0+dy, x1, y1+dy))
        face.paste(sample, (x0, y0))

    # Only the edges of the fringe belong ABOVE the eye parts.
    bangs = Image.new("RGBA", SIZE)
    sel = Image.new("L", SIZE)
    draw = ImageDraw.Draw(sel)
    draw.polygon([(451, 743), (509, 794), (546, 841), (576, 816), (606, 726),
                  (642, 747), (598, 782), (584, 813), (588, 861), (511, 867),
                  (493, 838), (475, 813), (461, 802), (446, 773)], 255)
    draw.polygon([(637, 750), (718, 775), (719, 802), (668, 783)], 255)
    # Only retain the hair and its ink contour. A polygon of opaque skin
    # would cut a sharp notch in the inside corner of a sloping eyelid.
    rgba = np.asarray(face)
    hairline = (rgba[:, :, 0] < 110) & (rgba[:, :, 3] > 0)
    sel = ImageChops.multiply(sel, Image.fromarray(hairline.astype("uint8") * 255))
    bangs.paste(face, (0, 0), sel)
    return {"layers/Face_NoEyes": face, "layers/Face_Bangs": bangs}

# Eyelid height at centre, slope towards nose, bow, main lash width,
# orbital line width, bottom of orbit. All widths are in model pixels.
STYLES = {
    "open":       (-48, -.035, 16, 19, 11.0, 55),
    "angry":      (-18,   .32,  4, 18, 10.5, 52),
    "sad":        (-20,  -.29,  4, 17, 10.0, 54),
    "sleepy":     (  2,   .02,  2, 16,  9.8, 51),
    "blink_high": (-34,     0, 10, 18, 10.8, 55),
    "blink_mid":  (-16,     0,  6, 17, 10.5, 54),
    "blink_low":  (  0,     0,  3, 16,  9.8, 48),
}
PATCH = 80


def render_eye(style, side):
    cx, cy, sign = EYES[side]
    size = (2 * PATCH * S,) * 2
    width = 40 if side == "L" else 42.6
    xshift = .083 if side == "L" else 0
    loc = (cx - PATCH, cy - PATCH)

    def empty():
        return Image.new("RGBA", size)

    def draw(poly):
        uv = np.array(poly)
        return shape(size, np.c_[uv[:, 0] * sign + uv[:, 1] * xshift, uv[:, 1]] + PATCH)

    def cut(pts):
        return draw(path(*pts))

    if style in ("happy", "closed"):
        happy = style == "happy"
        # One clean tapered eyelid with a small upturned outer lash.
        if happy:
            stroke = [(-41, 4), (-23, -20, 13, -24, 35, 4),
                      (44, 16, 34, 23, 26, 15), (10, -1, -9, -2, -28, 16),
                      (-35, 23, -48, 16, -41, 4)]
            tail = [(-31, 4), (-45, 8, -50, -2, -53, 1),
                    (-55, 7, -45, 18, -36, 18)]
        else:
            stroke = [(-41, -1), (-24, -11, 15, -11, 36, 1),
                      (44, 6, 40, 16, 32, 14), (6, 5, -13, 6, -34, 14),
                      (-45, 18, -49, 4, -41, -1)]
            tail = [(-27, -4), (-45, 1, -52, -14, -56, -10),
                    (-60, -4, -48, 10, -38, 12)]
        lash = empty()
        overlay(lash, INK, ImageChops.lighter(cut(stroke), cut(tail)))
        return loc, {"lash": finish(lash)}

    height, slope, bow, thick, border, bottom = STYLES[style]

    def lid(x):
        return height + slope * x + bow * (x / width)**2

    def below(x0, x1, offset=0):
        u = np.linspace(x0, x1, 160)
        return draw(np.vstack([np.c_[u, lid(u) + offset], [x1, 75], [x0, 75]]))

    def bowl(r, b):
        # Vertical sides, soft shoulders and a slightly flattened base.
        return cut([(-r + 23, -65), (-r + 3, -43, -r, -24, -r, b - 52),
                    (-r, b - 19, -r * .57, b, 0, b),
                    (r * .57, b, r, b - 20, r, b - 52), (r, -20, r-4, -48, r-23, -65)])

    outer = bowl(width, bottom)
    inner = bowl(width - border, bottom - border)
    opening = below(-65, 60)
    orbit = empty()
    overlay(orbit, INK, ImageChops.multiply(ImageChops.subtract(outer, inner), opening))

    # White crescent and a cool shadow on the outer side only.
    white = empty()
    sclera = cut([(-54, -56), (-65, 8, -59, bottom - 2, -7, bottom - 2),
                  (0, bottom - 3), (0, -64)])
    sclera = ImageChops.multiply(ImageChops.subtract(sclera, inner), opening)
    overlay(white, (255, 254, 254), sclera)
    shade = ImageChops.subtract(sclera, below(-70, 10, 20))
    overlay(white, (222, 220, 224), shade)

    # A single band joins both walls and tapers into the inner corner.
    lash = empty()
    u = np.linspace(-55, width + (0 if side == "L" else 2), 240)
    centre = lid(u)
    taper = np.clip((u - width * .62) / (width * .52), 0, 1)
    half = .5 * thick * (1 - .63 * taper**2)
    top = np.c_[u, centre - half]
    lower = np.c_[u, centre + half]
    arc = draw(np.vstack([top, lower[::-1]]))
    end = top[-1]
    radius = half[-1]
    cap = cut([tuple(end), (end[0] + 5, end[1], end[0] + 5, end[1] + 2*radius,
                           *lower[-1])])
    wing_y = lid(-55)
    if style == "open":
        wing = cut([(-65, 2), (-68, -19, -60, -40, -37, -45),
                    (-30, -31), (-48, -26, -55, -14, -59, 5),
                    (-60, 11, -65, 10, -65, 2)])
    else:
        wing = cut([(-39, lid(-39) - 6), (-54, wing_y - 8),
                    (-61, wing_y - 13, -64, wing_y - 10, -62, wing_y - 5),
                    (-61, wing_y + 4, -58, wing_y + 11, -48, lid(-48) + 7)])
    overlay(lash, INK, ImageChops.lighter(ImageChops.lighter(arc, cap), wing))

    # Overscan slightly under the frame. At runtime only the colour inside
    # this fixed silhouette moves, never the outline itself.
    visible = ImageChops.multiply(inner, below(-50, 50, thick * .35))
    padding = finish(visible).filter(ImageFilter.MaxFilter(7))
    iris = empty()
    overlay(iris, (36, 70, 126), Image.new("L", size, 255))
    start = height + thick / 2
    end = bottom - border
    depth = end - start

    def oval(x, y, rx, ry, tilt=0):
        a = np.linspace(0, 2 * np.pi, 160)
        return draw(np.c_[x + rx * np.cos(a), y + ry * np.sin(a) + tilt * rx * np.cos(a)])

    split = start + .37 * depth
    body = cut([(-53, split + 19), (-30, split - 4, 5, split - 7, 53, split + 7),
                (53, 70), (-53, 70)])
    overlay(iris, (58, 111, 182), body)
    overlay(iris, (107, 153, 211), oval(3, end - .07*depth, 24, depth * .30))
    # Use a smaller, lower highlight on each expressive iris.
    if style == "sad":
        overlay(iris, (249, 253, 255), oval(-6*sign, start + 18, 14, 8, -.08*sign))
        overlay(iris, (234, 249, 255), oval(14*sign, start + 23, 4, 4))
        overlay(iris, (178, 221, 250), oval(3, end - 5, 14, 3.5))
    elif style == "angry":
        overlay(iris, (255, 255, 255), oval(-4, start + 14, 12, 6, .20))
    elif style == "open":
        overlay(iris, (255, 255, 255), oval(-4*sign, start + 12, 17, 9.5, -.08*sign))
    elif style == "blink_high":
        overlay(iris, (255, 255, 255), oval(-4*sign, start + 6, 14, 7, -.08*sign))
    iris = finish(iris)
    iris.putalpha(padding)
    return loc, {"white": finish(white), "orbit": finish(orbit), "iris": iris,
                 "lash": finish(lash)}


def parts():
    images = face_layers()

    def paste(key, im, loc):
        if key not in images:
            images[key] = Image.new("RGBA", SIZE)
        images[key].alpha_composite(im, loc)

    for style in [*STYLES, "closed", "happy"]:
        for side in EYES:
            loc, layers = render_eye(style, side)
            if style == "open":
                paste("layers/Eyes_Open", layers["white"], loc)
                paste("layers/Eyes_Iris", layers["iris"], loc)
                paste("layers/Eyes_Orbit", layers["orbit"], loc)
                paste(f"layers/Eyes_Lash_{side}", layers["lash"], loc)
            elif style in ("closed", "happy"):
                paste(f"expr/eyes_{style}", layers["lash"], loc)
                if style == "closed":
                    paste(f"expr/eyes_wink_{side.lower()}", layers["lash"], loc)
            else:
                paste(f"expr/iris_{style}", layers["iris"], loc)
                for name in ["white", "orbit", "lash"]:
                    paste(f"expr/eyes_{style}", layers[name], loc)
    return images


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="replace the derived eye layers")
    args = parser.parse_args()
    for key, image in parts().items():
        if args.write:
            image.save(ASSETS / (key + ".png"))
        print(key, image.getbbox())
