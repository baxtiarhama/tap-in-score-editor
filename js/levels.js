/**
 * Tap In Score — level pack model, game geometry and checks.
 *
 * Everything here mirrors the Flutter app, so what the editor shows is what
 * the game does: hit_the_bar_core (level_pack, blocker_body, goal_grid,
 * physics_constants) and htb_app/lib/game/camera_director.dart.
 *
 * Coordinates in metres: goal line z = 0, +z towards the taker, x = 0 centre,
 * +x to the taker's right.
 */
(function (root) {
  'use strict';

  const GAME = {
    goalWidth: 7.32,
    goalHeight: 2.44,
    goalDepth: 2.2,
    pitchHalfW: 34,
    halfLen: 52.5,
    penaltySpot: 11,
    ballRadius: 0.156,
    blockerDepth: 0.30,
    minHeight: 1.80,
    maxHeight: 1.94,
    /** LevelDto.maxKeeperX: as far from the middle as the keeper may stand. */
    keeperMax: 3.1,
    keeperHeight: 1.96,
  };

  const DEFAULT_POINTS = [[4, 3, 4], [6, 5, 6], [10, 8, 10]];

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const num = (v, fallback) => (v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback);
  const round = (v) => Math.round(v * 1000) / 1000;

  /** Collision width the game gives a player of height h. */
  const blockerWidth = (h) => clamp(0.38 + (h - 1.6) * 0.12, 0.34, 0.5);

  function grid3(source, value) {
    return [0, 1, 2].map((r) => [0, 1, 2].map((c) => value(source && source[r] && source[r][c], r, c)));
  }

  /** Returns a clean copy. Unknown fields are kept as they are. */
  function normalize(raw) {
    if (!raw || !Array.isArray(raw.levels) || !raw.levels.length) {
      throw new Error('This file has no levels[] list.');
    }
    const data = JSON.parse(JSON.stringify(raw));
    data.version = Math.max(0, Math.round(num(data.version, 1)));
    data.packId = data.packId || 'htb-campaign';
    data.grid = Object.assign({}, data.grid, {
      cols: 3,
      rows: 3,
      points: grid3(data.grid && data.grid.points, (v, r, c) => num(v, DEFAULT_POINTS[r][c])),
    });
    data.levels.forEach((level, i) => {
      level.id = level.id || `level-${i + 1}`;
      level.name = level.name || `Level ${i + 1}`;
      level.balls = clamp(Math.round(num(level.balls, 8)), 1, 30);
      level.timeLimit = clamp(Math.round(num(level.timeLimit, 90)), 30, 180);
      level.keeper = level.keeper === true;
      // Set by hand; without it the keeper finds his own place.
      if (typeof level.keeperX === 'number' && Number.isFinite(level.keeperX)) {
        level.keeperX = clamp(level.keeperX, -GAME.keeperMax, GAME.keeperMax);
      } else {
        delete level.keeperX;
      }
      const ball = level.ball || {};
      level.ball = Object.assign({}, ball, {
        x: num(ball.x, 0),
        z: num(ball.z, GAME.penaltySpot),
        label: ball.label || 'Spot',
      });
      level.allowedCells = grid3(level.allowedCells, (v) => (v === 0 || v === false ? 0 : 1));
      level.blockers = (Array.isArray(level.blockers) ? level.blockers : []).map((b, n) =>
        Object.assign({}, b, {
          id: b.id || `P-${n + 1}`,
          x: num(b.x, 0),
          z: num(b.z, 4),
          h: clamp(num(b.h, 1.85), GAME.minHeight, GAME.maxHeight),
          kit: Math.round(num(b.kit, n % 5)),
        }));
    });
    return data;
  }

  function serialize(data) {
    return JSON.stringify(normalize(data), (key, value) =>
      (key === 'x' || key === 'z' || key === 'h' || key === 'keeperX') && typeof value === 'number' ? round(value) : value, 2);
  }

  /** Where the keeper waits: as placed, or the same sum as Goalkeeper.homeFor in the game. */
  function keeperSpot(level) {
    if (level.keeperX != null) return { x: level.keeperX, z: 0.42 };
    let sum = 0;
    let n = 0;
    level.allowedCells.forEach((row) => row.forEach((open, c) => {
      if (open) { sum += ((c - 1) * GAME.goalWidth) / 3; n++; }
    }));
    const range = Math.max(1, Math.hypot(level.ball.x, level.ball.z));
    let x = (n ? (0.3 * sum) / n : 0) + (0.9 * level.ball.x) / range;
    // He leaves the side the wall covers and minds the other one.
    const wall = level.blockers.filter((b) =>
      level.ball.z > b.z && Math.hypot(b.x - level.ball.x, b.z - level.ball.z) <= 9.8);
    if (wall.length > 1) {
      const hidden = wall.reduce((t, b) =>
        t + level.ball.x + ((b.x - level.ball.x) * level.ball.z) / (level.ball.z - b.z), 0);
      x -= clamp((0.25 * hidden) / wall.length, -0.8, 0.8);
    }
    return { x: Math.round(x * 10) / 10, z: 0.42 };
  }

  /**
   * How far the open part of the goal reaches from the keeper, in metres.
   * Measured in the game against the best keeper: under 3 m he gets to nearly
   * everything, over 4.8 m there is a side he cannot reach.
   */
  function keeperGap(level) {
    const x = keeperSpot(level).x;
    let gap = 0;
    level.allowedCells.forEach((row) => row.forEach((open, c) => {
      if (!open) return;
      const left = -GAME.goalWidth / 2 + (c * GAME.goalWidth) / 3;
      gap = Math.max(gap, Math.abs(left - x), Math.abs(left + GAME.goalWidth / 3 - x));
    }));
    return gap;
  }

  function uniqueId(levels) {
    const used = new Set(levels.map((l) => l.id));
    let n = levels.length + 1;
    while (used.has(`level-${n}`)) n++;
    return `level-${n}`;
  }

  /** Problems with one level: [{ error: bool, text }]. */
  function checkLevel(level, duplicateIds) {
    const out = [];
    const { ball, blockers } = level;
    const add = (text, error) => out.push({ text, error: !!error });
    if (duplicateIds && duplicateIds.has(level.id)) add(`Two levels share the id "${level.id}"`, true);
    if (!level.allowedCells.some((row) => row.some(Boolean))) add('Every goal cell is closed, so nobody can score', true);
    if (ball.z <= 0 || Math.abs(ball.x) > GAME.pitchHalfW || ball.z > GAME.halfLen) add('Ball is off the pitch', true);
    const range = Math.hypot(ball.x, ball.z);
    const gap = level.keeper && level.keeperX != null ? keeperGap(level) : 0;
    if (gap && gap < 3) add('The goalkeeper can reach every open cell from where you put him, so this is close to impossible on Ultimate');
    if (blockers.some((b) => b.z < 5.5)) add('A player stands on or near the goal line; only the goalkeeper does that at a free kick');
    if (ball.z > 0 && ball.z < 16.5 && Math.abs(ball.x) < 20.16 && !(ball.x === 0 && ball.z === GAME.penaltySpot)) add('A free kick inside the box would be a penalty');
    blockers.forEach((b, i) => {
      if (Math.hypot(b.x - ball.x, b.z - ball.z) < 1) add(`${b.id} is less than 1 m from the ball`);
      else if (Math.hypot(b.x, b.z) > range) add(`${b.id} is further from goal than the ball`);
      for (let j = i + 1; j < blockers.length; j++) {
        const o = blockers[j];
        if (Math.abs(o.x - b.x) < (blockerWidth(o.h) + blockerWidth(b.h)) / 2 - 0.02 &&
            Math.abs(o.z - b.z) < GAME.blockerDepth - 0.02) {
          add(`${b.id} and ${o.id} overlap`);
        }
      }
    });
    return out;
  }

  function duplicateIds(levels) {
    const seen = new Set();
    const twice = new Set();
    levels.forEach((l) => (seen.has(l.id) ? twice : seen).add(l.id));
    return twice;
  }

  // ---- The game's camera (CameraDirector._home) ----

  const TIGHT = Math.tan((15 * Math.PI) / 180);
  const WIDE = Math.tan((53 * Math.PI) / 360);
  const CAMERA_HEIGHT = 3.4;

  function camera(spot) {
    const range = Math.max(0.5, Math.hypot(spot.x, spot.z));
    const toX = spot.x / range;
    const toZ = spot.z / range;
    let back = 7;
    let tanHalf = WIDE;
    let tilt = 0;
    for (let i = 0; i < 6; i++) {
      const ground = range + back;
      const seen = Math.max(3.9, GAME.goalWidth * Math.abs(toZ));
      tanHalf = clamp(seen / (ground * 0.57), TIGHT, WIDE);
      tilt = Math.atan((CAMERA_HEIGHT - GAME.goalHeight / 2) / ground) + Math.atan(0.28 * tanHalf);
      const drop = tilt + Math.atan(0.5 * tanHalf);
      back = clamp((CAMERA_HEIGHT - GAME.ballRadius) / Math.tan(drop), 4.5, 13);
    }
    const ground = range + back;
    return {
      eye: [toX * ground, CAMERA_HEIGHT, toZ * ground],
      look: [0, CAMERA_HEIGHT - ground * Math.tan(tilt), 0],
      tanHalf,
    };
  }

  /** Perspective projection into a width × height screen. Points are [x, y, z]. */
  function projector(cam, width, height) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const unit = (a) => {
      const l = Math.hypot(a[0], a[1], a[2]) || 1;
      return [a[0] / l, a[1] / l, a[2] / l];
    };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const forward = unit(sub(cam.look, cam.eye));
    const right = unit(cross(forward, [0, 1, 0]));
    const up = cross(right, forward);
    const halfH = cam.tanHalf;
    const halfW = (halfH * width) / height;
    const depthOf = (p) => dot(sub(p, cam.eye), forward);
    const screen = (p) => {
      const d = sub(p, cam.eye);
      const depth = dot(d, forward);
      return [
        (dot(d, right) / (depth * halfW) * 0.5 + 0.5) * width,
        (0.5 - (dot(d, up) / (depth * halfH)) * 0.5) * height,
      ];
    };
    return { screen, depthOf };
  }

  root.HTB = root.HTB || {};
  root.HTB.Levels = {
    GAME, normalize, serialize, uniqueId, checkLevel, duplicateIds, blockerWidth, keeperSpot, keeperGap, camera, projector, clamp, round,
  };
  if (typeof module !== 'undefined') module.exports = root.HTB.Levels;
})(typeof window !== 'undefined' ? window : globalThis);
