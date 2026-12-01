"""Crop nutrition: feed the plant, then read the leaf.

1. N, P and K granules drop one after another into the soil, and the seedling grows a step with each.
2. A leaf sits beside three nutrient bars rising to their levels (the leaf analysis), a tick on the leaf.
Solid flat silhouettes, no outlines, the same palette as the Production marks.
"""

from .common import ACCENT, HIDE, INK, MID, PALE, SHOW

LABEL = "Crop Nutrition"
N_COL, P_COL, K_COL = "#3f7d3a", "#c0662b", "#d9a62e"
SCENE_TRANSFORM = "translate(344 344) scale(1.1) translate(-344 -344)"
STAGE_ORIGIN = "view-box|344px 344px"
SOIL_Y = 470

# 1. the soil, the seedling and the three granules
FEED = f"""<g class="feed">
    <path d="M120 {SOIL_Y} H568 V600 H120 Z" fill="{PALE}"/>
    <path d="M120 {SOIL_Y} H568" stroke="{MID}" stroke-width="8"/>
    <g class="plant">
      <path d="M344 {SOIL_Y} V300" stroke="{ACCENT}" stroke-width="14" stroke-linecap="round"/>
      <g class="leafL"><path d="M344 392 C300 392 266 366 258 322 C304 320 338 346 344 392 Z" fill="{ACCENT}"/></g>
      <g class="leafR"><path d="M344 352 C390 352 424 326 432 282 C386 280 352 306 344 352 Z" fill="{ACCENT}"/></g>
      <g class="bud"><circle cx="344" cy="292" r="20" fill="{ACCENT}"/></g>
    </g>
    <g class="gN"><circle cx="230" cy="{SOIL_Y - 24}" r="22" fill="{N_COL}"/></g>
    <g class="gP"><circle cx="458" cy="{SOIL_Y - 24}" r="22" fill="{P_COL}"/></g>
    <g class="gK"><circle cx="292" cy="{SOIL_Y - 24}" r="22" fill="{K_COL}"/></g>
  </g>"""

# 2. the leaf analysis: a leaf with a tick, beside three nutrient bars
BARS = "\n    ".join(
    f'<g class="bar b{i}"><rect x="{392 + 64 * i}" y="250" width="44" height="300" rx="8" fill="{c}"/></g>'
    for i, c in enumerate((N_COL, P_COL, K_COL))
)
LEAF = f"""<g class="analysis">
    <g class="bigleaf">
      <path d="M186 560 C150 470 170 330 300 250 C340 360 320 500 186 560 Z" fill="{ACCENT}"/>
      <path d="M190 552 C220 470 256 380 296 268" stroke="#ffffff" stroke-width="7" stroke-linecap="round" fill="none"/>
      <path class="tick" d="M222 420 l26 26 l52 -58" stroke="#ffffff" stroke-width="16" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    </g>
    <path d="M370 560 H600" stroke="{INK}" stroke-width="8" stroke-linecap="round"/>
    {BARS}
  </g>"""

SCENE = f"""{FEED}
  {LEAF}"""


def _drop(t0):
    up = {"transform": "translateY(-260px)", "opacity": 0}
    on = {"transform": "translateY(0px)", "opacity": 1}
    sunk = {"transform": "translateY(40px)", "opacity": 0}
    return [(0, up), (t0, up), (t0 + 0.012, {"transform": "translateY(-230px)", "opacity": 1}),
            (t0 + 0.07, on), (t0 + 0.11, sunk), (1, sunk)]


def _grow(t0, t1):
    small = {"transform": "scale(0)"}
    full = {"transform": "scale(1)"}
    return [(0, small), (t0, small), (t1, full), (0.5, full), (0.56, small), (1, small)]


def _bar(t0, level):
    low = {"transform": "scaleY(0.04)"}
    return [(0, low), (t0, low), (t0 + 0.12, {"transform": f"scaleY({level})"}), (0.9, {"transform": f"scaleY({level})"}),
            (0.95, low), (1, low)]


LOOP = [
    (".feed", STAGE_ORIGIN, [(0, HIDE), (0.03, SHOW), (0.50, SHOW), (0.56, HIDE), (1, HIDE)]),
    (".plant", "view-box|344px 470px", [
        (0, {"transform": "scaleY(0.35)"}), (0.12, {"transform": "scaleY(0.35)"}), (0.20, {"transform": "scaleY(0.6)"}),
        (0.30, {"transform": "scaleY(0.82)"}), (0.40, {"transform": "scaleY(1)"}), (1, {"transform": "scaleY(1)"}),
    ]),
    (".gN", None, _drop(0.06)),
    (".gP", None, _drop(0.16)),
    (".gK", None, _drop(0.26)),
    (".leafL", "view-box|344px 392px", _grow(0.18, 0.26)),
    (".leafR", "view-box|344px 352px", _grow(0.28, 0.36)),
    (".bud", "view-box|344px 292px", _grow(0.38, 0.45)),
    (".analysis", STAGE_ORIGIN, [(0, HIDE), (0.54, HIDE), (0.58, SHOW), (0.90, SHOW), (0.95, HIDE), (1, HIDE)]),
    (".b0", "view-box|414px 550px", _bar(0.60, 0.9)),
    (".b1", "view-box|478px 550px", _bar(0.66, 0.55)),
    (".b2", "view-box|542px 550px", _bar(0.72, 0.75)),
    (".tick", None, [(0, {"opacity": 0}), (0.76, {"opacity": 0}), (0.80, {"opacity": 1}), (0.9, {"opacity": 1}), (0.95, {"opacity": 0}), (1, {"opacity": 0})]),
]

LOOP_MS = 5800
