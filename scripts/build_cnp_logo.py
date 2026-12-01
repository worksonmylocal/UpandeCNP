"""Generate the Crop Nutrition mark's SVGs (copied from upande_production's build_production_logo.py, like
SCP and Livestock each keep their own copy).

    python3 scripts/build_cnp_logo.py

Same pattern as Upande SCP and Livestock (scripts/build_scp_logo.py). At rest every
mark IS the Upande mark (white disc with its thin rim, the arrow where upande_logo.png
has it on a 689 canvas). On hover the arrow shrinks into the centre and a scene plays; it loops
while the pointer stays and eases back out on leave. Keyframes are written once per
scene and emitted both as CSS (the splash loader, shown through <img>) and as JSON
in <metadata> (ProductionMark.tsx in the app; the desk tile is CSS-only, replayed by upande_tile_logo.js).

Scenes live in scripts/logo_scenes/, one module each (see its __init__):

* ``productivity`` - the top-level mark: ``production_logo.svg`` (desk tile, app
  before a crop is chosen) and ``production_logo_loader.svg`` (splash).
* every other module is a crop's own scene, keyed by crop_key:
  ``production_logo_<crop_key>.svg`` and ``production_logo_<crop_key>_loader.svg``.
  The app sidebar and the splash switch to it once that crop is open.

Every desk-tile SVG is also copied to frontend/src/assets for ProductionMark.tsx.
"""

from __future__ import annotations

import importlib
import json
import pkgutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import logo_scenes  # noqa: E402

APP = Path(__file__).resolve().parents[1]
ROOT = APP / "upandecnp" / "public" / "images"
FRONTEND_ASSETS = APP / "frontend" / "src" / "assets"

# -- artwork (689 x 689, the PNG's own canvas) --------------------------------

ARROW = """<g class="arrow">
    <g transform="translate(169 165)">
      <path fill="#625d59" d="M0 0 H272 V85 H0 Z"/>
      <path fill="#45433f" d="M272 0 H359 V364 H272 Z"/>
      <path fill="#1a1917" d="M246 85 H272 V161 L246 187 Z"/>
      <path fill="#45433f" d="M198 85 H246 V187 L69 364 H0 V283 Z"/>
    </g>
  </g>"""


def body(scene, rest_hidden: bool) -> str:
    hide = ' opacity="0"' if rest_hidden else ""
    return f"""  <clipPath id="cnp-disc"><circle cx="344.5" cy="344.5" r="336"/></clipPath>
  <!-- the white disc of upande_logo.png, with its thin dark rim -->
  <circle cx="344.5" cy="344.5" r="340" fill="#ffffff" stroke="#1c1b19" stroke-opacity=".3" stroke-width="7"/>
  <g clip-path="url(#cnp-disc)">
  <g class="scene"{hide}>
  <g transform="{scene.SCENE_TRANSFORM}">
  {scene.SCENE}
  </g>
  </g>
  </g>
  {ARROW}
"""


# -- motion (shared by every scene) -------------------------------------------
# Each entry: selector, transform-origin (view-box px), keyframes [offset, props].
# ENTER runs 0 -> 1 on hover (and back on leave); a scene's LOOP is its story.

ARROW_HOME = "translate(0px, 0px) scale(1)"
ARROW_GONE = "translate(0px, 0px) scale(0)"

ENTER = [
    # The arrow shrinks into the centre of the disc and fades, so the scene has the whole
    # disc; on leave it grows back out of the centre.
    (".arrow", "348.5px 347px", [
        (0, {"transform": ARROW_HOME, "opacity": 1}),
        (0.45, {"transform": ARROW_GONE, "opacity": 0}),
        (1, {"transform": ARROW_GONE, "opacity": 0}),
    ]),
    (".scene", None, [
        (0, {"opacity": 0}),
        (0.2, {"opacity": 1}),
        (1, {"opacity": 1}),
    ]),
]

# One splash pass: enter 0-18 %, the scene round 18-82 %, back out 82-100 %. The splash
# loader and the hover motion both derive their timing from this single cycle.
CYCLE_MS = 4000
ENTER_PCT, EXIT_PCT = 18.0, 82.0
ENTER_MS = round(CYCLE_MS * ENTER_PCT / 100)                    # 720; leave reverses in the same time
LOOP_MS = round(CYCLE_MS * (EXIT_PCT - ENTER_PCT) / 100)        # 2560
EASE = "cubic-bezier(.3,.7,.2,1)"


# -- emit ---------------------------------------------------------------------

def _css_props(props: dict) -> str:
    out = []
    for k, v in props.items():
        name = {"strokeDashoffset": "stroke-dashoffset", "strokeWidth": "stroke-width"}.get(k, k)
        out.append(f"{name}: {v}")
    return "; ".join(out)


def _origin(origin: str) -> tuple[str, str]:
    """"fill-box|50% 100%" → (box, origin); a bare origin is in view-box px."""
    box, _, at = origin.rpartition("|")
    return (box or "view-box", at)


def _origin_rules(tracks) -> list[str]:
    rules = []
    for sel, origin, _ in tracks:
        if origin:
            box, at = _origin(origin)
            rules.append(f"    {sel} {{ transform-box: {box}; transform-origin: {at}; }}")
    return rules


def loader_css(loop, iterations: str = "infinite") -> str:
    """One cycle: enter (0–18%), the round (18–82%), back out (82–100%)."""
    # One full pass (arrow in, the scene, arrow back out) in the 4 s the splash is held for.
    cycle_ms = CYCLE_MS
    a, b = ENTER_PCT, EXIT_PCT
    lines = ["  <style>"]
    lines += _origin_rules(ENTER + loop)
    keyframes = []
    for i, (sel, _o, frames) in enumerate(ENTER):
        name = f"cnp-in-{i}"
        steps = {}
        for off, props in frames:
            steps[round(off * a, 2)] = props
            steps[round(100 - off * (100 - b), 2)] = props
        keyframes.append((sel, name, sorted(steps.items())))
    for i, (sel, _o, frames) in enumerate(loop):
        name = f"cnp-round-{i}"
        first = frames[0][1]
        steps = {0.0: first}
        for off, props in frames:
            steps[round(a + off * (b - a), 2)] = props
        steps[100.0] = first
        keyframes.append((sel, name, sorted(steps.items())))
    for sel, name, _ in keyframes:
        lines.append(f"    {sel} {{ animation: {name} {cycle_ms}ms {EASE} {iterations} both; }}")
    for _sel, name, steps in keyframes:
        lines.append(f"    @keyframes {name} {{")
        for pct, props in steps:
            lines.append(f"      {pct:g}% {{ {_css_props(props)}; }}")
        lines.append("    }")
    lines.append("    @media (prefers-reduced-motion: reduce) {")
    lines.append("      .arrow, .scene, .scene * { animation: none !important; }")
    lines.append("      .scene { opacity: 0; }")
    lines.append("    }")
    lines.append("  </style>")
    return "\n".join(lines)



def motion_json(loop, loop_ms) -> str:
    def tracks(t):
        return [
            {
                "sel": sel,
                "box": _origin(origin)[0] if origin else None,
                "origin": _origin(origin)[1] if origin else None,
                "frames": [dict(offset=o, **p) for o, p in frames],
            }
            for sel, origin, frames in t
        ]

    return json.dumps(
        {"enterMs": ENTER_MS, "loopMs": loop_ms, "ease": EASE, "enter": tracks(ENTER), "loop": tracks(loop)},
        separators=(",", ":"),
    )


HEAD = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 689 689" width="689" height="689" role="img" aria-label="{label}">'


def check(key: str, tracks) -> None:
    """Browsers reject (and the app used to crash on) keyframes whose offsets go backwards."""
    for sel, _origin, frames in tracks:
        offs = [o for o, _ in frames]
        if any(o < 0 or o > 1 for o in offs) or any(b < a for a, b in zip(offs, offs[1:])):
            raise SystemExit(f"{key}: {sel} offsets out of order: {offs}")


def write(key: str, scene) -> None:
    """One mark for the app: cnp_logo.svg (desk tile / apps screen: plays once, rests as the Upande mark),
    cnp_logo_loader.svg (the splash: the scene on a loop) and the hover copy for the app's own mark."""
    check(key, ENTER + scene.LOOP)
    stem = "cnp_logo"
    hover = "\n".join([
        HEAD.format(label=scene.LABEL),
        "  <!-- Generated by scripts/build_cnp_logo.py from logo_scenes — edit there.",
        "       At rest this is the Upande mark; the scene plays on hover. -->",
        f'  <metadata id="cnp-motion">{motion_json(scene.LOOP, LOOP_MS)}</metadata>',
        body(scene, rest_hidden=True) + "</svg>",
        "",
    ])
    (FRONTEND_ASSETS / f"{stem}.svg").write_text(hover)
    loader = "\n".join([
        HEAD.format(label=f"Upande {scene.LABEL}"),
        "  <!-- Generated by scripts/build_cnp_logo.py from logo_scenes — edit there.",
        "       The splash loader: the scene on a loop (in, the story, out). Pure CSS. -->",
        loader_css(scene.LOOP),
        body(scene, rest_hidden=False) + "</svg>",
        "",
    ])
    (ROOT / f"{stem}_loader.svg").write_text(loader)
    (FRONTEND_ASSETS / f"{stem}_loader.svg").write_text(loader)
    once = "\n".join([
        HEAD.format(label=scene.LABEL),
        "  <!-- Generated by scripts/build_cnp_logo.py from logo_scenes — edit there.",
        "       Plays once on load and rests as the plain Upande mark. Pure CSS, no script;",
        "       with reduced motion only the resting mark is shown. -->",
        loader_css(scene.LOOP, "1"),
        body(scene, rest_hidden=False) + "</svg>",
        "",
    ])
    (ROOT / f"{stem}.svg").write_text(once)
    print("wrote", stem)


def main():
    ROOT.mkdir(parents=True, exist_ok=True)
    FRONTEND_ASSETS.mkdir(parents=True, exist_ok=True)
    write("nutrition", importlib.import_module("logo_scenes.nutrition"))


if __name__ == "__main__":
    main()
