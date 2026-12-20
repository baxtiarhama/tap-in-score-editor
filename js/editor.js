/**
 * Hit The Bar — Visual pitch editor (drag ball / blockers, click goal cells)
 *
 * Pitch coords (meters): goal line z=0 at TOP of SVG, +z toward shooter (down).
 * x=0 center, +x right.
 */
(function () {
  'use strict';

  // FIFA half-pitch (meters). Goal line z=0 at top, halfway line z=52.5 at bottom.
  // Full field is 105 × 68 → this view is exactly one half: 52.5 × 68.
  const WORLD = {
    pitchHalfW: 34,
    halfLen: 52.5,
    goalWidth: 7.32,
    // Editor-only: taller than real net so 3×3 cells stay clickable at full-half scale
    goalDepth: 7.2,
    // World frame includes runoff so touchlines / halfway sit inside the SVG
    xMin: -36.5,
    xMax: 36.5,
    zMin: -9.0,
    zMax: 54.5
  };

  // Uniform m→px scale so the entire half fills the canvas (true FIFA aspect).
  const SCALE = 16;
  const SVG_W = (WORLD.xMax - WORLD.xMin) * SCALE; // ~1168
  const SVG_H = (WORLD.zMax - WORLD.zMin) * SCALE; // ~955

  let data = null;
  let selected = 0;
  let levelFilter = '';
  let tool = 'select';
  let selection = null; // { type: 'ball' } | { type: 'blocker', index }
  let drag = null;
  /** Indices into data.levels marked for bulk actions. */
  const checked = new Set();
  let lastClickedIndex = 0;

  const svg = document.getElementById('pitch-svg');
  const gSurface = document.getElementById('pitch-surface');
  const gLines = document.getElementById('pitch-lines');
  const gGoal = document.getElementById('goal-group');
  const gBlockers = document.getElementById('blockers-group');
  const gBall = document.getElementById('ball-group');
  const NS = 'http://www.w3.org/2000/svg';

  const els = {
    list: document.getElementById('level-list'),
    levelFilter: document.getElementById('level-filter'),
    levelCount: document.getElementById('level-count'),
    levelUp: document.getElementById('btn-level-up'),
    levelDown: document.getElementById('btn-level-down'),
    selectVisible: document.getElementById('btn-select-visible'),
    clearSelection: document.getElementById('btn-clear-selection'),
    bulkDelete: document.getElementById('btn-bulk-delete'),
    status: document.getElementById('status'),
    name: document.getElementById('f-name'),
    balls: document.getElementById('f-balls'),
    timeLimit: document.getElementById('f-timeLimit'),
    ballLabel: document.getElementById('f-ball-label'),
    inspectorEmpty: document.getElementById('inspector-empty'),
    inspectorBlocker: document.getElementById('inspector-blocker'),
    inspectorBall: document.getElementById('inspector-ball'),
    blockerReadout: document.getElementById('blocker-readout'),
    ballReadout: document.getElementById('ball-readout'),
    bh: document.getElementById('f-bh'),
    bhVal: document.getElementById('f-bh-val'),
    kit: document.getElementById('f-kit'),
    heightPresets: document.getElementById('height-presets'),
    importFile: document.getElementById('import-file')
  };

  const KIT_COLORS = ['#1d4ed8', '#b91c1c', '#047857', '#f59e0b', '#7c3aed'];

  function normalizePlayer(raw, index) {
    if (HTB.Blockers && HTB.Blockers.normalizeDef) return HTB.Blockers.normalizeDef(raw, index);
    return {
      id: (raw && raw.id) || `P-${index + 1}`,
      x: Number(raw && raw.x) || 0,
      z: Number(raw && raw.z) || 4,
      h: Math.max(1.15, Math.min(2.05, Number(raw && raw.h) || 1.75)),
      w: 0.42,
      d: 0.3,
      kit: Number(raw && raw.kit) || 0
    };
  }

  function level() { return data.levels[selected]; }
  function cols() {
    return (HTB.Levels && HTB.Levels.GRID_COLS) || 3;
  }
  function rows() {
    return (HTB.Levels && HTB.Levels.GRID_ROWS) || 3;
  }

  /** Keep pack grid locked to 3×3 while editing. */
  function lockGrid() {
    if (!data.grid) data.grid = {};
    data.grid.cols = cols();
    data.grid.rows = rows();
    if (HTB.Levels && HTB.Levels.ensurePoints) {
      data.grid.points = HTB.Levels.ensurePoints(data.grid.points, cols(), rows());
    }
    const lv = level();
    if (lv && HTB.Levels) {
      lv.allowedCells = HTB.Levels.ensureMask(lv.allowedCells, cols(), rows());
    }
  }

  function setStatus(msg) { els.status.textContent = msg; }

  function worldToSvg(x, z) {
    return {
      x: (x - WORLD.xMin) * SCALE,
      y: (z - WORLD.zMin) * SCALE
    };
  }

  function svgToWorld(sx, sy) {
    return {
      x: WORLD.xMin + sx / SCALE,
      z: WORLD.zMin + sy / SCALE
    };
  }

  function clientToSvg(clientX, clientY) {
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM().inverse();
    return pt.matrixTransform(ctm);
  }

  function clampBall(x, z) {
    return {
      x: Math.max(-WORLD.pitchHalfW + 1, Math.min(WORLD.pitchHalfW - 1, x)),
      z: Math.max(2.5, Math.min(WORLD.halfLen - 1.5, z))
    };
  }

  function pointsFor(c, r) {
    const pts = data.grid.points;
    if (pts && pts[r] && pts[r][c] != null) return pts[r][c];
    return 10;
  }

  function el(name, attrs) {
    const node = document.createElementNS(NS, name);
    Object.keys(attrs || {}).forEach((k) => node.setAttribute(k, attrs[k]));
    return node;
  }

  function line(x0, z0, x1, z1, extra) {
    const a = worldToSvg(x0, z0);
    const b = worldToSvg(x1, z1);
    return el('line', Object.assign({
      x1: a.x, y1: a.y, x2: b.x, y2: b.y,
      stroke: '#f8fafc', 'stroke-width': '2.5', 'stroke-linecap': 'square', fill: 'none'
    }, extra || {}));
  }

  function box(x0, z0, x1, z1, extra) {
    const a = worldToSvg(x0, z0);
    const b = worldToSvg(x1, z1);
    return el('rect', Object.assign({
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(b.x - a.x),
      height: Math.abs(b.y - a.y),
      fill: 'none',
      stroke: '#f8fafc',
      'stroke-width': '2.5'
    }, extra || {}));
  }

  function drawSurface() {
    gSurface.innerHTML = '';
    const W = WORLD.pitchHalfW;
    const L = WORLD.halfLen;

    // Runoff apron (outside touchlines)
    const apron = worldToSvg(WORLD.xMin, WORLD.zMin);
    gSurface.appendChild(el('rect', {
      x: apron.x, y: apron.y, width: SVG_W, height: SVG_H,
      fill: '#0f6b35'
    }));

    // Full half-pitch grass (goal line → halfway)
    const a = worldToSvg(-W, 0);
    const b = worldToSvg(W, L);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x);
    const h = Math.abs(b.y - a.y);

    gSurface.appendChild(el('rect', {
      x, y, width: w, height: h, fill: 'url(#mow)', stroke: 'none'
    }));

    // Soft edge vignette
    gSurface.appendChild(el('rect', {
      x, y, width: w, height: h,
      fill: 'none', stroke: 'rgba(0,0,0,0.28)', 'stroke-width': '14'
    }));
  }

  function drawPitchLines() {
    gLines.innerHTML = '';
    const W = WORLD.pitchHalfW;
    const L = WORLD.halfLen;
    const ink = '#f8fafc';

    // Outer half-pitch boundary (touchlines + goal line + halfway)
    gLines.appendChild(box(-W, 0, W, L, { 'stroke-width': '4', stroke: ink }));

    // Goal line emphasis
    gLines.appendChild(line(-W, 0, W, 0, { 'stroke-width': '4.5', stroke: ink }));

    // Halfway line
    gLines.appendChild(line(-W, L, W, L, { 'stroke-width': '4.5', stroke: ink }));

    // Center circle (half inside this half) + kick-off spot
    const mid = worldToSvg(0, L);
    const rCirc = 9.15 * SCALE;
    gLines.appendChild(el('path', {
      d: `M ${mid.x - rCirc} ${mid.y} A ${rCirc} ${rCirc} 0 0 1 ${mid.x + rCirc} ${mid.y}`,
      fill: 'rgba(248,250,252,0.06)', stroke: ink, 'stroke-width': '3'
    }));
    gLines.appendChild(el('circle', {
      cx: mid.x, cy: mid.y, r: 4, fill: ink
    }));

    // Penalty area 40.32 × 16.5
    gLines.appendChild(box(-20.16, 0, 20.16, 16.5, { 'stroke-width': '3', stroke: ink }));
    // Goal area 18.32 × 5.5
    gLines.appendChild(box(-9.16, 0, 9.16, 5.5, { 'stroke-width': '3', stroke: ink }));

    // Penalty spot (11m)
    const spot = worldToSvg(0, 11);
    gLines.appendChild(el('circle', {
      cx: spot.x, cy: spot.y, r: 3.5, fill: ink
    }));

    // Penalty arc (outside the box, 9.15m from spot)
    const arcR = 9.15 * SCALE;
    const boxEdge = worldToSvg(0, 16.5).y;
    const ang = Math.acos(Math.min(1, Math.max(-1, (boxEdge - spot.y) / arcR)));
    const x0 = spot.x + Math.sin(ang) * arcR;
    const x1 = spot.x - Math.sin(ang) * arcR;
    const yA = spot.y + Math.cos(ang) * arcR;
    gLines.appendChild(el('path', {
      d: `M ${x1} ${yA} A ${arcR} ${arcR} 0 0 0 ${x0} ${yA}`,
      fill: 'none', stroke: ink, 'stroke-width': '3'
    }));

    // Corner arcs (1m)
    const cornerR = 1 * SCALE;
    const tl = worldToSvg(-W, 0);
    const tr = worldToSvg(W, 0);
    gLines.appendChild(el('path', {
      d: `M ${tl.x} ${tl.y + cornerR} A ${cornerR} ${cornerR} 0 0 1 ${tl.x + cornerR} ${tl.y}`,
      fill: 'none', stroke: ink, 'stroke-width': '3'
    }));
    gLines.appendChild(el('path', {
      d: `M ${tr.x - cornerR} ${tr.y} A ${cornerR} ${cornerR} 0 0 1 ${tr.x} ${tr.y + cornerR}`,
      fill: 'none', stroke: '#f8fafc', 'stroke-width': '3'
    }));

    // Goal mouth on goal line
    gLines.appendChild(line(-WORLD.goalWidth / 2, 0, WORLD.goalWidth / 2, 0, {
      'stroke-width': '6', stroke: '#ffffff'
    }));

    // Side distance marks along the left touchline (full half)
    [
      { z: 0, text: '0' },
      { z: 5.5, text: '5.5' },
      { z: 11, text: '11' },
      { z: 16.5, text: '16.5' },
      { z: 30, text: '30' },
      { z: 40, text: '40' },
      { z: 52.5, text: '52.5 · halfway' }
    ].forEach(({ z, text }) => {
      const p = worldToSvg(-W, z);
      gLines.appendChild(el('line', {
        x1: p.x - 10, y1: p.y, x2: p.x, y2: p.y,
        stroke: 'rgba(248,250,252,0.55)', 'stroke-width': '2'
      }));
      const t = el('text', {
        x: p.x - 14, y: p.y + 4,
        'text-anchor': 'end',
        fill: 'rgba(248,250,252,0.55)',
        'font-size': '12',
        'font-weight': '700'
      });
      t.textContent = text;
      gLines.appendChild(t);
    });

    // Halfway label centered on the line
    const halfLabel = el('text', {
      x: mid.x,
      y: mid.y - rCirc - 10,
      'text-anchor': 'middle',
      fill: 'rgba(248,250,252,0.7)',
      'font-size': '14',
      'font-weight': '800',
      'letter-spacing': '0.14em'
    });
    halfLabel.textContent = 'HALFWAY';
    gLines.appendChild(halfLabel);
  }

  function drawGoal() {
    gGoal.innerHTML = '';
    lockGrid();
    const lv = level();
    const cN = cols();
    const rN = rows();
    lv.allowedCells = HTB.Levels.ensureMask(lv.allowedCells, cN, rN);

    const left = -WORLD.goalWidth / 2;
    const topZ = -WORLD.goalDepth;
    const cellW = WORLD.goalWidth / cN;
    const cellD = WORLD.goalDepth / rN;

    // Net / mouth backdrop
    const netA = worldToSvg(left, topZ);
    const netB = worldToSvg(WORLD.goalWidth / 2, 0);
    gGoal.appendChild(el('rect', {
      x: netA.x - 6,
      y: netA.y - 6,
      width: (netB.x - netA.x) + 12,
      height: (netB.y - netA.y) + 10,
      rx: '6',
      fill: 'url(#net)',
      stroke: 'none',
      opacity: '0.9'
    }));
    gGoal.appendChild(el('rect', {
      x: netA.x - 6,
      y: netA.y - 6,
      width: (netB.x - netA.x) + 12,
      height: (netB.y - netA.y) + 10,
      rx: '6',
      fill: 'rgba(8, 20, 36, 0.35)',
      stroke: '#f8fafc',
      'stroke-width': '5'
    }));

    // Posts thickness
    const postW = 5;
    gGoal.appendChild(el('rect', {
      x: netA.x - 8, y: netA.y - 6,
      width: postW, height: (netB.y - netA.y) + 10,
      fill: '#f8fafc', rx: '2'
    }));
    gGoal.appendChild(el('rect', {
      x: netB.x + 3, y: netA.y - 6,
      width: postW, height: (netB.y - netA.y) + 10,
      fill: '#f8fafc', rx: '2'
    }));
    gGoal.appendChild(el('rect', {
      x: netA.x - 8, y: netA.y - 8,
      width: (netB.x - netA.x) + 16, height: postW,
      fill: '#f8fafc', rx: '2'
    }));

    const label = el('text', {
      x: worldToSvg(0, topZ - 0.35).x,
      y: worldToSvg(0, topZ - 0.35).y,
      'text-anchor': 'middle',
      fill: 'rgba(248,250,252,0.75)',
      'font-size': '15',
      'font-weight': '800',
      'letter-spacing': '0.12em'
    });
    label.textContent = 'GOAL';
    gGoal.appendChild(label);

    for (let row = rN - 1; row >= 0; row--) {
      for (let col = 0; col < cN; col++) {
        const on = !!lv.allowedCells[row][col];
        const x0 = left + col * cellW;
        const z0 = topZ + (rN - 1 - row) * cellD;
        const a = worldToSvg(x0, z0);
        const b = worldToSvg(x0 + cellW, z0 + cellD);
        const rect = el('rect', {
          class: 'goal-cell',
          x: a.x + 1.5,
          y: a.y + 1.5,
          width: Math.max(2, b.x - a.x - 3),
          height: Math.max(2, b.y - a.y - 3),
          rx: '3',
          fill: on ? 'rgba(52, 211, 153, 0.78)' : 'rgba(15, 23, 42, 0.82)',
          stroke: on ? 'rgba(167, 243, 208, 0.95)' : 'rgba(251, 113, 133, 0.7)',
          'stroke-width': '1.8'
        });
        rect.dataset.col = String(col);
        rect.dataset.row = String(row);

        const fontSize = Math.max(11, Math.min(18, Math.min(b.x - a.x, b.y - a.y) * 0.42));
        const txt = el('text', {
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2 + fontSize * 0.32,
          'text-anchor': 'middle',
          'font-size': String(fontSize),
          'font-weight': '900',
          fill: on ? '#022c22' : '#cbd5e1',
          'pointer-events': 'none'
        });
        txt.textContent = on ? String(pointsFor(col, row)) : '×';

        rect.addEventListener('pointerdown', (e) => {
          e.stopPropagation();
          lv.allowedCells[row][col] = on ? 0 : 1;
          drawGoal();
          renderList();
          setStatus(on ? 'Cell closed (wall)' : 'Cell opened (scores)');
        });

        gGoal.appendChild(rect);
        gGoal.appendChild(txt);
      }
    }
  }

  function drawBlockers() {
    gBlockers.innerHTML = '';
    const lv = level();
    lv.blockers = lv.blockers.map((b, i) => normalizePlayer(b, i));
    lv.blockers.forEach((b, i) => {
      const p = worldToSvg(b.x, b.z);
      const selectedBlk = selection && selection.type === 'blocker' && selection.index === i;
      const kit = KIT_COLORS[(b.kit || 0) % KIT_COLORS.length];
      // Top-down footprint scales mildly with height so tall players read larger
      const r = 7 + (Number(b.h) - 1.35) * 10;

      const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      g.dataset.index = String(i);

      const body = document.createElementNS('http://www.w3.org/2000/svg', 'ellipse');
      body.setAttribute('class', 'blocker-shape' + (selectedBlk ? ' selected' : ''));
      body.setAttribute('cx', p.x);
      body.setAttribute('cy', p.y + r * 0.15);
      body.setAttribute('rx', r * 0.72);
      body.setAttribute('ry', r * 0.95);
      body.setAttribute('fill', kit);
      body.setAttribute('stroke', selectedBlk ? '#fff' : 'rgba(15,23,42,0.85)');
      body.setAttribute('stroke-width', selectedBlk ? '3' : '2');
      body.setAttribute('filter', 'url(#soft)');
      body.dataset.index = String(i);

      const head = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      head.setAttribute('cx', p.x);
      head.setAttribute('cy', p.y - r * 0.55);
      head.setAttribute('r', r * 0.42);
      head.setAttribute('fill', '#e8b898');
      head.setAttribute('stroke', 'rgba(15,23,42,0.5)');
      head.setAttribute('stroke-width', '1.5');
      head.setAttribute('pointer-events', 'none');

      const badge = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      badge.setAttribute('x', p.x);
      badge.setAttribute('y', p.y + r + 14);
      badge.setAttribute('text-anchor', 'middle');
      badge.setAttribute('fill', 'rgba(248,250,252,0.9)');
      badge.setAttribute('font-size', '11');
      badge.setAttribute('font-weight', '800');
      badge.setAttribute('pointer-events', 'none');
      badge.textContent = `${Number(b.h).toFixed(2)}m`;

      g.appendChild(body);
      g.appendChild(head);
      g.appendChild(badge);
      gBlockers.appendChild(g);

      body.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        e.preventDefault();
        if (tool === 'blocker') return;
        selection = { type: 'blocker', index: i };
        const pt = clientToSvg(e.clientX, e.clientY);
        const world = svgToWorld(pt.x, pt.y);
        drag = {
          kind: 'blocker',
          index: i,
          ox: world.x - b.x,
          oz: world.z - b.z
        };
        body.classList.add('dragging');
        body.setPointerCapture(e.pointerId);
        updateInspector();
        drawBlockers();
      });
    });
  }

  function drawBall() {
    gBall.innerHTML = '';
    const lv = level();
    const p = worldToSvg(lv.ball.x, lv.ball.z);
    const selectedBall = selection && selection.type === 'ball';

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    const ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ring.setAttribute('cx', p.x);
    ring.setAttribute('cy', p.y);
    ring.setAttribute('r', selectedBall ? 16 : 13);
    ring.setAttribute('fill', 'none');
    ring.setAttribute('stroke', selectedBall ? '#38bdf8' : 'rgba(255,255,255,0.4)');
    ring.setAttribute('stroke-width', selectedBall ? '2.5' : '1.8');
    ring.setAttribute('stroke-dasharray', selectedBall ? '0' : '3 3');

    const ball = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    ball.setAttribute('class', 'ball-shape');
    ball.setAttribute('cx', p.x);
    ball.setAttribute('cy', p.y);
    ball.setAttribute('r', 9);
    ball.setAttribute('fill', '#f8fafc');
    ball.setAttribute('stroke', '#0f172a');
    ball.setAttribute('stroke-width', '2');
    ball.setAttribute('filter', 'url(#soft)');

    const tag = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    tag.setAttribute('x', p.x);
    tag.setAttribute('y', p.y + 22);
    tag.setAttribute('text-anchor', 'middle');
    tag.setAttribute('fill', 'rgba(248,250,252,0.85)');
    tag.setAttribute('font-size', '12');
    tag.setAttribute('font-weight', '700');
    tag.setAttribute('pointer-events', 'none');
    tag.textContent = `${lv.ball.x.toFixed(1)}, ${lv.ball.z.toFixed(1)}m`;

    g.appendChild(ring);
    g.appendChild(ball);
    g.appendChild(tag);
    gBall.appendChild(g);

    ball.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      e.preventDefault();
      selection = { type: 'ball' };
      const pt = clientToSvg(e.clientX, e.clientY);
      const world = svgToWorld(pt.x, pt.y);
      drag = {
        kind: 'ball',
        ox: world.x - lv.ball.x,
        oz: world.z - lv.ball.z
      };
      ball.classList.add('dragging');
      ball.setPointerCapture(e.pointerId);
      updateInspector();
      drawBall();
    });
  }

  function renderPitch() {
    drawSurface();
    drawPitchLines();
    drawGoal();
    drawBlockers();
    drawBall();
  }

  function levelTimeLimit(lv) {
    return Math.max(30, Math.min(180, Number(lv.timeLimit) || 90));
  }

  function visibleLevelIndices() {
    const q = levelFilter.trim().toLowerCase();
    const out = [];
    data.levels.forEach((lv, i) => {
      const hay = `${lv.name || ''} ${lv.id || ''}`.toLowerCase();
      if (q && !hay.includes(q)) return;
      out.push(i);
    });
    return out;
  }

  function pruneChecked() {
    if (!data) {
      checked.clear();
      return;
    }
    for (const i of [...checked]) {
      if (i < 0 || i >= data.levels.length) checked.delete(i);
    }
  }

  function updateBulkBar() {
    pruneChecked();
    const n = checked.size;
    const visible = visibleLevelIndices();
    const visibleChecked = visible.filter((i) => checked.has(i)).length;
    if (els.bulkDelete) {
      els.bulkDelete.disabled = n === 0;
      els.bulkDelete.textContent = n ? `Delete selected (${n})` : 'Delete selected';
    }
    if (els.clearSelection) els.clearSelection.disabled = n === 0;
    if (els.selectVisible) {
      els.selectVisible.indeterminate = visibleChecked > 0 && visibleChecked < visible.length;
      els.selectVisible.checked = visible.length > 0 && visibleChecked === visible.length;
    }
    if (els.levelCount) {
      els.levelCount.textContent = data
        ? `(${data.levels.length}${n ? ` · ${n} sel` : ''})`
        : '';
    }
  }

  function setChecked(index, on) {
    if (on) checked.add(index);
    else checked.delete(index);
  }

  function toggleCheckedRange(from, to, on) {
    const a = Math.min(from, to);
    const b = Math.max(from, to);
    for (let i = a; i <= b; i++) setChecked(i, on);
  }

  function renderList() {
    els.list.innerHTML = '';
    const visible = visibleLevelIndices();
    visible.forEach((i) => {
      const lv = data.levels[i];
      const row = document.createElement('div');
      row.className =
        'pe-level-item' +
        (i === selected ? ' active' : '') +
        (checked.has(i) ? ' checked' : '');
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', i === selected ? 'true' : 'false');

      const box = document.createElement('input');
      box.type = 'checkbox';
      box.className = 'pe-level-check';
      box.checked = checked.has(i);
      box.title = 'Select for bulk delete';
      box.addEventListener('click', (e) => e.stopPropagation());
      box.addEventListener('change', (e) => {
        e.stopPropagation();
        setChecked(i, e.target.checked);
        lastClickedIndex = i;
        renderList();
      });

      const body = document.createElement('button');
      body.type = 'button';
      body.className = 'pe-level-open';
      body.innerHTML =
        `<strong>${lv.name || 'Untitled'}</strong>` +
        `<span class="pe-level-meta">#${i + 1} · ${levelTimeLimit(lv)}s · ${lv.balls} balls</span>`;
      body.addEventListener('click', (e) => {
        if (e.shiftKey || e.metaKey || e.ctrlKey) {
          if (e.shiftKey) {
            const turnOn = !checked.has(i);
            toggleCheckedRange(lastClickedIndex, i, turnOn);
          } else {
            setChecked(i, !checked.has(i));
          }
          lastClickedIndex = i;
          renderList();
          return;
        }
        commitMeta();
        selected = i;
        lastClickedIndex = i;
        selection = null;
        renderAll();
      });

      row.appendChild(box);
      row.appendChild(body);
      els.list.appendChild(row);
    });
    if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'pe-hint';
      empty.textContent = levelFilter.trim()
        ? 'No levels match this filter.'
        : 'No levels in pack.';
      els.list.appendChild(empty);
    }
    updateOrderButtons();
    updateBulkBar();
  }

  function updateOrderButtons() {
    if (els.levelUp) els.levelUp.disabled = selected <= 0;
    if (els.levelDown) els.levelDown.disabled = !data || selected >= data.levels.length - 1;
  }

  function clearChecked() {
    checked.clear();
    updateBulkBar();
  }

  function deleteLevelsAt(indices) {
    const unique = [...new Set(indices)].filter((i) => i >= 0 && i < data.levels.length).sort((a, b) => b - a);
    if (!unique.length) return 0;
    if (data.levels.length - unique.length < 1) {
      setStatus('Keep at least one level');
      return 0;
    }
    commitMeta();
    const removing = new Set(unique);
    unique.forEach((i) => data.levels.splice(i, 1));
    // Remap selection / checked after removals
    let nextSelected = selected;
    if (removing.has(selected)) {
      nextSelected = Math.min(...unique);
    } else {
      nextSelected -= unique.filter((i) => i < selected).length;
    }
    selected = Math.max(0, Math.min(nextSelected, data.levels.length - 1));
    checked.clear();
    selection = null;
    lastClickedIndex = selected;
    return unique.length;
  }

  function moveLevel(delta) {
    const newIdx = selected + delta;
    if (!data || newIdx < 0 || newIdx >= data.levels.length) return;
    commitMeta();
    const levels = data.levels;
    const from = selected;
    const selHad = checked.has(from);
    const otherHad = checked.has(newIdx);
    const tmp = levels[from];
    levels[from] = levels[newIdx];
    levels[newIdx] = tmp;
    checked.delete(from);
    checked.delete(newIdx);
    if (selHad) checked.add(newIdx);
    if (otherHad) checked.add(from);
    selected = newIdx;
    lastClickedIndex = newIdx;
    renderAll();
    setStatus(delta < 0 ? 'Level moved up' : 'Level moved down');
  }

  function renderMeta() {
    const lv = level();
    els.name.value = lv.name;
    els.balls.value = lv.balls;
    if (els.timeLimit) els.timeLimit.value = levelTimeLimit(lv);
    els.ballLabel.value = lv.ball.label || '';
  }

  function updateInspector() {
    els.inspectorEmpty.classList.add('hidden');
    els.inspectorBlocker.classList.add('hidden');
    els.inspectorBall.classList.add('hidden');

    if (!selection) {
      els.inspectorEmpty.classList.remove('hidden');
      return;
    }
    if (selection.type === 'ball') {
      const lv = level();
      els.inspectorBall.classList.remove('hidden');
      els.ballReadout.textContent = `Ball · x ${lv.ball.x.toFixed(2)} · z ${lv.ball.z.toFixed(2)}`;
      return;
    }
    if (selection.type === 'blocker') {
      const b = level().blockers[selection.index];
      if (!b) {
        selection = null;
        els.inspectorEmpty.classList.remove('hidden');
        return;
      }
      els.inspectorBlocker.classList.remove('hidden');
      els.blockerReadout.textContent = `${b.id || 'Player'} · ${Number(b.h).toFixed(2)} m · x ${Number(b.x).toFixed(2)} · z ${Number(b.z).toFixed(2)}`;
      els.bh.value = b.h || 1.75;
      els.bhVal.textContent = Number(els.bh.value).toFixed(2);
      if (els.kit) els.kit.value = String(b.kit != null ? b.kit : 0);
      if (els.heightPresets) {
        els.heightPresets.querySelectorAll('.pe-preset').forEach((btn) => {
          const hv = Number(btn.dataset.h);
          btn.classList.toggle('active', Math.abs(hv - Number(b.h)) < 0.03);
        });
      }
    }
  }

  function commitMeta() {
    if (!data || !level()) return;
    const lv = level();
    lv.name = els.name.value.trim() || lv.name;
    lv.balls = Math.max(1, Number(els.balls.value) || 1);
    lv.timeLimit = Math.max(30, Math.min(180, Number(els.timeLimit && els.timeLimit.value) || 90));
    lv.ball.label = els.ballLabel.value.trim() || 'Spot';
  }

  function renderAll() {
    renderList();
    renderMeta();
    renderPitch();
    updateInspector();
  }

  // ---- Pointer interactions on pitch ----
  svg.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.goal-cell, .blocker-shape, .ball-shape, .resize-handle')) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const world = svgToWorld(pt.x, pt.y);

    if (tool === 'blocker') {
      const lv = level();
      const player = normalizePlayer({
        id: `P-${lv.blockers.length + 1}`,
        x: Math.max(-WORLD.pitchHalfW + 2, Math.min(WORLD.pitchHalfW - 2, world.x)),
        z: Math.max(1.5, Math.min(WORLD.halfLen - 2, world.z)),
        h: 1.75,
        kit: lv.blockers.length % 5
      }, lv.blockers.length);
      lv.blockers.push(player);
      selection = { type: 'blocker', index: lv.blockers.length - 1 };
      tool = 'select';
      syncTools();
      renderAll();
      setStatus('Player placed — drag to move, set height / kit in the panel');
      return;
    }

    if (tool === 'ball') {
      const pos = clampBall(world.x, world.z);
      level().ball.x = pos.x;
      level().ball.z = pos.z;
      selection = { type: 'ball' };
      tool = 'select';
      syncTools();
      renderAll();
      setStatus('Ball spot placed');
      return;
    }

    selection = null;
    updateInspector();
    drawBlockers();
    drawBall();
  });

  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const world = svgToWorld(pt.x, pt.y);
    const lv = level();

    if (drag.kind === 'ball') {
      const pos = clampBall(world.x - drag.ox, world.z - drag.oz);
      lv.ball.x = Math.round(pos.x * 20) / 20;
      lv.ball.z = Math.round(pos.z * 20) / 20;
      drawBall();
      updateInspector();
      renderList();
    } else if (drag.kind === 'blocker') {
      const b = lv.blockers[drag.index];
      if (!b) return;
      b.x = Math.round(Math.max(-WORLD.pitchHalfW + 2, Math.min(WORLD.pitchHalfW - 2, world.x - drag.ox)) * 20) / 20;
      b.z = Math.round(Math.max(1.2, Math.min(WORLD.halfLen - 2, world.z - drag.oz)) * 20) / 20;
      drawBlockers();
      updateInspector();
      renderList();
    }
  });

  function endDrag() {
    if (!drag) return;
    drag = null;
    setStatus('Edited on pitch');
  }

  svg.addEventListener('pointerup', endDrag);
  svg.addEventListener('pointercancel', endDrag);

  function syncTools() {
    document.querySelectorAll('.pe-tool').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tool === tool);
    });
  }

  document.getElementById('tool-bar').addEventListener('click', (e) => {
    const btn = e.target.closest('.pe-tool');
    if (!btn) return;
    tool = btn.dataset.tool;
    syncTools();
    setStatus(tool === 'blocker' ? 'Tap pitch to place a wall player' : tool === 'ball' ? 'Tap pitch to place the ball' : 'Drag items on the pitch');
  });

  els.name.addEventListener('change', () => { commitMeta(); renderList(); });
  els.balls.addEventListener('change', () => { commitMeta(); renderList(); });
  if (els.timeLimit) {
    els.timeLimit.addEventListener('change', () => { commitMeta(); renderList(); });
  }
  els.ballLabel.addEventListener('change', commitMeta);

  if (els.levelFilter) {
    els.levelFilter.addEventListener('input', () => {
      levelFilter = els.levelFilter.value;
      renderList();
    });
  }
  if (els.levelUp) els.levelUp.addEventListener('click', () => moveLevel(-1));
  if (els.levelDown) els.levelDown.addEventListener('click', () => moveLevel(1));

  function applyPlayerHeight(h) {
    if (!selection || selection.type !== 'blocker') return;
    const lv = level();
    const idx = selection.index;
    const prev = lv.blockers[idx];
    if (!prev) return;
    lv.blockers[idx] = normalizePlayer(Object.assign({}, prev, { h: Number(h), w: undefined, d: undefined }), idx);
    els.bh.value = lv.blockers[idx].h;
    els.bhVal.textContent = Number(lv.blockers[idx].h).toFixed(2);
    drawBlockers();
    updateInspector();
  }

  els.bh.addEventListener('input', () => {
    applyPlayerHeight(els.bh.value);
  });

  if (els.heightPresets) {
    els.heightPresets.addEventListener('click', (e) => {
      const btn = e.target.closest('.pe-preset');
      if (!btn) return;
      applyPlayerHeight(btn.dataset.h);
    });
  }

  if (els.kit) {
    els.kit.addEventListener('change', () => {
      if (!selection || selection.type !== 'blocker') return;
      const b = level().blockers[selection.index];
      if (!b) return;
      b.kit = Number(els.kit.value) || 0;
      drawBlockers();
      updateInspector();
    });
  }

  document.getElementById('btn-del-blocker').addEventListener('click', () => {
    if (!selection || selection.type !== 'blocker') return;
    level().blockers.splice(selection.index, 1);
    selection = null;
    renderAll();
    setStatus('Player removed');
  });

  document.getElementById('btn-add-level').addEventListener('click', () => {
    commitMeta();
    lockGrid();
    const n = data.levels.length + 1;
    data.levels.push({
      id: `level-${n}`,
      name: `Level ${n}`,
      balls: 8,
      timeLimit: 90,
      ball: { x: 0, z: 11.5, label: 'Penalty Spot' },
      allowedCells: HTB.Levels.allAllowedMask(cols(), rows()),
      blockers: []
    });
    selected = data.levels.length - 1;
    selection = null;
    renderAll();
  });

  document.getElementById('btn-dup-level').addEventListener('click', () => {
    commitMeta();
    const copy = JSON.parse(JSON.stringify(level()));
    copy.id = `${copy.id}-copy`;
    copy.name = `${copy.name} Copy`;
    data.levels.splice(selected + 1, 0, copy);
    selected += 1;
    selection = null;
    renderAll();
  });

  document.getElementById('btn-del-level').addEventListener('click', () => {
    const n = deleteLevelsAt([selected]);
    if (!n) return;
    renderAll();
    setStatus('Deleted 1 level');
  });

  if (els.selectVisible) {
    els.selectVisible.addEventListener('change', () => {
      const visible = visibleLevelIndices();
      const turnOn = els.selectVisible.checked;
      visible.forEach((i) => setChecked(i, turnOn));
      renderList();
      setStatus(turnOn ? `Selected ${visible.length} visible` : 'Cleared visible selection');
    });
  }

  if (els.clearSelection) {
    els.clearSelection.addEventListener('click', () => {
      clearChecked();
      renderList();
      setStatus('Selection cleared');
    });
  }

  if (els.bulkDelete) {
    els.bulkDelete.addEventListener('click', () => {
      const indices = [...checked];
      if (!indices.length) return;
      const label =
        indices.length === 1
          ? 'Delete 1 selected level?'
          : `Delete ${indices.length} selected levels?`;
      if (!window.confirm(label)) return;
      const n = deleteLevelsAt(indices);
      if (!n) return;
      renderAll();
      setStatus(`Deleted ${n} level${n === 1 ? '' : 's'}`);
    });
  }

  document.getElementById('btn-save-local').addEventListener('click', () => {
    commitMeta();
    lockGrid();
    data = HTB.Levels.saveLocal(data);
    setStatus('Saved 3×3 pack to local storage');
  });

  document.getElementById('btn-download').addEventListener('click', () => {
    commitMeta();
    lockGrid();
    HTB.Levels.download(data, 'levels.json');
    setStatus('Downloaded 3×3 levels.json');
  });

  document.getElementById('btn-clear-local').addEventListener('click', async () => {
    HTB.Levels.clearLocal();
    data = await HTB.Levels.load(HTB.Levels.DEFAULT_URL);
    lockGrid();
    selected = 0;
    selection = null;
    clearChecked();
    renderAll();
    setStatus('Local override cleared — 3×3 from file');
  });

  document.getElementById('btn-reload').addEventListener('click', async () => {
    HTB.Levels.clearLocal();
    const res = await fetch(HTB.Levels.DEFAULT_URL, { cache: 'no-cache' });
    data = HTB.Levels.normalize(await res.json());
    lockGrid();
    selected = 0;
    selection = null;
    clearChecked();
    renderAll();
    setStatus('Reloaded 3×3 data/levels.json');
  });

  document.getElementById('btn-import').addEventListener('click', () => els.importFile.click());
  els.importFile.addEventListener('change', async () => {
    const file = els.importFile.files && els.importFile.files[0];
    if (!file) return;
    try {
      data = HTB.Levels.normalize(JSON.parse(await file.text()));
      lockGrid();
      selected = 0;
      selection = null;
      clearChecked();
      renderAll();
      setStatus(`Imported ${file.name} → 3×3`);
    } catch (e) {
      setStatus('Import failed: ' + e.message);
    }
    els.importFile.value = '';
  });

  function applySvgFrame() {
    const w = Math.round(SVG_W);
    const h = Math.round(SVG_H);
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const apron = document.getElementById('apron-rect');
    if (apron) {
      apron.setAttribute('width', String(w));
      apron.setAttribute('height', String(h));
    }
  }

  async function boot() {
    applySvgFrame();
    data = await HTB.Levels.load();
    lockGrid();
    selected = 0;
    selection = null;
    clearChecked();
    renderAll();
    const local = !!localStorage.getItem(HTB.Levels.STORAGE_KEY);
    setStatus(
      local
        ? 'Loaded local override · goal grid 3×3'
        : 'Loaded FIFA half · goal grid 3×3'
    );
  }

  boot().catch((e) => setStatus('Load failed: ' + e.message));
})();
