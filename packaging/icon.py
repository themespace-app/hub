#!/usr/bin/env python3
"""Draws the hub's icon for each system: icon.py. It needs Pillow."""
import os
from PIL import Image, ImageChops, ImageDraw

os.chdir(os.path.dirname(os.path.abspath(__file__)))
SIZE, FINE = 1024, 4


def part(box, radius, color, size):
    mask = Image.new("L", (size, size))
    ImageDraw.Draw(mask).rounded_rectangle(box, radius, 255)
    made = Image.new("RGBA", (size, size), color)
    made.putalpha(mask)
    return made


def mark(left, width):
    """The two squares, with the front one's edge cut out of the back one."""
    size = SIZE * FINE
    one = width * FINE / 285
    at = lambda *box: [left * FINE + (n - 102) * one for n in box]
    back = part(at(102, 102, 320, 320), 72 * one, "#a59cd8", size)
    gap = part(at(168, 168, 420, 420), 80 * one, "#000000", size)
    back.putalpha(ImageChops.subtract(back.getchannel("A"), gap.getchannel("A")))
    back.alpha_composite(part(at(192, 192, 387, 387), 57 * one, "#6d69b8", size))
    return back


def small(image, size=SIZE):
    return image.resize((size, size), Image.LANCZOS)


plain = small(mark(72, 880))
small(plain, 512).save("icon.png", optimize=True)
plain.save("icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
# A Mac's has a tile of its own, with room around it.
tile = part([100 * FINE, 100 * FINE, 924 * FINE, 924 * FINE], 185 * FINE, "#f6f5fc", SIZE * FINE)
tile.alpha_composite(mark(242, 540))
small(tile).save("icon.icns")
