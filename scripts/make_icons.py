"""Draw the Chop Chop app icons (no external assets): a cream tile with a red label and a knife mark."""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public" / "icons"


def icon(size: int, maskable: bool) -> Image.Image:
    s = size / 512
    img = Image.new("RGB", (size, size), "#FFFDF5" if not maskable else "#FFD93D")
    d = ImageDraw.Draw(img)
    pad = int((96 if maskable else 40) * s)
    box = [pad, pad, size - pad, size - pad]
    shadow = int(18 * s)
    d.rounded_rectangle([box[0] + shadow, box[1] + shadow, box[2] + shadow, box[3] + shadow], radius=int(60 * s), fill="#111")
    d.rounded_rectangle(box, radius=int(60 * s), fill="#FF6B6B", outline="#111", width=max(3, int(16 * s)))
    # Knife: blade and handle.
    cx, cy = size / 2, size / 2
    w = box[2] - box[0]
    blade = [(cx - w * .30, cy + w * .18), (cx + w * .16, cy - w * .26), (cx + w * .26, cy - w * .16), (cx - w * .18, cy + w * .26)]
    d.polygon(blade, fill="#E8EEF2", outline="#111", width=max(2, int(12 * s)))
    handle = [(cx + w * .16, cy - w * .26), (cx + w * .30, cy - w * .40), (cx + w * .40, cy - w * .30), (cx + w * .26, cy - w * .16)]
    d.polygon(handle, fill="#FFD93D", outline="#111", width=max(2, int(12 * s)))
    # Three chopped bits.
    for i, (dx, dy) in enumerate([(-.30, .30), (-.18, .36), (-.06, .32)]):
        r = w * .045
        x, y = cx + w * dx, cy + w * dy
        d.rounded_rectangle([x - r, y - r, x + r, y + r], radius=int(r / 3), fill="#7CE0C3", outline="#111", width=max(2, int(8 * s)))
    return img


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    icon(192, False).save(OUT / "icon-192.png")
    icon(512, False).save(OUT / "icon-512.png")
    icon(512, True).save(OUT / "icon-512-maskable.png")
    print("icons written")
    return 0


if __name__ == "__main__":
    sys.exit(main())
