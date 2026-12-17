"""Renders the freetime icon at every size the apps need. Pure Python, no dependencies.

    python desktop/scripts/make_icons.py

Design: a purple tile, a tilted ticket with its stub, and a clock printed on it.
The mark in the top bar (desktop/ui/index.html) is the same drawing: change both together.
"""

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PURPLE, NAVY = (75, 46, 131), (13, 27, 61)
WHITE, LAVENDER, LINE = (255, 255, 255), (230, 223, 241), (198, 184, 224)


def clamp01(x):
    return 0.0 if x < 0 else 1.0 if x > 1 else x


def segment_distance(px, py, ax, ay, bx, by):
    abx, aby = bx - ax, by - ay
    t = clamp01(((px - ax) * abx + (py - ay) * aby) / (abx * abx + aby * aby))
    return math.hypot(px - (ax + abx * t), py - (ay + aby * t))


def rounded_rect_distance(px, py, x0, y0, x1, y1, r):
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    hx, hy = (x1 - x0) / 2 - r, (y1 - y0) / 2 - r
    qx, qy = abs(px - cx) - hx, abs(py - cy) - hy
    return math.hypot(max(qx, 0.0), max(qy, 0.0)) + min(max(qx, qy), 0.0) - r


def mix(under, over, amount):
    return [u + (o - u) * amount for u, o in zip(under, over)]


def render(size):
    """Coordinates are on a 1024 grid; `k` turns a distance into pixels for smooth edges."""
    k = size / 1024.0
    small = size <= 32  # fewer details, drawn bigger
    zoom = 1.06 if small else 0.93
    cos, sin = math.cos(math.radians(14)) / zoom, math.sin(math.radians(14)) / zoom
    clock_x, clock_y, clock_r = (416, 536, 172) if small else (431, 532, 136)
    hand, half = (0.56 * clock_r, 24 if small else 18.5)
    tip = (clock_x + 0.74 * hand, clock_y + 0.48 * hand)

    def over(distance, scale=1.0):
        return clamp01(0.5 - distance * k * scale)

    rows = []
    for y in range(size):
        row = bytearray([0])  # PNG filter: none
        py = (y + 0.5) / k
        for x in range(size):
            px = (x + 0.5) / k
            alpha = over(rounded_rect_distance(px, py, 40, 40, 984, 984, 216))
            if alpha <= 0.0:
                row += b"\0\0\0\0"
                continue
            color = PURPLE
            # the ticket, in its own tilted coordinates: perforation at u = 160
            dx, dy = px - 512, py - 512
            u, v = dx * cos - dy * sin, dx * sin + dy * cos
            ticket = rounded_rect_distance(u, v, -380, -220, 380, 220, 44)
            ticket = max(ticket, 46 - math.hypot(u - 160, v + 220), 46 - math.hypot(u - 160, v - 220))
            paper = over(ticket, zoom)
            if paper > 0.0:
                body = mix(WHITE, LAVENDER, over(160 - u, zoom))
                if not small and -136 <= v <= 150 and (v + 136) % 64 < 34:
                    body = mix(body, LINE, over(abs(u - 160) - 10, zoom))
                color = mix(color, body, paper)
            color = mix(color, NAVY, over(math.hypot(px - clock_x, py - clock_y) - clock_r))
            hands = min(
                segment_distance(px, py, clock_x, clock_y, clock_x, clock_y - hand),
                segment_distance(px, py, clock_x, clock_y, *tip),
            )
            color = mix(color, WHITE, over(hands - half))
            row += bytes((*(round(c) for c in color), round(255 * alpha)))
        rows.append(bytes(row))
    return png(size, b"".join(rows))


def png(size, raw):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)

    header = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)  # 8-bit RGBA
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def ico(images):
    """ICO file with PNG-compressed entries (supported since Windows Vista)."""
    count = len(images)
    out = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    data = b""
    for size, blob in images:
        dim = 0 if size >= 256 else size
        out += struct.pack("<BBBBHHII", dim, dim, 0, 0, 1, 32, len(blob), offset + len(data))
        data += blob
    return out + data


def main():
    icons, web = ROOT / "desktop" / "icons", ROOT / "web" / "public"
    cache = {size: render(size) for size in (16, 24, 32, 48, 64, 128, 192, 256, 512)}
    (icons / "32x32.png").write_bytes(cache[32])
    (icons / "128x128.png").write_bytes(cache[128])
    (icons / "128x128@2x.png").write_bytes(cache[256])
    (icons / "icon.png").write_bytes(cache[512])
    (icons / "icon.ico").write_bytes(ico([(s, cache[s]) for s in (16, 24, 32, 48, 64, 128, 256)]))
    (web / "icon-192.png").write_bytes(cache[192])
    (web / "icon-512.png").write_bytes(cache[512])


if __name__ == "__main__":
    main()
