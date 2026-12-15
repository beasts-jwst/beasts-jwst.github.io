"""Export the cube explorer's data from the BEASTS reanalysis products.

For each core system, writes to data/cubes/ (relative to the website root):
  beasts-N.png   8-bit greyscale sprite of the wavelength-binned, background-subtracted cube cutout
                 (one tile per bin, row-major, north-east orientation of the cube's own pixel grid)
  beasts-N.json  bin wavelengths, sprite geometry, stretch, component positions, compass, and the
                 deblended component and total spectra of the overview paper (f_lambda, 1e-20 erg/s/cm2/A)

Run with the beasts project venv, from the website root:
    ~/Projects/Current/beasts/.venv/bin/python tools/export_cube_previews.py ~/Projects/Current/beasts
"""
import json
import sys
import warnings
from pathlib import Path

import numpy as np
from astropy.io import fits
from astropy.stats import sigma_clipped_stats
from PIL import Image

BEASTS = Path(sys.argv[1]).expanduser().resolve()
sys.path.insert(0, str(BEASTS / "reanalysis" / "lib"))
import sedfid  # noqa: E402
import spectra  # noqa: E402
from targets import NAME, PIXSCL, TARGETS  # noqa: E402

OUT = Path(__file__).resolve().parents[1] / "data" / "cubes"
HALF = 20                  # pix; cutout is 2*HALF = 40 pix = 2.0 arcsec on a side
BIN = 2                    # cube channels per wavelength bin
WMIN, WMAX = 0.75, 5.25    # um, observed
ASINH_SOFT = 3.0           # asinh softening, in units of the per-bin pixel noise
NCOL = 12                  # sprite tiles per row


def to_list(a, nd=4):
    return [None if not np.isfinite(v) else float(f"{v:.{nd}g}") for v in a]


def export(o, n):
    with fits.open(spectra.raw_file(o)) as h:
        cube = spectra.sci_fitted(h)                                  # MJy/sr, background-subtracted
        wave = np.asarray(h["WCS-TABLE"].data[0][0], float).ravel()   # um
        ids, xy, _, _ = spectra.scene(h)
    comps = TARGETS[o]["comps"]
    pts = [xy[ids.index(s)] for s in comps.values()]                  # pix, cube frame (x, y)
    cx = int(round(np.mean([p[0] for p in pts])))
    cy = int(round(np.mean([p[1] for p in pts])))
    sl = (slice(cy - HALF, cy + HALF), slice(cx - HALF, cx + HALF))

    keep = np.where((wave > WMIN) & (wave < WMAX))[0]
    keep = keep[: len(keep) // BIN * BIN].reshape(-1, BIN)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        stack = np.stack([np.nanmean(cube[k][:, sl[0], sl[1]], axis=0) for k in keep])   # MJy/sr
        lam = np.array([wave[k].mean() for k in keep])                                     # um
    stack = np.nan_to_num(stack)

    # One stretch for the whole cube, so brightness compares across wavelength: asinh softened at a few
    # times the typical per-bin pixel noise, white at the brightest pixel of any bin (the strongest line).
    noise = np.median([sigma_clipped_stats(s, sigma=3)[2] for s in stack])   # MJy/sr
    soft = ASINH_SOFT * noise
    top = np.percentile(stack, 99.995)
    v = np.arcsinh(np.clip(stack, 0, None) / soft) / np.arcsinh(top / soft)
    tiles = np.clip(np.round(255 * v), 0, 255).astype(np.uint8)[:, ::-1, :]  # flip: row 0 = top (y up)

    nb, side = len(tiles), 2 * HALF
    nrow = -(-nb // NCOL)
    sheet = np.zeros((nrow * side, NCOL * side), np.uint8)
    for i, t in enumerate(tiles):
        r, c = divmod(i, NCOL)
        sheet[r * side:(r + 1) * side, c * side:(c + 1) * side] = t
    OUT.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(OUT / f"beasts-{n}.png", optimize=True)

    # Compass in display coordinates (x right, y down), from the registered WCS of the same pixel grid.
    import astropy.units as u
    wcs = spectra.registered_wcs(o)
    c0 = wcs.pixel_to_world(cx, cy)
    compass = {}
    for lab, (de, dn) in (("N", (0.0, 1.0)), ("E", (1.0, 0.0))):
        px, py = wcs.world_to_pixel(c0.spherical_offsets_by(de * u.arcsec, dn * u.arcsec))
        d = np.array([px - cx, -(py - cy)])
        compass[lab] = [round(float(x), 4) for x in d / np.hypot(*d)]

    z = float(sedfid.fid(o, "total")["z"][1])
    spec = {}
    for lab in list(comps) + ["total"]:
        s = spectra.load(o, lab)                                       # f_lambda, 1e-20 cgs/A
        f = np.where(s.valid & (s.wave > WMIN) & (s.wave < WMAX), s.flux, np.nan)
        spec[lab] = to_list(f)
    s0 = spectra.load(o, "total")
    pos = {lab: [round(float(p[0] - (cx - HALF)), 2), round(float((cy + HALF - 1) - p[1]), 2)]
           for lab, p in zip(comps, pts)}                              # pix in the flipped tile, (x, y down)
    meta = dict(
        name=NAME[o], cosmos2020_id=int(o), z=round(z, 3),
        reduction="v9.1 (Nezhad et al., in prep.)", pixscale_arcsec=PIXSCL, side=side, ncol=NCOL,
        nbins=nb, bin_channels=BIN, lam=to_list(lam), stretch=dict(kind="asinh", soft=float(f"{soft:.3g}"),
        white=float(f"{top:.3g}"), unit="MJy/sr"), components=pos, compass=compass,
        spec_unit="1e-20 erg s-1 cm-2 A-1", spec_wave=to_list(s0.wave), spec=spec,
    )
    (OUT / f"beasts-{n}.json").write_text(json.dumps(meta, separators=(",", ":")))
    print(f"{NAME[o]}: {nb} bins x {side}x{side} pix, lam {lam[0]:.3f}-{lam[-1]:.3f} um, z={z:.3f}, "
          f"noise {noise:.3g} MJy/sr, white {top:.3g}, comps {pos}, compass {compass}")


for o, name in NAME.items():
    export(o, name.split("-")[1])
