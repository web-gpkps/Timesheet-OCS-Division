"""Membuat ikon aplikasi (PWA) dari logo Gapura putih.

Latar hijau zamrud (gradien yang sama dengan bilah atas), logo putih di tengah, garis lime pendek di bawahnya
(penanda landasan yang juga dipakai di layar login). Logo tetap di dalam zona aman 80% supaya tidak terpotong
saat Android membulatkan ikon (maskable).

Jalankan: python scripts/buat-ikon.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
LOGO = Image.open(ROOT / "public" / "gapura-logo-putih.png").convert("RGBA")
OUT = ROOT / "public" / "icons"
OUT.mkdir(parents=True, exist_ok=True)

TOP, BOTTOM = (6, 105, 75), (10, 120, 82)  # --green-deep -> #0a7852
LIME = (185, 216, 74)  # --lime


def gradient(size: int) -> Image.Image:
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * size - 2)
            px[x, y] = tuple(round(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3))
    return img


def icon(size: int, logo_ratio: float) -> Image.Image:
    # Digambar 2x lalu diperkecil supaya tepinya halus.
    s = size * 2
    img = gradient(s).convert("RGBA")
    w = round(s * logo_ratio)
    h = round(LOGO.height * w / LOGO.width)
    logo = LOGO.resize((w, h), Image.LANCZOS)
    bar_w, bar_h, gap = round(s * 0.2), max(2, round(s * 0.018)), round(s * 0.05)
    block = h + gap + bar_h
    top = (s - block) // 2
    img.alpha_composite(logo, ((s - w) // 2, top))
    ImageDraw.Draw(img).rounded_rectangle(
        ((s - bar_w) // 2, top + h + gap, (s + bar_w) // 2, top + h + gap + bar_h), radius=bar_h // 2, fill=LIME + (255,)
    )
    return img.resize((size, size), Image.LANCZOS).convert("RGB")


icon(192, 0.62).save(OUT / "icon-192.png", optimize=True)
icon(512, 0.62).save(OUT / "icon-512.png", optimize=True)
icon(512, 0.54).save(OUT / "icon-maskable-512.png", optimize=True)
icon(180, 0.62).save(OUT / "apple-touch-icon.png", optimize=True)
icon(180, 0.62).save(ROOT / "src" / "app" / "apple-icon.png", optimize=True)
print("ikon dibuat di", OUT)
