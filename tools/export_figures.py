"""Export the site's figures from the dark-background copies made for the talks.

Reads talks/qso_group/dark/ in the BEASTS project (written by talks/qso_group/darken.py) and writes to images/:
  overview.webp           Fig. 1 of the overview paper
  cosmos2020-vs-ifu.webp  BEASTS-2 in H, Ks and IRAC ch1: IFU cube (top), COSMOS2020 (bottom); same crop as the talk

Needs pdftocairo (poppler). Run from the website root:
    ~/Projects/Current/beasts/.venv/bin/python tools/export_figures.py ~/Projects/Current/beasts
"""
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

DARK = Path(sys.argv[1]).expanduser().resolve() / "talks" / "qso_group" / "dark"
OUT = Path(__file__).resolve().parents[1] / "images"
BG = (0x0B, 0x0C, 0x0F, 255)    # --bg in css/style.css
WIDTH = 1824                    # pix; twice the widest the page shows a figure


def save(im, name):
    im = im.convert("RGBA")
    page = Image.new("RGBA", im.size, BG)
    page.alpha_composite(im)
    page = page.convert("RGB")
    if page.width > WIDTH:
        page = page.resize((WIDTH, round(page.height * WIDTH / page.width)), Image.LANCZOS)
    page.save(OUT / name, quality=90, method=6)
    print(name, page.size, f"{(OUT / name).stat().st_size / 1024:.0f} kB")


with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["pdftocairo", "-png", "-transp", "-singlefile", "-r", "200",
                    str(DARK / "overview.pdf"), f"{tmp}/overview"], check=True)
    save(Image.open(f"{tmp}/overview.png"), "overview.webp")

# crop in pixels from the top left; the talk uses viewport 1218 25 2965 1152 from the bottom left
im = Image.open(DARK / "978062_ifu_cosmos2020_comparison.png")
save(im.crop((1218, im.height - 1175, 2965, im.height - 25)), "cosmos2020-vs-ifu.webp")
