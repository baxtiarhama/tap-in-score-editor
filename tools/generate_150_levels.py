#!/usr/bin/env python3
"""Generate the 150-level Matchday campaign pack (version 7).

v7: wall is always on the ball→target ray (in front of the ball), never
clamped into a wrong side of the goal mouth.
v6: FIFA 9.15 m gap, tighter windows, shorter intro, long/corner FKs.
"""

from __future__ import annotations

import json
import math
import random
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
OUT_PATHS = [
    ROOT / "web" / "data" / "levels.json",
    ROOT / "mobile" / "apps" / "htb_app" / "assets" / "levels.json",
]

RNG = random.Random(15042)

GRID = {
    "cols": 3,
    "rows": 3,
    "points": [[4, 3, 4], [6, 5, 6], [10, 8, 10]],
}

FULL = [[1, 1, 1], [1, 1, 1], [1, 1, 1]]

# Penalty box edge ≈ 16.5 m; goal at z = 0.
INSIDE_Z = (11.2, 15.8)
OUTSIDE_Z = (17.0, 23.5)
LONG_Z = (27.5, 31.5)  # ~30 m free kicks
CORNER_X = (14.5, 17.8)  # outside box, near corner of the penalty area
X_RANGE = (-17.8, 17.8)

# FIFA minimum distance from ball to defensive wall.
WALL_GAP = 9.15
WALL_KIT = 2
WALL_H = 1.82
WALL_SPACING = 0.52  # shoulder-to-shoulder


def clone(mask: list[list[int]]) -> list[list[int]]:
    return [row[:] for row in mask]


def open_count(mask: list[list[int]]) -> int:
    return sum(sum(row) for row in mask)


def cells_open(n: int, prefer: list[tuple[int, int]] | None = None) -> list[list[int]]:
    """Open exactly n cells. Prefer list is (row, col) candidates first."""
    assert 1 <= n <= 9
    pool = prefer[:] if prefer else [(r, c) for r in range(3) for c in range(3)]
    for r, c in [(r, c) for r in range(3) for c in range(3)]:
        if (r, c) not in pool:
            pool.append((r, c))
    RNG.shuffle(pool)
    chosen = pool[:n]
    mask = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    for r, c in chosen:
        mask[r][c] = 1
    return mask


def column_mask(open_col: int, mode: str = "full") -> list[list[int]]:
    """Keep one column open; optionally restrict rows."""
    mask = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
    if mode == "full":
        rows = [0, 1, 2]
    elif mode == "top_mid":
        rows = [1, 2]
    elif mode == "bottom":
        rows = [0]
    elif mode == "top":
        rows = [2]
    elif mode == "mid":
        rows = [1]
    else:
        rows = [0, 1, 2]
    for r in rows:
        mask[r][open_col] = 1
    return mask


def one_column_blocked(blocked_col: int) -> list[list[int]]:
    mask = clone(FULL)
    for r in range(3):
        mask[r][blocked_col] = 0
    return mask


def ball_spot(
    *,
    inside: bool | None,
    bias: float | None = None,
    label: str,
    far: bool = False,
    long_shot: bool = False,
    corner: bool = False,
) -> dict[str, Any]:
    if corner:
        # Outside the box, near a corner of the penalty area.
        side = 1.0 if (bias is None or bias >= 0) else -1.0
        x = round(side * RNG.uniform(*CORNER_X), 2)
        z = round(RNG.uniform(17.2, 21.8), 2)
        return {"x": x, "z": z, "label": label}

    if long_shot:
        z0, z1 = LONG_Z
    elif inside is True:
        z0, z1 = INSIDE_Z
    elif inside is False:
        z0, z1 = OUTSIDE_Z
    else:
        z0, z1 = 11.2, 22.0

    if far and not long_shot:
        z0 = max(z0, (z0 + z1) * 0.55)
    z = round(RNG.uniform(z0, z1), 2)

    if bias is None:
        x = round(RNG.uniform(-8.2, 8.2), 2)
    else:
        span = 8.5 if abs(bias) < 0.9 else 11.5
        x = round(bias * RNG.uniform(2.4, span) + RNG.uniform(-0.6, 0.6), 2)
        x = max(-12.5, min(12.5, x))
    return {"x": x, "z": z, "label": label}


def blocker(i: int, x: float, z: float, h: float, kit: int) -> dict[str, Any]:
    return {
        "id": f"P-{i + 1}",
        "x": round(x, 2),
        "z": round(z, 2),
        "h": round(min(2.05, max(1.15, h)), 2),
        "kit": kit % 5,
    }


def open_target_x(cells: list[list[int]]) -> float:
    """Goal-mouth X of the open scoring window (col centers)."""
    # Goal width 7.32 → column centers at ±2.44 and 0.
    col_x = (-2.44, 0.0, 2.44)
    xs = [col_x[c] for r in range(3) for c in range(3) if cells[r][c]]
    return sum(xs) / len(xs) if xs else 0.0


def wall_blockers_for_ball(
    ball_x: float,
    ball_z: float,
    cells: list[list[int]],
    *,
    count: int = 4,
) -> list[dict[str, Any]]:
    """
    Stand the wall IN FRONT of the ball: on the segment from ball → open target,
    exactly WALL_GAP meters from the ball. Players are spaced perpendicular to
    that shot line (real FK layout) — never snapped into a wrong goal half.
    """
    count = max(4, min(5, count))
    target_x = open_target_x(cells)

    # Direction ball → target on the goal line (z = 0).
    dx = target_x - ball_x
    dz = -ball_z
    dist = math.hypot(dx, dz)
    if dist < 1e-3:
        dist = 1.0
        dx, dz = 0.0, -1.0
    ux, uz = dx / dist, dz / dist

    gap = min(WALL_GAP, max(7.5, dist - 3.5))
    center_x = ball_x + ux * gap
    center_z = ball_z + uz * gap

    # Perpendicular in the pitch plane so the wall faces the ball.
    px, pz = -uz, ux

    spacing = WALL_SPACING if count <= 4 else 0.48
    start = -(count - 1) / 2.0 * spacing

    out: list[dict[str, Any]] = []
    for i in range(count):
        offset = start + i * spacing
        # Tiny stagger along the shot line (not sideways off the ray).
        along = (i % 2) * 0.08 + RNG.uniform(-0.03, 0.03)
        x = center_x + px * offset + ux * along
        z = center_z + pz * offset + uz * along
        z = max(2.8, min(z, ball_z - 6.5))
        out.append(blocker(i, x, z, WALL_H, WALL_KIT))
    return out


def wall_cells_for_side(side: str, variant: int) -> list[list[int]]:
    """Tight far-post window; wall will stand on the ball→window ray."""
    if side == "right":
        open_col = 2
    elif side == "left":
        open_col = 0
    else:
        open_col = 0 if variant % 2 == 0 else 2

    modes = ["top", "top_mid", "mid", "bottom", "top_mid", "top", "mid", "top_mid"]
    mode = modes[variant % len(modes)]
    return column_mask(open_col, mode)


UCL_SITUATIONS = [
    ("Bernabéu Bend", "right", "deep"),
    ("San Siro Whip", "left", "near"),
    ("Anfield Arc", "right", "near"),
    ("Camp Nou Curl", "left", "deep"),
    ("Allianz Angle", "center", "near"),
    ("Emirates Edge", "right", "near"),
    ("Signal Iduna Slice", "left", "deep"),
    ("Parc des Princes Cut", "right", "deep"),
    ("Old Trafford Over", "left", "near"),
    ("Stamford Bridge Lane", "center", "near"),
    ("Allianz Arena Lift", "right", "deep"),
    ("Wanda Metropolitano", "left", "near"),
    ("Johan Cruyff Curve", "right", "near"),
    ("Celtic Park Drive", "left", "deep"),
    ("Porto Dragão Dip", "center", "deep"),
    ("Lisbon Light", "right", "near"),
    ("Istanbul Night", "left", "near"),
    ("Rome Olympic Curl", "right", "deep"),
    ("Milan Derby Wall", "left", "deep"),
    ("Madrid Derby Far", "center", "near"),
    ("Munich Tunnel", "right", "near"),
    ("London Derby Post", "left", "near"),
    ("Paris Night Cap", "right", "deep"),
    ("Turin Tight", "left", "deep"),
    ("Lisbon Edge Box", "center", "near"),
    ("Seville Hot Whip", "right", "near"),
    ("Athens Angle", "left", "near"),
    ("Glasgow Gallop", "right", "deep"),
    ("Budapest Bend", "left", "deep"),
    ("Prague Probe", "center", "near"),
    ("Copenhagen Cut", "right", "near"),
    ("Bruges Break", "left", "near"),
    ("Napoli Needle", "right", "deep"),
    ("Bergamo Bullet", "left", "deep"),
    ("Leipzig Laser", "center", "deep"),
    ("Monaco Margin", "right", "near"),
    ("Nice Night Post", "left", "near"),
    ("Marseille Moment", "right", "deep"),
    ("Lyon Lift", "left", "deep"),
    ("Basel Bend", "center", "near"),
    ("Salzburg Slice", "right", "near"),
    ("Shakhtar Shift", "left", "near"),
    ("Dynamo Dip", "right", "deep"),
    ("Ajax Arc", "left", "deep"),
    ("PSV Probe", "center", "deep"),
    ("Benfica Bite", "right", "near"),
    ("Sporting Snap", "left", "near"),
    ("Feyenoord Far", "right", "deep"),
    ("Celtic Curl II", "left", "deep"),
    ("Final Whistle UCL", "center", "near"),
]


def name_for(n: int) -> str:
    early = [
        "Box Opener",
        "Inside Warm-Up",
        "Penalty Canvas",
        "Close Range Drill",
        "Edge Channel",
        "Deep Warm-Up",
        "Wide First Touch",
        "Outside Opener",
        "Soft Screen L",
        "Soft Screen R",
        "Pocket Window",
        "Near Post Soft",
        "Far Post Soft",
        "Thin Outside Wall",
        "Single Window L",
        "Single Window R",
        "Needle Eye Mid",
        "Tight Bottom Gate",
        "Top Shelf Only",
        "Two-Cell Diagonal",
        "Left Column Shut",
        "Right Column Shut",
        "Curve Corner L",
        "Curve Corner R",
    ]
    if n <= 24:
        return early[n - 1]
    if 25 <= n <= 74:
        sit = UCL_SITUATIONS[(n - 25) % len(UCL_SITUATIONS)]
        return sit[0]
    late = [
        "Champions Night 1",
        "Quarter-Final Edge",
        "Semi-Final Whip",
        "Final Rehearsal",
        "Away Leg Curl",
        "Home Leg Drive",
        "Stoppage Time",
        "Extra-Time Needle",
        "Aggregate Margin",
        "Var Check Lane",
        "Night in Madrid",
        "Night in Milan",
        "Night in Munich",
        "Night in London",
        "Night in Paris",
        "Istanbul Remake",
        "Lisbon Remake",
        "Rome Remake",
        "Manchester Remake",
        "Barcelona Remake",
        "Deep Free-Kick 1",
        "Deep Free-Kick 2",
        "Wide Free-Kick 1",
        "Wide Free-Kick 2",
        "Central Free-Kick",
        "Wall Jump Trap",
        "Second Wall Line",
        "Keeper Blind Spot",
        "Far Post Only",
        "Near Post Only",
        "Top Corner UCL",
        "Bottom Corner UCL",
        "Over the Wall UCL",
        "Under the Jump",
        "Left Foot Special",
        "Right Foot Special",
        "Inswinging Arc",
        "Outswinging Arc",
        "Dummy Run Cover",
        "Four-Man Wall",
        "Five-Man Wall",
        "Narrow Angle UCL",
        "Acute Touchline",
        "D-Box Edge",
        "Just Outside",
        "Twenty-Five Yard",
        "Thirty Yard Bomb",
        "Corner Flag Whip",
        "Far Corner Arc",
        "Long Corner Drive",
        "Touchline Thirty",
        "Box Edge Angle",
        "Wide Thirty Bomb",
        "Near Flag Curl",
        "Opposite Flag Slice",
        "Clutch Minute",
        "UCL Finale",
        "Final Night Curve",
        "Last Kick Glory",
        "Championship Wall",
        "Title Decider",
        "Extra Time Bomb",
        "Penalty Arc Duel",
        "Stoppage Bomb",
        "Night Whistle",
        "Silverware Spot",
        "Legend Free-Kick",
        "Archive Curl",
        "Museum Piece",
        "Crowd Roar FK",
        "Floodlight Thirty",
        "Corner Thunder",
        "Walk-Off Whip",
    ]
    return late[n - 75] if n - 75 < len(late) else f"Matchday {n}"


def build_1_24(n: int) -> dict[str, Any]:
    """Compressed cell-only intro (was 60 levels)."""
    balls = 5
    time_limit = 60

    if 1 <= n <= 4:
        biases = [0.0, -0.7, 0.7, -1.0]
        ball = ball_spot(
            inside=True,
            bias=biases[n - 1],
            label=["Penalty Spot", "Left Inside", "Right Inside", "Far Left Box"][n - 1],
            far=n >= 4,
        )
        return level(n, name_for(n), balls, time_limit, ball, FULL, [])

    if 5 <= n <= 8:
        biases = [0.0, -0.8, 0.8, 1.0]
        ball = ball_spot(
            inside=False,
            bias=biases[n - 5],
            label=["Edge Center", "Left Outside", "Right Outside", "Deep Right"][n - 5],
            far=n >= 7,
        )
        return level(n, name_for(n), balls, time_limit, ball, FULL, [])

    if 9 <= n <= 14:
        bias = [-1, 1, -0.5, 0.5, 0, 0.8][n - 9]
        ball = ball_spot(inside=(n <= 11), bias=bias, label=f"Cell Lane {n - 8}")
        soft_masks = [
            [[1, 1, 1], [1, 0, 1], [1, 1, 1]],
            [[1, 1, 0], [1, 1, 0], [1, 1, 1]],
            [[0, 1, 1], [0, 1, 1], [1, 1, 1]],
            [[1, 1, 1], [1, 1, 1], [0, 1, 0]],
            [[1, 0, 1], [1, 1, 1], [1, 0, 1]],
            [[1, 1, 1], [0, 1, 0], [1, 1, 1]],
        ]
        return level(n, name_for(n), balls, time_limit, ball, soft_masks[n - 9], [])

    if 15 <= n <= 20:
        n_open = 1 if n <= 17 else 2
        prefer_sets = [
            [(2, 0)],
            [(2, 2)],
            [(1, 1)],
            [(2, 0), (0, 2)],
            [(2, 2), (0, 0)],
            [(1, 0), (1, 2)],
        ]
        mask = cells_open(n_open, prefer_sets[n - 15])
        open_cols = [c for r in range(3) for c in range(3) if mask[r][c]]
        avg_c = sum(open_cols) / len(open_cols)
        bias = (avg_c - 1) * 1.1
        ball = ball_spot(inside=True, bias=bias, label=f"Tight Angle {n - 14}")
        return level(n, name_for(n), balls, time_limit, ball, mask, [])

    # 21–24: one column shut + curve angles
    blocked = [0, 2, 0, 2][n - 21]
    mask = one_column_blocked(blocked)
    bias = -0.95 if blocked == 0 else 0.95
    ball = ball_spot(
        inside=(n <= 22),
        bias=bias,
        label=("Curve Inside" if n <= 22 else "Curve Outside") + f" {n - 20}",
        far=True,
    )
    return level(n, name_for(n), balls, time_limit, ball, mask, [])


def build_fk(
    n: int,
    *,
    title: str,
    side: str,
    deep: bool,
    long_shot: bool = False,
    corner: bool = False,
    wall_count: int | None = None,
    variant: int = 0,
) -> dict[str, Any]:
    bias_map = {"left": -1.0, "right": 1.0, "center": 0.0}
    bias = bias_map.get(side, 0.0)
    if side == "center" and not corner:
        bias = RNG.choice([-0.35, 0.35, 0.0])

    ball = ball_spot(
        inside=False,
        bias=bias if not corner else (1.0 if side == "right" else -1.0),
        label=f"FK {title}",
        far=deep and not long_shot,
        long_shot=long_shot,
        corner=corner,
    )
    if not long_shot and not corner and ball["z"] < 17.0:
        ball["z"] = round(RNG.uniform(17.2, 22.0), 2)

    # Open window on the kick side; wall stands on ball → window ray.
    cells = wall_cells_for_side(side if side != "center" else RNG.choice(["left", "right"]), variant)
    count = wall_count if wall_count is not None else 4 + (variant % 2)  # 4–5
    bl = wall_blockers_for_ball(ball["x"], ball["z"], cells, count=count)

    return level(n, title, 8, 90, ball, cells, bl)


def build_25_74(n: int) -> dict[str, Any]:
    """Main free-kick band with proper wall distance + some long/corner spots."""
    idx = n - 25
    title, side, depth = UCL_SITUATIONS[idx % len(UCL_SITUATIONS)]
    deep = depth == "deep"

    # Sprinkle longer bombs and near-corner free kicks through the band.
    long_shot = idx % 11 == 7
    corner = (not long_shot) and (idx % 9 == 4)
    if long_shot:
        title = f"{title} · 30m"
    elif corner:
        title = f"{title} · Flag"

    return build_fk(
        n,
        title=title,
        side=side,
        deep=deep,
        long_shot=long_shot,
        corner=corner,
        variant=idx,
    )


def build_75_150(n: int) -> dict[str, Any]:
    idx = n - 75
    situations = [
        # (bias_side, deep, wall_side, mode, wall_count, long, corner)
        ("right", True, "left", "top_mid", 4, False, False),
        ("left", True, "right", "top_mid", 4, False, False),
        ("center", False, "center", "top", 5, False, False),
        ("right", False, "left", "bottom", 4, False, False),
        ("left", False, "right", "bottom", 4, False, False),
        ("right", True, "left", "top", 4, True, False),  # 30m
        ("left", True, "right", "top", 4, True, False),
        ("right", True, "left", "full", 4, False, True),  # corner
        ("left", True, "right", "full", 4, False, True),
        ("center", True, "center", "top_mid", 5, True, False),
        ("right", False, "left", "mid", 4, False, True),
        ("left", False, "right", "mid", 4, False, True),
        ("right", True, "left", "top_mid", 5, True, False),
        ("left", True, "right", "top_mid", 5, True, False),
        ("center", True, "center", "top", 5, False, False),
    ]
    template = situations[idx % len(situations)]
    bias_side, deep, _wall_side, mode, wall_count, long_shot, corner = template

    # Scoring window on the kick side — wall sits on ball → window.
    if bias_side == "right":
        open_col = 2
    elif bias_side == "left":
        open_col = 0
    else:
        open_col = [0, 2, 0, 2, 0][idx % 5]

    if idx % 7 == 6:
        mode = "bottom"

    mask = column_mask(open_col, mode)
    if idx % 5 == 0 and mode != "full":
        mask[1][open_col] = 1

    bias = {"left": -1.0, "right": 1.0, "center": 0.0}[bias_side]
    ball = ball_spot(
        inside=False,
        bias=bias if not corner else (1.0 if bias_side == "right" else -1.0),
        label=f"UCL Spot {idx + 1}",
        far=deep and not long_shot,
        long_shot=long_shot,
        corner=corner,
    )
    if not long_shot and not corner and ball["z"] < 17.0:
        ball["z"] = round(17.0 + (idx % 5) * 0.8, 2)

    bl = wall_blockers_for_ball(ball["x"], ball["z"], mask, count=wall_count)
    for b in bl:
        b["kit"] = WALL_KIT
        b["h"] = WALL_H

    return level(n, name_for(n), 8, 90, ball, mask, bl)


def level(
    n: int,
    name: str,
    balls: int,
    time_limit: int,
    ball: dict[str, Any],
    cells: list[list[int]],
    blockers: list[dict[str, Any]],
) -> dict[str, Any]:
    assert open_count(cells) >= 1, f"level {n} has no open cells"
    return {
        "id": f"level-{n}",
        "name": name,
        "balls": balls,
        "timeLimit": time_limit,
        "ball": ball,
        "allowedCells": cells,
        "blockers": blockers,
    }


def build_pack() -> dict[str, Any]:
    levels = []
    for n in range(1, 151):
        if n <= 24:
            levels.append(build_1_24(n))
        elif n <= 74:
            levels.append(build_25_74(n))
        else:
            levels.append(build_75_150(n))
    return {
        "version": 7,
        "packId": "htb-campaign-150",
        "grid": GRID,
        "levels": levels,
    }


def validate(pack: dict[str, Any]) -> None:
    assert pack["version"] == 7
    assert len(pack["levels"]) == 150
    for i, lv in enumerate(pack["levels"], start=1):
        assert lv["id"] == f"level-{i}"
        assert open_count(lv["allowedCells"]) >= 1
        bx, bz = lv["ball"]["x"], lv["ball"]["z"]
        assert X_RANGE[0] - 0.2 <= bx <= X_RANGE[1] + 0.2
        assert 11.0 <= bz <= 32.5
        assert 1 <= lv["balls"] <= 30
        assert 30 <= lv["timeLimit"] <= 180
        if lv["blockers"]:
            # Wall centroid must sit on / near the ball→open-target ray.
            tx = open_target_x(lv["allowedCells"])
            cx = sum(b["x"] for b in lv["blockers"]) / len(lv["blockers"])
            cz = sum(b["z"] for b in lv["blockers"]) / len(lv["blockers"])
            dist = math.hypot(tx - bx, -bz)
            ux, uz = (tx - bx) / dist, (-bz) / dist
            # Expected point ~9.15 m from ball along the ray.
            ex, ez = bx + ux * WALL_GAP, bz + uz * WALL_GAP
            off = math.hypot(cx - ex, cz - ez)
            assert off < 1.25, f"level {i} wall off ray by {off:.2f}m"
            gap = math.hypot(bx - cx, bz - cz)
            assert 7.0 <= gap <= 11.5, f"level {i} wall gap {gap:.2f}m (want ~9.15)"
        for b in lv["blockers"]:
            assert -18.0 <= b["x"] <= 18.0
            assert 2.5 <= b["z"] <= 26.0
            assert 1.15 <= b["h"] <= 2.05
            assert 0 <= b["kit"] <= 4

        if i <= 24:
            assert lv["balls"] <= 5
            assert lv["timeLimit"] <= 60
            assert lv["blockers"] == [], f"level {i} must have no player blockers"
        else:
            assert lv["balls"] == 8
            assert lv["timeLimit"] == 90
            assert len(lv["blockers"]) >= 3
            kits = {b["kit"] for b in lv["blockers"]}
            heights = {b["h"] for b in lv["blockers"]}
            assert len(kits) == 1
            assert len(heights) == 1
            assert bz >= 16.5

        if 1 <= i <= 4:
            assert bz <= 16.0
        if 5 <= i <= 8:
            assert bz >= 16.5
        if 9 <= i <= 14:
            assert open_count(lv["allowedCells"]) < 9
        if 15 <= i <= 20:
            assert 1 <= open_count(lv["allowedCells"]) <= 2
        if 21 <= i <= 24:
            cols_open = [
                any(lv["allowedCells"][r][c] for r in range(3)) for c in range(3)
            ]
            assert cols_open.count(False) == 1


def main() -> int:
    pack = build_pack()
    validate(pack)
    text = json.dumps(pack, indent=2) + "\n"
    for path in OUT_PATHS:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        print(f"Wrote {path} ({len(pack['levels'])} levels, v{pack['version']})")

    # Sample geometry checks for the user-facing fixes.
    samples = [25, 32, 40, 80, 100, 120, 140]
    for i in samples:
        lv = pack["levels"][i - 1]
        bl = lv["blockers"]
        if not bl:
            continue
        gaps = [lv["ball"]["z"] - b["z"] for b in bl]
        xs = [b["x"] for b in bl]
        print(
            f"  L{i}: ball=({lv['ball']['x']:.1f},{lv['ball']['z']:.1f}) "
            f"wall_z≈{sum(b['z'] for b in bl)/len(bl):.1f} "
            f"gap≈{sum(gaps)/len(gaps):.2f}m "
            f"x=[{min(xs):.1f}..{max(xs):.1f}] "
            f"n={len(bl)} {lv['name']}"
        )

    for a, b, label in [
        (1, 24, "cell intro (no players)"),
        (25, 74, "FK walls @ 9.15m"),
        (75, 150, "UCL + long/corner"),
    ]:
        sample = pack["levels"][a - 1]
        print(
            f"  {a:>3}–{b:<3} {label}: e.g. {sample['name']} "
            f"balls={sample['balls']} t={sample['timeLimit']}s "
            f"opens={open_count(sample['allowedCells'])} blockers={len(sample['blockers'])}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
