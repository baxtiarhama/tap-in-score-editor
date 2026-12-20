/**
 * Hit The Bar — Levels loader (levels.json + optional localStorage override)
 */
(function (HTB) {
  'use strict';

  const STORAGE_KEY = 'htb.levels';
  const DEFAULT_URL = 'data/levels.json';
  /** Fixed goal grid — editor always uses 3×3 (migrates older packs). */
  const GRID_COLS = 3;
  const GRID_ROWS = 3;
  const DEFAULT_POINTS = [
    [4, 3, 4],
    [6, 5, 6],
    [10, 8, 10]
  ];

  function normalize(data) {
    if (!data || !Array.isArray(data.levels)) {
      throw new Error('Invalid levels data: missing levels[]');
    }
    const prevCols = data.grid && data.grid.cols;
    const prevRows = data.grid && data.grid.rows;
    const cols = GRID_COLS;
    const rows = GRID_ROWS;
    data.grid = data.grid || {};
    data.grid.cols = cols;
    data.grid.rows = rows;
    data.grid.points = ensurePoints(data.grid.points, cols, rows);
    if (Number(prevCols) !== cols || Number(prevRows) !== rows) {
      data.version = Math.max(2, Number(data.version) || 0);
    }

    data.levels.forEach((level, idx) => {
      if (!level.id) level.id = `level-${idx + 1}`;
      if (!level.name) level.name = `Level ${idx + 1}`;
      level.balls = Math.max(1, Number(level.balls) || 8);
      level.timeLimit = Math.max(30, Math.min(180, Number(level.timeLimit) || 90));
      level.ball = level.ball || { x: 0, z: 11.5, label: 'Spot' };
      level.ball.x = Number(level.ball.x) || 0;
      level.ball.z = Number(level.ball.z) || 11.5;
      level.ball.label = level.ball.label || 'Spot';
      level.blockers = (Array.isArray(level.blockers) ? level.blockers : []).map((b, i) => {
        if (HTB.Blockers && HTB.Blockers.normalizeDef) return HTB.Blockers.normalizeDef(b, i);
        return {
          id: b.id || `P-${i + 1}`,
          x: Number(b.x) || 0,
          z: Number(b.z) || 4,
          h: Math.max(1.05, Number(b.h) || 1.75),
          w: b.w != null ? Number(b.w) : undefined,
          d: b.d != null ? Number(b.d) : undefined,
          kit: b.kit != null ? Number(b.kit) : i % 5
        };
      });
      level.allowedCells = ensureMask(level.allowedCells, cols, rows);
    });
    return data;
  }

  function ensurePoints(pts, cols, rows) {
    const out = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        let v = DEFAULT_POINTS[r] && DEFAULT_POINTS[r][c];
        if (v == null) v = 10;
        if (Array.isArray(pts) && Array.isArray(pts[r]) && pts[r][c] != null) {
          v = Number(pts[r][c]) || v;
        }
        row.push(v);
      }
      out.push(row);
    }
    return out;
  }

  function ensureMask(mask, cols, rows) {
    const out = [];
    for (let r = 0; r < rows; r++) {
      const row = [];
      for (let c = 0; c < cols; c++) {
        let v = 1;
        if (Array.isArray(mask) && Array.isArray(mask[r])) {
          v = mask[r][c] ? 1 : 0;
        }
        row.push(v);
      }
      out.push(row);
    }
    return out;
  }

  function allAllowedMask(cols, rows) {
    return ensureMask(null, cols, rows);
  }

  async function load(url) {
    const fromStore = localStorage.getItem(STORAGE_KEY);
    if (fromStore) {
      try {
        return normalize(JSON.parse(fromStore));
      } catch (e) {
        console.warn('HTB levels localStorage corrupt, falling back to file', e);
      }
    }
    const res = await fetch(url || DEFAULT_URL, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`Failed to load levels: ${res.status}`);
    return normalize(await res.json());
  }

  function saveLocal(data) {
    const normalized = normalize(JSON.parse(JSON.stringify(data)));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    return normalized;
  }

  function clearLocal() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function download(data, filename) {
    const blob = new Blob([JSON.stringify(normalize(data), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename || 'levels.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  HTB.Levels = {
    STORAGE_KEY,
    DEFAULT_URL,
    GRID_COLS,
    GRID_ROWS,
    normalize,
    ensureMask,
    ensurePoints,
    allAllowedMask,
    load,
    saveLocal,
    clearLocal,
    download
  };
})(window.HTB = window.HTB || {});
