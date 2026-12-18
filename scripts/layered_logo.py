"""Writes src/assets/logo_layered.svg: the Reverb-TTS logo exactly as Reverb-assets draws it (reverb_assets/logo.py),
with the R, the loudspeaker and each of the speaker's three sound arcs in a group of its own, so the stage can shake
the speaker and light the arcs with the sound. Ink is currentColor, so the page's CSS colours it.

Usage: python3 scripts/layered_logo.py [path to Reverb-assets, default ../Reverb-assets]
"""
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(sys.argv[1] if len(sys.argv) > 1 else HERE.parent / "Reverb-assets").resolve()))
from reverb_assets import logo  # noqa: E402

whole = logo.through()
r = logo.render("r", True)
arcs = {k: logo.render(k, True) & (logo.thr(r.shape) < logo.TONES[k]) & ~logo.grow(r, 2) & whole
        for k in ("arc1", "arc2", "arc3")}
letter = r & whole
speaker = whole & ~letter & ~np.logical_or.reduce(list(arcs.values()))
assert (letter | speaker | np.logical_or.reduce(list(arcs.values())) == whole).all()

# The same crop as the release logo: the ink's bounds, padded by 10.
ys, xs = np.nonzero(whole)
crop = lambda m: np.pad(m[ys.min():ys.max() + 1, xs.min():xs.max() + 1], 10)


def rects(mask):
    out = []
    for y in range(mask.shape[0]):  # one rectangle per horizontal run of ink
        edges = np.flatnonzero(np.diff(np.concatenate([[0], mask[y].astype(np.int8), [0]])))
        out += [f'<rect x="{a}" y="{y}" width="{b - a}" height="1"/>' for a, b in zip(edges[::2], edges[1::2])]
    return "".join(out)


h, w = crop(whole).shape
groups = f'<g class="logo-speaker">{rects(crop(speaker))}</g><g class="logo-r">{rects(crop(letter))}</g>' + "".join(
    f'<g class="logo-{k}">{rects(crop(m))}</g>' for k, m in arcs.items())
out = HERE / "src" / "assets" / "logo_layered.svg"
out.write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" shape-rendering="crispEdges" '
               f'fill="currentColor" aria-hidden="true">{groups}</svg>\n')
print("wrote", out.relative_to(HERE), (w, h), {k: int(m.sum()) for k, m in arcs.items()})
