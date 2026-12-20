#!/usr/bin/env python3
"""Generate the 50-level htb-campaign pack (version 3)."""

from __future__ import annotations

import json
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[2]
OUT_PATHS = [
    ROOT / "web" / "data" / "levels.json",
    ROOT / "mobile" / "apps" / "htb_app" / "assets" / "levels.json",
]

GRID = {
    "cols": 3,
    "rows": 3,
    "points": [[4, 3, 4], [6, 5, 6], [10, 8, 10]],
}

# row 0 = bottom (goal line row in game UI)
MASKS: list[list[list[int]]] = [
    [[1, 1, 1], [1, 1, 1], [1, 1, 1]],  # 1 full
    [[1, 1, 1], [1, 1, 1], [0, 1, 0]],  # 2
    [[1, 0, 1], [0, 0, 0], [1, 0, 1]],  # 3 corners
    [[0, 1, 0], [1, 1, 1], [0, 1, 0]],  # 4 cross
    [[1, 1, 0], [1, 1, 0], [1, 0, 0]],  # 5 left heavy
    [[0, 1, 1], [0, 1, 1], [0, 0, 1]],  # 6 right heavy
    [[1, 0, 0], [1, 1, 0], [0, 1, 0]],  # 7
    [[0, 0, 1], [0, 1, 1], [0, 1, 0]],  # 8
    [[0, 0, 0], [1, 1, 1], [0, 0, 0]],  # 9 middle band
    [[1, 0, 1], [1, 0, 1], [0, 0, 0]],  # 10 bottom corners
    [[0, 1, 0], [0, 1, 0], [1, 1, 1]],  # 11 top row
    [[0, 0, 0], [0, 0, 0], [1, 1, 1]],  # 12 top shelf
    [[1, 1, 0], [0, 1, 0], [0, 0, 1]],  # 13 diagonal
    [[0, 1, 1], [0, 1, 0], [1, 0, 0]],  # 14 anti-diagonal
    [[1, 0, 0], [0, 1, 0], [0, 0, 1]],  # 15 tight diagonal
    [[0, 0, 1], [0, 1, 0], [1, 0, 0]],  # 16
    [[0, 1, 0], [1, 0, 1], [0, 1, 0]],  # 17 plus holes
    [[1, 1, 1], [0, 0, 0], [0, 1, 0]],  # 18 one top center
    [[0, 0, 0], [0, 1, 0], [1, 0, 1]],  # 19 top corners only
    [[1, 0, 1], [0, 1, 0], [0, 0, 0]],  # 20 bottom + center mid
    [[0, 0, 0], [1, 0, 1], [0, 1, 0]],  # 21 mid sides
    [[0, 1, 0], [0, 0, 0], [0, 1, 0]],  # 22 single column
    [[0, 0, 0], [1, 0, 0], [0, 0, 1]],  # 23 bottom wide
    [[1, 0, 0], [0, 0, 0], [0, 0, 1]],  # 24 two bottom corners
    [[0, 0, 0], [0, 1, 1], [1, 0, 0]],  # 25
    [[0, 0, 0], [1, 1, 0], [0, 0, 1]],  # 26
    [[0, 0, 0], [0, 0, 1], [1, 0, 0]],  # 27 one cell bottom-left
    [[0, 0, 0], [0, 0, 0], [0, 1, 0]],  # 28 single top center
    [[0, 0, 0], [0, 0, 0], [1, 0, 0]],  # 29 single top left
    [[0, 0, 0], [0, 0, 0], [0, 0, 1]],  # 30 single top right
    [[0, 0, 0], [1, 0, 0], [0, 0, 0]],  # 31 single mid left
    [[0, 0, 0], [0, 1, 0], [0, 0, 0]],  # 32 single mid center
    [[0, 0, 0], [0, 0, 0], [0, 1, 0]],  # 33 wait that's top - use mid center
    [[0, 0, 0], [0, 0, 1], [0, 0, 0]],  # 34 single mid right
    [[1, 0, 0], [0, 0, 0], [0, 0, 0]],  # 35 single bottom left
    [[0, 0, 0], [0, 0, 0], [1, 1, 0]],  # 36 two top
    [[0, 0, 0], [0, 0, 0], [0, 1, 1]],  # 37 two top right
    [[0, 1, 0], [0, 0, 0], [0, 0, 0]],  # 38 single bottom center
    [[0, 0, 1], [0, 0, 0], [0, 0, 0]],  # 39 single bottom right
    [[0, 0, 0], [0, 0, 0], [1, 0, 1]],  # 40 top corners pair
    [[0, 0, 0], [1, 0, 1], [0, 0, 0]],  # 41 mid pair
    [[1, 0, 1], [0, 0, 0], [0, 0, 0]],  # 42 bottom pair
    [[0, 0, 0], [0, 1, 0], [1, 0, 0]],  # 43 L-shape
    [[0, 0, 0], [0, 1, 0], [0, 0, 1]],  # 44
    [[0, 0, 0], [1, 0, 0], [0, 1, 0]],  # 45
    [[0, 0, 0], [0, 0, 1], [0, 1, 0]],  # 46
    [[0, 0, 0], [0, 0, 0], [1, 0, 0]],  # 47
    [[0, 0, 0], [0, 0, 0], [0, 1, 0]],  # 48 needle (top center)
    [[0, 0, 0], [0, 0, 0], [0, 0, 1]],  # 49
    [[0, 0, 0], [0, 1, 0], [0, 0, 0]],  # 50 mid center finale
]

# Fix duplicate mask 32/33 - index 32 should be mid center
MASKS[32] = [[0, 0, 0], [0, 1, 0], [0, 0, 0]]

NAMES = [
    "Opening Range",
    "Warm-Up Volley",
    "Corner Hunt",
    "Wall Drill",
    "Dead Center",
    "Near Post Peel",
    "Far Corner Vision",
    "Low Driven Lane",
    "Chip Over One",
    "Double Wall",
    "Angled Run-Up",
    "Tight Window",
    "Crossbar Hunter",
    "Bottom Row Siege",
    "Sideline Striker",
    "Keeper's Nightmare",
    "Three-Man Screen",
    "Deep Lie",
    "Offset Penalty",
    "Narrow Gate",
    "High Blocker Maze",
    "Left Foot Special",
    "Right Wing Cut",
    "Under the Bar",
    "Over the Wall",
    "Five Alive",
    "Stampede Defense",
    "Last Inch",
    "Crowded Box",
    "Precision Pass",
    "Olympic Strike",
    "Iron Curtain",
    "Blind Side",
    "Corkscrew",
    "Redemption Arc",
    "Gauntlet Run",
    "Catwalk Finish",
    "Minefield",
    "Sniper's Nest",
    "Final Boss Wall",
    "Championship Calm",
    "Sudden Death",
    "No Margin",
    "Laser Line",
    "The Reckoning",
    "Everest",
    "Needle Eye",
    "Clutch Minute",
    "Last Stand",
    "Hit The Bar",
]

BALL_SPOTS = [
    (0, 11.5, "Penalty Spot"),
    (0, 12.0, "Central Spot"),
    (0, 13.5, "Edge Channel"),
    (-3.2, 14.0, "Left Channel"),
    (2.8, 16.0, "Right Deep"),
    (-1.5, 12.5, "Left Angle"),
    (1.8, 13.0, "Right Angle"),
    (-4.0, 15.0, "Wide Left"),
    (4.2, 14.5, "Wide Right"),
    (0.5, 15.5, "Center Deep"),
    (-5.5, 17.0, "Flank Left"),
    (5.0, 16.5, "Flank Right"),
    (-2.0, 18.0, "Deep Left"),
    (2.5, 17.5, "Deep Right"),
    (0, 19.0, "Edge of Box"),
    (-6.5, 13.5, "Sharp Left"),
    (6.0, 14.0, "Sharp Right"),
    (-1.0, 11.8, "Near Penalty"),
    (1.2, 12.2, "Slight Right"),
    (-3.8, 16.5, "Cut Inside"),
    (3.5, 15.8, "Cut Back"),
    (-7.0, 15.5, "Touchline Left"),
    (7.5, 16.0, "Touchline Right"),
    (0, 14.0, "Deeper Center"),
    (-2.8, 19.5, "Arc Left"),
    (2.2, 19.0, "Arc Right"),
    (-4.5, 12.0, "Half-Volley Left"),
    (4.8, 12.8, "Half-Volley Right"),
    (-0.8, 17.0, "Drift Left"),
    (0.9, 18.5, "Drift Right"),
    (-8.0, 17.5, "Byline Left"),
    (8.0, 18.0, "Byline Right"),
    (-5.2, 20.0, "Deep Wide Left"),
    (5.8, 19.5, "Deep Wide Right"),
    (-3.0, 11.5, "Tight Left"),
    (3.0, 11.5, "Tight Right"),
    (-6.0, 19.0, "Acute Left"),
    (6.5, 19.2, "Acute Right"),
    (0, 16.0, "Central Deep"),
    (-1.8, 20.0, "Box Edge Left"),
    (1.5, 20.0, "Box Edge Right"),
    (-7.5, 18.5, "Final Flank L"),
    (7.0, 18.8, "Final Flank R"),
    (-2.5, 12.0, "Quick Left"),
    (2.8, 12.5, "Quick Right"),
    (-4.0, 18.0, "Long Run L"),
    (4.0, 18.0, "Long Run R"),
    (-0.5, 19.8, "Last Breath"),
    (0.3, 15.0, "Calm Center"),
    (0, 20.0, "Final Spot"),
]


def _wall_line(count: int, tall: bool = False) -> list[dict[str, Any]]:
    base_h = 1.78 if tall else 1.72
    slots = [
        ("P-L", -2.55, 4.0, 0),
        ("P-C", 0.0, 4.0, 1),
        ("P-R", 2.55, 4.0, 2),
    ]
    out = []
    for i in range(min(count, 3)):
        sid, x, z, kit = slots[i]
        out.append({"id": sid, "x": x, "z": z, "h": round(base_h + i * 0.04, 2), "kit": kit})
    return out


def _extra_blockers(n: int, tier: int) -> list[dict[str, Any]]:
    if n <= 0:
        return []
    extras = [
        ("P-RL", -1.35, 6.5, 1.68, 3),
        ("P-RR", 1.35, 6.5, 1.70, 4),
        ("P-DL", -2.1, 7.2, 1.65, 0),
        ("P-DR", 2.1, 7.2, 1.67, 2),
        ("P-MC", 0.0, 7.0, 1.90, 1),
    ]
    h_boost = min(0.35, tier * 0.012)
    result = []
    for i in range(min(n, len(extras))):
        bid, x, z, h, kit = extras[i]
        result.append(
            {
                "id": bid,
                "x": x,
                "z": z,
                "h": round(min(2.05, h + h_boost), 2),
                "kit": kit,
            }
        )
    return result


def blockers_for_level(index: int) -> list[dict[str, Any]]:
    """index 0-based level number."""
    if index == 0:
        return []
    tier = index / 49.0
    if index < 5:
        count = 1 if index == 1 else 2
        return _wall_line(count)
    wall = 3 if index < 20 else 3
    extras = 0
    if index >= 6:
        extras = 1
    if index >= 12:
        extras = 2
    if index >= 22:
        extras = 3
    if index >= 35:
        extras = 4
    if index >= 45:
        extras = 5
    tall = index >= 28
    bl = _wall_line(wall, tall=tall)
    for b in bl:
        b["h"] = round(min(2.05, b["h"] + tier * 0.25), 2)
    bl.extend(_extra_blockers(extras, int(index)))
    # cap unique ids
    return bl[:7] if index < 40 else bl[:8]


def balls_for_level(index: int) -> int:
    if index == 0:
        return 8
    t = index / 49.0
    raw = round(12 - t * 6)  # 12 -> 6
    return max(6, min(12, raw))


def time_for_level(index: int) -> int:
    if index == 0:
        return 90
    t = index / 49.0
    raw = round(120 - t * 60)  # 120 -> 60
    return max(60, min(120, raw))


def build_level(n: int) -> dict[str, Any]:
    i = n - 1
    bx, bz, label = BALL_SPOTS[i]
    level: dict[str, Any] = {
        "id": f"level-{n}",
        "name": NAMES[i],
        "balls": balls_for_level(i),
        "timeLimit": time_for_level(i),
        "ball": {"x": bx, "z": bz, "label": label},
        "allowedCells": MASKS[i],
        "blockers": blockers_for_level(i),
    }
    return level


def validate(pack: dict[str, Any]) -> None:
    assert pack["version"] == 3
    assert len(pack["levels"]) == 50
    for lv in pack["levels"]:
        mask = lv["allowedCells"]
        assert sum(sum(row) for row in mask) >= 1
        assert 6 <= lv["balls"] <= 12
        assert 60 <= lv["timeLimit"] <= 120
        bx, bz = lv["ball"]["x"], lv["ball"]["z"]
        assert -8 <= bx <= 8
        assert 11 <= bz <= 20
        for b in lv["blockers"]:
            assert -3.5 <= b["x"] <= 3.5
            assert 3.5 <= b["z"] <= 8.0
            assert 1.15 <= b["h"] <= 2.05
            assert 0 <= b["kit"] <= 4


def main() -> int:
    pack = {
        "version": 3,
        "packId": "htb-campaign",
        "grid": GRID,
        "levels": [build_level(n) for n in range(1, 51)],
    }
    validate(pack)

    # Level 1 exact spec overrides
    l1 = pack["levels"][0]
    l1.update(
        {
            "name": "Opening Range",
            "balls": 8,
            "timeLimit": 90,
            "ball": {"x": 0, "z": 11.5, "label": "Penalty Spot"},
            "allowedCells": [[1, 1, 1], [1, 1, 1], [1, 1, 1]],
            "blockers": [],
        }
    )

    text = json.dumps(pack, indent=2) + "\n"
    for path in OUT_PATHS:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")
        print(f"Wrote {path}")

    levels = pack["levels"]
    print(f"Level count: {len(levels)}")
    print(f"First: {levels[0]['name']}")
    print(f"Last: {levels[-1]['name']}")
    return 0


if __name__ == "__main__":
    sys.exit(main())