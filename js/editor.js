/**
 * Tap In Score — level editor (desktop). The pitch is drawn in real metres:
 * one SVG unit is one metre, and a player is exactly its collision box.
 */
(function () {
  'use strict';

  const L = HTB.Levels;
  const G = L.GAME;
  const { clamp, round } = L;

  const FILE_URL = 'data/levels.json';
  const LIVE_URL = 'https://baxtiar.com/levels.json';
  const DRAFT_KEY = 'htb.editor.draft';
  const OLD_KEY = 'htb.levels';
  const KITS = ['#1d4ed8', '#b91c1c', '#047857', '#f59e0b', '#7c3aed'];

  const $ = (id) => document.getElementById(id);
  const pitch = $('pitch');
  const NS = 'http://www.w3.org/2000/svg';

  let data = null;
  let current = 0;
  let chosen = new Set([0]);
  let anchor = 0;
  let filter = '';
  let tool = 'move';
  /** Selected things on the pitch; `keeper: true` when he is. */
  let sel = { ball: false, players: new Set() };
  let drag = null;
  let dirty = false;
  const history = { undo: [], redo: [] };
  /** Centre of the view in metres, and pixels per metre. */
  const view = { x: 0, z: 10, scale: 20 };

  const level = () => data.levels[current];
  const say = (text) => { $('status').textContent = text; };
  const metres = (v) => `${v.toFixed(2)} m`;

  function el(parent, name, attrs, text) {
    const node = document.createElementNS(NS, name);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    if (text != null) node.textContent = text;
    parent.appendChild(node);
    return node;
  }

  // ---- State, history, draft ----

  const snapshot = () => JSON.stringify({ levels: data.levels, current });

  function storeDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ dirty, data }));
    } catch (e) {
      say('Could not keep a draft in this browser. Save the file often.');
    }
  }

  function remember(before) {
    history.undo.push(before);
    if (history.undo.length > 150) history.undo.shift();
    history.redo.length = 0;
  }

  function changed() {
    dirty = true;
    storeDraft();
    say('Draft kept in this browser');
    render();
  }

  /** Every edit goes through here so it can be undone. */
  function edit(change) {
    const before = snapshot();
    change();
    if (snapshot() === before) return render();
    remember(before);
    changed();
  }

  function step(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    const state = JSON.parse(from.pop());
    data.levels = state.levels;
    const next = clamp(state.current, 0, data.levels.length - 1);
    // Keep what was selected, as long as it is still there.
    const count = data.levels[next].blockers.length;
    sel = next === current
      ? { ball: sel.ball, keeper: sel.keeper, players: new Set([...sel.players].filter((i) => i < count)) }
      : { ball: false, players: new Set() };
    current = next;
    chosen = new Set([current]);
    changed();
  }

  function open(next, note) {
    data = next;
    current = 0;
    chosen = new Set([0]);
    sel = { ball: false, players: new Set() };
    history.undo.length = history.redo.length = 0;
    fit();
    say(note);
  }

  function go(index) {
    current = clamp(index, 0, data.levels.length - 1);
    chosen = new Set([current]);
    anchor = current;
    sel = { ball: false, players: new Set() };
    fit();
    const row = $('list').querySelector('.current');
    if (row) row.scrollIntoView({ block: 'nearest' });
  }

  // ---- View ----

  function frame(minX, maxX, minZ, maxZ) {
    const w = pitch.clientWidth || 800;
    const h = pitch.clientHeight || 600;
    view.x = (minX + maxX) / 2;
    view.z = (minZ + maxZ) / 2;
    view.scale = clamp(Math.min(w / (maxX - minX), h / (maxZ - minZ)), 6, 400);
    render();
  }

  function fit() {
    const lv = level();
    const xs = [-G.goalWidth / 2, G.goalWidth / 2, lv.ball.x, ...lv.blockers.map((b) => b.x)];
    const zs = [-G.goalDepth, lv.ball.z, ...lv.blockers.map((b) => b.z)];
    frame(Math.min(...xs) - 2, Math.max(...xs) + 2, Math.min(...zs) - 1.5, Math.max(...zs) + 2.5);
  }

  function worldAt(event) {
    const box = pitch.getBoundingClientRect();
    return {
      x: view.x + (event.clientX - box.left - box.width / 2) / view.scale,
      z: view.z + (event.clientY - box.top - box.height / 2) / view.scale,
    };
  }

  /** Snap to the grid, and to the centre line and penalty spot when close. */
  function snap(p, free) {
    const size = Number($('snap').value);
    const to = (v) => (size && !free ? Math.round(v / size) * size : Math.round(v * 100) / 100);
    const out = { x: to(p.x), z: to(p.z) };
    if (!free && $('guides').checked) {
      const near = 8 / view.scale;
      if (Math.abs(p.x) < near) out.x = 0;
      for (const z of [5.5, G.penaltySpot, 16.5]) if (Math.abs(p.z - z) < near) out.z = z;
    }
    return { x: round(out.x), z: round(out.z) };
  }

  const onPitch = (p) => ({
    x: clamp(p.x, -G.pitchHalfW, G.pitchHalfW),
    z: clamp(p.z, 0.2, G.halfLen),
  });

  /** The keeper as something to drag: he only moves along his line. */
  const keeperOf = (lv) => ({
    get x() { return L.keeperSpot(lv).x; },
    set x(v) { lv.keeperX = clamp(round(v), -G.keeperMax, G.keeperMax); },
    get z() { return L.keeperSpot(lv).z; },
    set z(v) { /* he stays on his line */ },
  });

  // ---- Pitch drawing ----

  function drawPitch() {
    const w = (pitch.clientWidth || 800) / view.scale;
    const h = (pitch.clientHeight || 600) / view.scale;
    const x0 = view.x - w / 2;
    const z0 = view.z - h / 2;
    const px = (n) => n / view.scale;
    pitch.setAttribute('viewBox', `${x0} ${z0} ${w} ${h}`);
    pitch.textContent = '';
    const line = (x1, y1, x2, y2, stroke, width, more) =>
      el(pitch, 'line', { x1, y1, x2, y2, stroke, 'stroke-width': width || 1, ...more });
    const text = (x, y, value, size, more) =>
      el(pitch, 'text', { x, y, fill: '#fff', 'font-size': px(size || 11), 'text-anchor': 'middle', 'font-weight': 600, ...more }, value);

    el(pitch, 'rect', { x: x0, y: z0, width: w, height: h, fill: '#0d5a2d' });
    for (let z = 0; z < G.halfLen; z += 5.5) {
      el(pitch, 'rect', {
        x: -G.pitchHalfW, y: z, width: G.pitchHalfW * 2, height: Math.min(5.5, G.halfLen - z),
        fill: Math.round(z / 5.5) % 2 ? '#178a42' : '#1b9748',
      });
    }

    // Metre grid, only when it is large enough to read.
    if (view.scale >= 24) {
      for (let x = Math.ceil(x0); x <= x0 + w; x++) line(x, z0, x, z0 + h, 'rgba(255,255,255,.09)');
      for (let z = Math.ceil(z0); z <= z0 + h; z++) line(x0, z, x0 + w, z, 'rgba(255,255,255,.09)');
    }

    const white = '#f8fafc';
    const chalk = { fill: 'none', stroke: white, 'stroke-width': 2 };
    el(pitch, 'rect', { x: -G.pitchHalfW, y: 0, width: 68, height: G.halfLen, ...chalk });
    el(pitch, 'rect', { x: -20.16, y: 0, width: 40.32, height: 16.5, ...chalk });
    el(pitch, 'rect', { x: -9.16, y: 0, width: 18.32, height: 5.5, ...chalk });
    el(pitch, 'circle', { cx: 0, cy: G.penaltySpot, r: 0.12, fill: white });
    const edge = Math.sqrt(9.15 ** 2 - 5.5 ** 2);
    el(pitch, 'path', { d: `M ${-edge} 16.5 A 9.15 9.15 0 0 0 ${edge} 16.5`, ...chalk });
    el(pitch, 'path', { d: `M -9.15 ${G.halfLen} A 9.15 9.15 0 0 1 9.15 ${G.halfLen}`, ...chalk });

    // Goal, seen from above, to scale.
    const post = G.goalWidth / 2;
    el(pitch, 'rect', { x: -post, y: -G.goalDepth, width: G.goalWidth, height: G.goalDepth, fill: 'rgba(255,255,255,.14)', stroke: white, 'stroke-width': 2 });
    for (let c = 0; c < 3; c++) {
      const open = level().allowedCells.some((r) => r[c]);
      el(pitch, 'rect', { x: -post + (c * G.goalWidth) / 3, y: -0.3, width: G.goalWidth / 3, height: 0.3, fill: open ? '#34d399' : '#475569', stroke: white, 'stroke-width': 1 });
    }
    el(pitch, 'circle', { cx: -post, cy: 0, r: 0.085, fill: white });
    el(pitch, 'circle', { cx: post, cy: 0, r: 0.085, fill: white });

    const lv = level();
    const ball = lv.ball;
    const range = Math.hypot(ball.x, ball.z);

    if ($('guides').checked) {
      const dash = { 'stroke-dasharray': '6 5' };
      line(ball.x, ball.z, -post, 0, 'rgba(255,255,255,.55)', 1, dash);
      line(ball.x, ball.z, post, 0, 'rgba(255,255,255,.55)', 1, dash);
      line(ball.x, ball.z, 0, 0, '#fde047', 1.5, dash);
      el(pitch, 'circle', { cx: ball.x, cy: ball.z, r: 9.15, fill: 'none', stroke: 'rgba(253,224,71,.5)', 'stroke-dasharray': '3 6' });
      text(ball.x / 2 + px(28), ball.z / 2, metres(range), 12, { fill: '#fde047' });
      text(Math.max(0.12, px(2)) + px(5), G.penaltySpot + px(4), 'penalty spot', 10, { 'text-anchor': 'start', fill: 'rgba(255,255,255,.65)' });
    }

    if (lv.keeper) {
      const k = L.keeperSpot(lv);
      el(pitch, 'rect', { x: k.x - 0.3, y: k.z - 0.15, width: 0.6, height: 0.3, rx: 0.1, fill: '#ecff2e', stroke: sel.keeper ? '#fde047' : '#14161f', 'stroke-width': sel.keeper ? 3 : 1.5 });
      if (sel.keeper) {
        line(-G.keeperMax, k.z, G.keeperMax, k.z, '#fde047', 1.5, { 'stroke-dasharray': '3 4' });
        el(pitch, 'circle', { cx: k.x, cy: k.z, r: Math.max(0.42, px(12)), fill: 'none', stroke: '#fde047', 'stroke-dasharray': '3 3' });
      }
      if (view.scale >= 24) text(k.x, k.z + 0.15 + px(13), 'keeper', 10);
    }

    lv.blockers.forEach((b, i) => {
      const on = sel.players.has(i);
      const width = L.blockerWidth(b.h);
      el(pitch, 'rect', {
        x: b.x - width / 2, y: b.z - G.blockerDepth / 2, width, height: G.blockerDepth,
        fill: KITS[((b.kit % 5) + 5) % 5], stroke: on ? '#fde047' : '#fff', 'stroke-width': on ? 3 : 1.5,
      });
      el(pitch, 'circle', { cx: b.x, cy: b.z, r: px(1.6), fill: '#fff' });
      if (on) el(pitch, 'circle', { cx: b.x, cy: b.z, r: Math.max(0.36, px(11)), fill: 'none', stroke: '#fde047', 'stroke-dasharray': '3 3' });
      if (view.scale >= 45 || (on && sel.players.size === 1)) text(b.x, b.z + G.blockerDepth / 2 + px(13), `${b.h.toFixed(2)}`, 10);
    });

    // The ball at its game size, with a ring so it stays easy to grab.
    el(pitch, 'circle', { cx: ball.x, cy: ball.z, r: G.ballRadius, fill: '#fff', stroke: '#0f172a', 'stroke-width': 1.5 });
    el(pitch, 'circle', { cx: ball.x, cy: ball.z, r: Math.max(G.ballRadius * 1.8, px(9)), fill: 'none', stroke: sel.ball ? '#fde047' : 'rgba(255,255,255,.75)', 'stroke-width': sel.ball ? 2.5 : 1.2 });
    el(pitch, 'circle', { cx: ball.x, cy: ball.z, r: px(1.6), fill: '#0f172a' });

    if (drag && drag.moved && drag.kind === 'move') {
      const p = drag.lead();
      line(p.x, z0, p.x, z0 + h, '#38bdf8', 1, { 'stroke-dasharray': '2 4' });
      line(x0, p.z, x0 + w, p.z, '#38bdf8', 1, { 'stroke-dasharray': '2 4' });
    }
    if (drag && drag.kind === 'box' && drag.to) {
      el(pitch, 'rect', {
        x: Math.min(drag.from.x, drag.to.x), y: Math.min(drag.from.z, drag.to.z),
        width: Math.abs(drag.to.x - drag.from.x), height: Math.abs(drag.to.z - drag.from.z),
        fill: 'rgba(56,189,248,.15)', stroke: '#38bdf8',
      });
    }
  }

  // ---- What the player sees ----

  function drawView() {
    const svg = $('view');
    const W = 195;
    const H = 422;
    svg.textContent = '';
    const lv = level();
    const p = L.projector(L.camera(lv.ball), W, H);
    const near = 0.3;
    /** Clip to the front of the camera, then project. */
    const shape = (points, attrs, closed = true) => {
      const out = [];
      const count = closed ? points.length : points.length - 1;
      for (let i = 0; i < count; i++) {
        const a = points[i];
        const b = points[(i + 1) % points.length];
        const da = p.depthOf(a);
        const db = p.depthOf(b);
        if (da >= near) out.push(a);
        if ((da >= near) !== (db >= near)) {
          const t = (near - da) / (db - da);
          out.push(a.map((v, k) => v + (b[k] - v) * t));
        }
      }
      if (!closed && p.depthOf(points[points.length - 1]) >= near) out.push(points[points.length - 1]);
      if (out.length < 2) return;
      el(svg, closed ? 'polygon' : 'polyline', { points: out.map((q) => p.screen(q).join(',')).join(' '), ...attrs });
    };
    const ground = (coords, attrs, closed) => shape(coords.map(([x, z]) => [x, 0, z]), attrs, closed);
    const chalk = { fill: 'none', stroke: '#fff', 'stroke-width': 0.8 };

    ground([[-40, -6], [40, -6], [40, 60], [-40, 60]], { fill: '#1c8f45' });
    ground([[-34, 60], [-34, 0], [34, 0], [34, 60]], chalk, false);
    ground([[-20.16, 0], [-20.16, 16.5], [20.16, 16.5], [20.16, 0]], chalk, false);
    ground([[-9.16, 0], [-9.16, 5.5], [9.16, 5.5], [9.16, 0]], chalk, false);
    ground([...Array(13)].map((_, i) => {
      const a = ((i - 6) / 6) * Math.acos(5.5 / 9.15);
      return [9.15 * Math.sin(a), 11 + 9.15 * Math.cos(a)];
    }), chalk, false);
    ground([...Array(9)].map((_, i) => [0.12 * Math.cos(i * 0.7854), 11 + 0.12 * Math.sin(i * 0.7854)]), { fill: '#fff' });

    const half = G.goalWidth / 2;
    lv.allowedCells.forEach((row, r) => row.forEach((open, c) => {
      const x = -half + (c * G.goalWidth) / 3;
      const y = (r * G.goalHeight) / 3;
      const x1 = x + G.goalWidth / 3;
      const y1 = y + G.goalHeight / 3;
      shape([[x, y, 0], [x1, y, 0], [x1, y1, 0], [x, y1, 0]], open
        ? { fill: 'rgba(52,211,153,.18)', stroke: 'rgba(255,255,255,.4)', 'stroke-width': 0.4 }
        : { fill: '#5b4636', stroke: '#2c2018', 'stroke-width': 0.6 });
    }));
    shape([[-half, 0, 0], [-half, G.goalHeight, 0], [half, G.goalHeight, 0], [half, 0, 0]], { fill: 'none', stroke: '#fff', 'stroke-width': 2 }, false);

    const men = lv.keeper ? [...lv.blockers, { ...L.keeperSpot(lv), h: G.keeperHeight, keeper: true }] : lv.blockers;
    const things = men.map((b) => ({ z: p.depthOf([b.x, 0, b.z]), b }));
    things.push({ z: p.depthOf([lv.ball.x, 0, lv.ball.z]), b: null });
    things.sort((a, b) => b.z - a.z).forEach(({ z, b }) => {
      if (z < near) return;
      if (!b) {
        const at = [lv.ball.x, G.ballRadius, lv.ball.z];
        const c = p.screen(at);
        const top = p.screen([at[0], G.ballRadius * 2, at[2]]);
        el(svg, 'circle', { cx: c[0], cy: c[1], r: Math.max(2, Math.abs(c[1] - top[1])), fill: '#fff', stroke: '#111', 'stroke-width': 0.8 });
        return;
      }
      // Players turn to face the ball, as in the game.
      const yaw = Math.atan2(lv.ball.x - b.x, lv.ball.z - b.z);
      const half2 = L.blockerWidth(b.h) / 2;
      const dx = Math.cos(yaw) * half2;
      const dz = -Math.sin(yaw) * half2;
      shape([[b.x - dx, 0, b.z - dz], [b.x + dx, 0, b.z + dz], [b.x + dx, b.h * 0.86, b.z + dz], [b.x - dx, b.h * 0.86, b.z - dz]],
        { fill: b.keeper ? '#ecff2e' : KITS[((b.kit % 5) + 5) % 5], stroke: '#0f172a', 'stroke-width': 0.5 });
      const head = p.screen([b.x, b.h * 0.93, b.z]);
      const crown = p.screen([b.x, b.h, b.z]);
      el(svg, 'circle', { cx: head[0], cy: head[1], r: Math.abs(head[1] - crown[1]), fill: '#d8a684' });
    });
  }

  // ---- Goal front view ----

  function drawGoal() {
    const svg = $('goal');
    svg.textContent = '';
    const lv = level();
    const cw = G.goalWidth / 3;
    const ch = G.goalHeight / 3;
    lv.allowedCells.forEach((row, r) => row.forEach((open, c) => {
      const y = G.goalHeight - (r + 1) * ch;
      el(svg, 'rect', {
        x: c * cw + 0.02, y: y + 0.02, width: cw - 0.04, height: ch - 0.04, rx: 0.06,
        fill: open ? '#34d399' : '#334155',
      }).addEventListener('click', () => edit(() => { lv.allowedCells[r][c] = open ? 0 : 1; }));
      el(svg, 'text', {
        x: (c + 0.5) * cw, y: y + ch / 2 + 0.12, 'text-anchor': 'middle', 'font-size': 0.34,
        fill: open ? '#04231c' : '#cbd5e1',
      }, open ? data.grid.points[r][c] : '✕');
    }));
    el(svg, 'path', { d: `M 0 ${G.goalHeight} V 0 H ${G.goalWidth} V ${G.goalHeight}`, fill: 'none', stroke: '#fff', 'stroke-width': 0.09 });
    if (lv.keeper) drawKeeper(svg, lv);
  }

  /** The keeper from the front, to scale. Drag him along; a plain click still works the cell behind him. */
  function drawKeeper(svg, lv) {
    const x = L.keeperSpot(lv).x + G.goalWidth / 2;
    const y = (h) => G.goalHeight - h;
    const man = el(svg, 'g', { class: 'keeper', opacity: 0.92 });
    el(man, 'title', {}, 'Drag to move the goalkeeper');
    const limb = (d, stroke, width) => el(man, 'path', { d, fill: 'none', stroke, 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    limb(`M ${x - 0.13} ${y(0.85)} L ${x - 0.2} ${y(0.08)} M ${x + 0.13} ${y(0.85)} L ${x + 0.2} ${y(0.08)}`, '#14161f', 0.18);
    limb(`M ${x - 0.22} ${y(1.5)} L ${x - 0.45} ${y(1.2)} L ${x - 0.5} ${y(0.95)} M ${x + 0.22} ${y(1.5)} L ${x + 0.45} ${y(1.2)} L ${x + 0.5} ${y(0.95)}`, '#ecff2e', 0.13);
    el(man, 'rect', { x: x - 0.25, y: y(1.58), width: 0.5, height: 0.78, rx: 0.12, fill: '#ecff2e', stroke: '#14161f', 'stroke-width': 0.03 });
    for (const side of [-1, 1]) el(man, 'circle', { cx: x + side * 0.5, cy: y(0.9), r: 0.09, fill: '#fff', stroke: '#14161f', 'stroke-width': 0.02 });
    el(man, 'circle', { cx: x, cy: y(G.keeperHeight - 0.14), r: 0.14, fill: '#d8a684', stroke: '#14161f', 'stroke-width': 0.02 });
    // An easy target for the mouse.
    el(man, 'rect', { x: x - 0.55, y: y(G.keeperHeight), width: 1.1, height: G.keeperHeight, fill: 'transparent' });
  }

  const goal = $('goal');
  const goalAt = (e) => new DOMPoint(e.clientX, e.clientY).matrixTransform(goal.getScreenCTM().inverse());
  let held = null;
  goal.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !e.target.closest('.keeper')) return;
    e.preventDefault();
    goal.setPointerCapture(e.pointerId);
    held = { from: goalAt(e).x, x: L.keeperSpot(level()).x, client: e.clientX, before: snapshot(), moved: false };
    sel = { ball: false, keeper: true, players: new Set() };
    drawPitch();
  });
  goal.addEventListener('pointermove', (e) => {
    if (!held) return;
    if (!held.moved && Math.abs(e.clientX - held.client) < 4) return;
    held.moved = true;
    keeperOf(level()).x = snap({ x: held.x + goalAt(e).x - held.from, z: 0 }, e.altKey).x;
    drawLive();
  });
  const letGo = (e) => {
    const done = held;
    held = null;
    if (!done) return;
    if (done.moved) {
      if (snapshot() !== done.before) {
        remember(done.before);
        return changed();
      }
    } else if (e.type === 'pointerup') {
      const p = goalAt(e);
      const c = clamp(Math.floor((p.x / G.goalWidth) * 3), 0, 2);
      const r = clamp(Math.floor(((G.goalHeight - p.y) / G.goalHeight) * 3), 0, 2);
      return edit(() => { level().allowedCells[r][c] ^= 1; });
    }
    render();
  };
  goal.addEventListener('pointerup', letGo);
  goal.addEventListener('pointercancel', letGo);

  /** Everything but the level list, while something is being dragged. */
  function drawLive() {
    drawPitch();
    drawView();
    drawGoal();
    drawPanels();
  }

  // ---- Panels ----

  /** Do not overwrite a field while it is being typed in. */
  const set = (id, value) => {
    const input = $(id);
    if (document.activeElement !== input) input.value = value;
  };

  function drawPanels() {
    const lv = level();
    set('l-name', lv.name);
    set('l-balls', lv.balls);
    set('l-time', lv.timeLimit);
    $('l-keeper').checked = lv.keeper;
    $('keeper-place').hidden = !lv.keeper;
    if (lv.keeper) {
      const x = L.keeperSpot(lv).x;
      const auto = lv.keeperX == null;
      const gap = L.keeperGap(lv);
      $('k-x').value = x;
      $('k-out').textContent = `${x ? `${metres(Math.abs(x))} ${x < 0 ? 'left' : 'right'} of the middle` : 'Middle'}${auto ? ' · automatic' : ''}`;
      document.querySelectorAll('#keeper-spots button').forEach((btn) =>
        btn.classList.toggle('active', btn.dataset.x === '' ? auto : !auto && Number(btn.dataset.x) === x));
      $('k-info').textContent = auto
        ? 'He picks his place from the ball, the wall and the open cells. Drag him or use the slider to place him yourself.'
        : gap < 3
          ? 'He can reach every open cell from here: close to impossible on Ultimate.'
          : gap > 4.8
            ? 'One open side is out of his reach from here: easy, even on Ultimate.'
            : 'A fair contest from here.';
    }
    set('b-x', round(lv.ball.x));
    set('b-z', round(lv.ball.z));
    set('b-label', lv.ball.label);
    $('b-info').textContent = `${metres(Math.hypot(lv.ball.x, lv.ball.z))} from the middle of the goal · ` +
      `${metres(Math.hypot(lv.ball.x, lv.ball.z - G.penaltySpot))} from the penalty spot`;

    const picked = [...sel.players].filter((i) => lv.blockers[i]);
    $('sec-player').hidden = !picked.length;
    if (picked.length) {
      const b = lv.blockers[picked[0]];
      const one = picked.length === 1;
      $('player-title').textContent = one ? `Player ${b.id}` : `${picked.length} players`;
      $('player-pos').hidden = !one;
      set('p-x', round(b.x));
      set('p-z', round(b.z));
      set('p-h', b.h);
      $('p-h-out').textContent = metres(b.h);
      $('p-info').textContent = one
        ? `${metres(Math.hypot(b.x - lv.ball.x, b.z - lv.ball.z))} from the ball · ${metres(L.blockerWidth(b.h))} wide`
        : 'Drag or nudge to move them together.';
      [...$('kits').children].forEach((btn, k) => btn.classList.toggle('active', k === ((b.kit % 5) + 5) % 5));
    }

    $('nav-label').textContent = `${current + 1} / ${data.levels.length} · ${lv.name}`;
    $('btn-prev').disabled = current === 0;
    $('btn-next').disabled = current === data.levels.length - 1;
    $('btn-undo').disabled = !history.undo.length;
    $('btn-redo').disabled = !history.redo.length;
    $('btn-delete').disabled = chosen.size >= data.levels.length;
    $('btn-delete').textContent = chosen.size > 1 ? `Delete ${chosen.size}` : 'Delete';
    document.querySelectorAll('#tools button').forEach((btn) => btn.classList.toggle('active', btn.dataset.tool === tool));
    pitch.style.cursor = tool === 'move' ? 'default' : 'crosshair';
  }

  function fillProblems(list, problems) {
    list.textContent = '';
    problems.forEach(({ text, error }) => {
      const li = document.createElement('li');
      li.textContent = text;
      if (error) li.className = 'error';
      list.appendChild(li);
    });
  }

  function drawList() {
    const list = $('list');
    const scroll = list.scrollTop;
    const twice = L.duplicateIds(data.levels);
    list.textContent = '';
    data.levels.forEach((lv, i) => {
      if (filter && !`${i + 1} ${lv.name} ${lv.id}`.toLowerCase().includes(filter)) return;
      const problems = L.checkLevel(lv, twice);
      const row = document.createElement('div');
      row.className = `item${i === current ? ' current' : ''}${chosen.has(i) ? ' chosen' : ''}`;
      row.draggable = true;
      row.dataset.i = i;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', chosen.has(i));
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = i + 1;
      const body = document.createElement('div');
      const name = document.createElement('b');
      name.textContent = lv.name;
      const meta = document.createElement('small');
      meta.textContent = `${lv.blockers.length} players · ${lv.balls} balls · ${lv.timeLimit}s`;
      body.append(name, meta);
      const flag = document.createElement('span');
      if (problems.length) {
        flag.className = `flag${problems.some((p) => p.error) ? ' error' : ''}`;
        flag.textContent = '⚠';
        flag.title = problems.map((p) => p.text).join('\n');
      }
      row.append(n, body, flag);
      list.appendChild(row);
    });
    list.scrollTop = scroll;
    fillProblems($('problems'), L.checkLevel(level(), twice));
  }

  function render() {
    if (!data) return;
    drawPitch();
    drawView();
    drawGoal();
    drawPanels();
    drawList();
  }

  // ---- Levels ----

  function insert(levels, at) {
    data.levels.splice(at, 0, ...levels);
    current = at;
    chosen = new Set(levels.map((_, i) => at + i));
    sel = { ball: false, players: new Set() };
  }

  function addLevel() {
    edit(() => insert([{
      id: L.uniqueId(data.levels),
      name: `Level ${data.levels.length + 1}`,
      balls: 5,
      timeLimit: 60,
      ball: { x: 0, z: G.penaltySpot, label: 'Penalty Spot' },
      allowedCells: [[1, 1, 1], [1, 1, 1], [1, 1, 1]],
      keeper: true,
      blockers: [],
    }], current + 1));
    fit();
  }

  function copyLevels() {
    edit(() => {
      const picks = [...chosen].sort((a, b) => a - b);
      const taken = data.levels.slice();
      const copies = picks.map((i) => {
        const copy = JSON.parse(JSON.stringify(data.levels[i]));
        copy.id = L.uniqueId(taken);
        copy.name = `${copy.name} copy`;
        taken.push(copy);
        return copy;
      });
      insert(copies, picks[picks.length - 1] + 1);
    });
    fit();
  }

  function deleteLevels() {
    if (chosen.size >= data.levels.length) return say('A pack needs at least one level');
    if (chosen.size > 1 && !confirm(`Delete ${chosen.size} levels? Undo brings them back.`)) return;
    edit(() => {
      const first = Math.min(...chosen);
      data.levels = data.levels.filter((_, i) => !chosen.has(i));
      current = Math.min(first, data.levels.length - 1);
      chosen = new Set([current]);
      sel = { ball: false, players: new Set() };
    });
    fit();
  }

  /** Move the chosen levels so they sit before the level now at [target]. */
  function reorder(target) {
    edit(() => {
      const here = level();
      const moving = data.levels.filter((_, i) => chosen.has(i));
      const rest = data.levels.filter((_, i) => !chosen.has(i));
      const at = data.levels.slice(0, target).filter((_, i) => !chosen.has(i)).length;
      rest.splice(at, 0, ...moving);
      data.levels = rest;
      current = rest.indexOf(here);
      chosen = new Set(moving.map((_, i) => at + i));
    });
  }

  const list = $('list');
  list.addEventListener('click', (e) => {
    const row = e.target.closest('.item');
    if (!row) return;
    const i = Number(row.dataset.i);
    if (e.shiftKey) {
      chosen = new Set();
      for (let k = Math.min(anchor, i); k <= Math.max(anchor, i); k++) chosen.add(k);
    } else if (e.metaKey || e.ctrlKey) {
      if (chosen.has(i) && chosen.size > 1) chosen.delete(i);
      else chosen.add(i);
      anchor = i;
    } else {
      return go(i);
    }
    render();
  });
  let dragged = null;
  list.addEventListener('dragstart', (e) => {
    const row = e.target.closest('.item');
    if (!row) return;
    dragged = Number(row.dataset.i);
    if (!chosen.has(dragged)) chosen = new Set([dragged]);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', String(dragged));
  });
  const unmark = () => list.querySelectorAll('.drop').forEach((r) => r.classList.remove('drop'));
  list.addEventListener('dragover', (e) => {
    if (dragged === null) return;
    e.preventDefault();
    unmark();
    const row = e.target.closest('.item');
    if (row) row.classList.add('drop');
  });
  list.addEventListener('drop', (e) => {
    if (dragged === null) return;
    e.preventDefault();
    const row = e.target.closest('.item');
    dragged = null;
    reorder(row ? Number(row.dataset.i) : data.levels.length);
  });
  list.addEventListener('dragend', () => { dragged = null; unmark(); });

  // ---- Players and ball ----

  function newPlayer(at, h) {
    const used = new Set(level().blockers.map((b) => b.id));
    let n = 1;
    while (used.has(`P-${n}`)) n++;
    return { id: `P-${n}`, x: at.x, z: at.z, h: h || 1.82, kit: 0 };
  }

  const picked = () => [...sel.players].map((i) => level().blockers[i]).filter(Boolean);

  function removePlayers() {
    if (!sel.players.size) return;
    edit(() => {
      level().blockers = level().blockers.filter((_, i) => !sel.players.has(i));
      sel.players = new Set();
    });
  }

  function copyPlayers() {
    if (!sel.players.size) return;
    edit(() => {
      const made = [];
      picked().forEach((b) => {
        const at = onPitch({ x: round(b.x + 0.6), z: b.z });
        level().blockers.push(Object.assign(newPlayer(at, b.h), { kit: b.kit }));
        made.push(level().blockers.length - 1);
      });
      sel.players = new Set(made);
    });
  }

  function addWall() {
    const lv = level();
    const count = clamp(Math.round(Number($('w-count').value) || 1), 1, 10);
    const h = clamp(Number($('w-h').value) || 1.82, G.minHeight, G.maxHeight);
    const gap = Math.max(0, Number($('w-gap').value) || 0);
    const shift = Number($('w-shift').value) || 0;
    const range = Math.hypot(lv.ball.x, lv.ball.z);
    if (range < 2) return say('The ball is too close to goal for a wall');
    const wanted = Number($('w-dist').value) || 9.15;
    const dist = clamp(wanted, 1, range - 1);
    // Straight across the line from the ball to the middle of the goal.
    const ux = -lv.ball.x / range;
    const uz = -lv.ball.z / range;
    const pitchStep = L.blockerWidth(h) + gap;
    edit(() => {
      const made = [];
      for (let i = 0; i < count; i++) {
        const side = shift + (i - (count - 1) / 2) * pitchStep;
        const at = onPitch({
          x: round(lv.ball.x + ux * dist - uz * side),
          z: round(lv.ball.z + uz * dist + ux * side),
        });
        lv.blockers.push(newPlayer(at, h));
        made.push(lv.blockers.length - 1);
      }
      sel = { ball: false, players: new Set(made) };
    });
    if (dist < wanted) say(`Goal is close: wall put ${metres(dist)} from the ball`);
  }

  function moveSelection(dx, dz) {
    edit(() => {
      const things = picked();
      if (sel.ball) things.push(level().ball);
      if (sel.keeper && level().keeper) things.push(keeperOf(level()));
      things.forEach((t) => Object.assign(t, onPitch({ x: round(t.x + dx), z: round(t.z + dz) })));
    });
  }

  function hit(p) {
    const reach = (metresRadius) => Math.max(metresRadius, 9 / view.scale);
    const lv = level();
    let best = null;
    let closest = Infinity;
    lv.blockers.forEach((b, i) => {
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < reach(L.blockerWidth(b.h) / 2) && d < closest) {
        best = i;
        closest = d;
      }
    });
    const d = Math.hypot(lv.ball.x - p.x, lv.ball.z - p.z);
    if (d < reach(G.ballRadius * 1.8) && d < closest) return 'ball';
    if (lv.keeper && best === null) {
      const k = L.keeperSpot(lv);
      if (Math.hypot(k.x - p.x, k.z - p.z) < reach(0.35)) return 'keeper';
    }
    return best;
  }

  pitch.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (document.activeElement) document.activeElement.blur();
    pitch.setPointerCapture(e.pointerId);
    const p = worldAt(e);
    const lv = level();
    const pan = () => { drag = { kind: 'pan', x: e.clientX, y: e.clientY, view: { x: view.x, z: view.z } }; };
    if (e.button === 1 || e.button === 2) return pan();
    if (tool === 'ball') {
      const at = onPitch(snap(p, e.altKey));
      sel = { ball: true, players: new Set() };
      tool = 'move';
      return edit(() => Object.assign(lv.ball, at));
    }
    const target = hit(p);
    if (tool === 'player' && typeof target !== 'number') {
      // Stays in player mode, so a row of them is one click each.
      return edit(() => {
        lv.blockers.push(newPlayer(onPitch(snap(p, e.altKey))));
        sel = { ball: false, players: new Set([lv.blockers.length - 1]) };
      });
    }
    if (target === null) {
      if (e.shiftKey) {
        drag = { kind: 'box', from: p, to: null };
      } else {
        sel = { ball: false, players: new Set() };
        render();
        pan();
      }
      return;
    }
    if (target === 'ball') {
      sel = { ball: true, players: new Set() };
    } else if (target === 'keeper') {
      sel = { ball: false, keeper: true, players: new Set() };
    } else if (e.shiftKey) {
      sel.keeper = false;
      sel.ball = false;
      if (sel.players.has(target)) sel.players.delete(target);
      else sel.players.add(target);
    } else if (!sel.players.has(target)) {
      sel = { ball: false, players: new Set([target]) };
    }
    const main = target === 'ball' ? lv.ball : target === 'keeper' ? keeperOf(lv) : lv.blockers[target];
    const things = typeof target === 'string' ? [main] : picked();
    if (things.includes(main)) {
      const start = { x: main.x, z: main.z };
      drag = {
        kind: 'move', before: snapshot(), moved: false, grab: p, start,
        client: [e.clientX, e.clientY],
        items: things.map((t) => ({ t, x: t.x, z: t.z })),
        lead: () => main,
      };
    }
    render();
  });

  pitch.addEventListener('pointermove', (e) => {
    const p = worldAt(e);
    const ball = level().ball;
    $('cursor').textContent = `x ${p.x.toFixed(2)}   from goal line ${p.z.toFixed(2)}   ` +
      `from ball ${Math.hypot(p.x - ball.x, p.z - ball.z).toFixed(2)}`;
    if (!drag) return;
    if (drag.kind === 'pan') {
      view.x = drag.view.x - (e.clientX - drag.x) / view.scale;
      view.z = drag.view.z - (e.clientY - drag.y) / view.scale;
      return drawPitch();
    }
    if (drag.kind === 'box') {
      drag.to = p;
      return drawPitch();
    }
    // A click that wobbles a few pixels must not move anything.
    if (!drag.moved && Math.hypot(e.clientX - drag.client[0], e.clientY - drag.client[1]) < 4) return;
    drag.moved = true;
    const at = snap({ x: drag.start.x + p.x - drag.grab.x, z: drag.start.z + p.z - drag.grab.z }, e.altKey);
    const dx = at.x - drag.start.x;
    const dz = at.z - drag.start.z;
    drag.items.forEach(({ t, x, z }) => Object.assign(t, onPitch({ x: round(x + dx), z: round(z + dz) })));
    drawLive();
  });

  function release() {
    const done = drag;
    drag = null;
    if (!done) return;
    if (done.kind === 'box' && done.to) {
      const inside = (v, a, b) => v >= Math.min(a, b) && v <= Math.max(a, b);
      sel = {
        ball: false,
        players: new Set(level().blockers.map((b, i) => i).filter((i) => {
          const b = level().blockers[i];
          return inside(b.x, done.from.x, done.to.x) && inside(b.z, done.from.z, done.to.z);
        })),
      };
      return render();
    }
    if (done.kind === 'move' && done.moved && snapshot() !== done.before) {
      remember(done.before);
      return changed();
    }
    render();
  }
  pitch.addEventListener('pointerup', release);
  pitch.addEventListener('pointercancel', release);
  pitch.addEventListener('contextmenu', (e) => e.preventDefault());
  pitch.addEventListener('pointerleave', () => { $('cursor').textContent = ''; });
  pitch.addEventListener('wheel', (e) => {
    e.preventDefault();
    const before = worldAt(e);
    view.scale = clamp(view.scale * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), 6, 400);
    const after = worldAt(e);
    view.x += before.x - after.x;
    view.z += before.z - after.z;
    drawPitch();
  }, { passive: false });

  // ---- Controls ----

  const on = (id, event, fn) => $(id).addEventListener(event, fn);
  const click = (id, fn) => on(id, 'click', fn);

  /** A number field: ignored while empty or not a number. */
  const number = (id, apply) => on(id, 'change', (e) => {
    const v = e.target.value.trim() === '' ? NaN : Number(e.target.value);
    if (Number.isFinite(v)) edit(() => apply(v));
    e.target.blur();
    render();
  });
  number('b-x', (v) => { level().ball.x = clamp(v, -G.pitchHalfW, G.pitchHalfW); });
  number('b-z', (v) => { level().ball.z = clamp(v, 0.2, G.halfLen); });
  number('p-x', (v) => { picked()[0].x = clamp(v, -G.pitchHalfW, G.pitchHalfW); });
  number('p-z', (v) => { picked()[0].z = clamp(v, 0.2, G.halfLen); });
  number('l-balls', (v) => { level().balls = clamp(Math.round(v), 1, 30); });
  number('l-time', (v) => { level().timeLimit = clamp(Math.round(v), 30, 180); });
  on('l-keeper', 'change', (e) => edit(() => { level().keeper = e.target.checked; }));
  on('l-name', 'change', (e) => edit(() => { level().name = e.target.value.trim() || level().name; }));
  on('b-label', 'change', (e) => edit(() => { level().ball.label = e.target.value.trim() || 'Spot'; }));

  function setHeight(h) {
    picked().forEach((b) => {
      b.h = h;
      // The game derives the size from the height.
      delete b.w;
      delete b.d;
    });
  }
  // One undo step for a whole slider drag.
  let sliding = null;
  const slid = () => {
    if (sliding) remember(sliding);
    sliding = null;
    changed();
  };
  on('k-x', 'input', (e) => {
    sliding = sliding || snapshot();
    keeperOf(level()).x = Number(e.target.value);
    drawLive();
  });
  on('k-x', 'change', slid);
  document.querySelectorAll('#keeper-spots button').forEach((btn) =>
    btn.addEventListener('click', () => edit(() => {
      if (btn.dataset.x === '') delete level().keeperX;
      else level().keeperX = Number(btn.dataset.x);
    })));
  on('p-h', 'input', (e) => {
    sliding = sliding || snapshot();
    setHeight(Number(e.target.value));
    drawPitch();
    drawView();
    drawPanels();
  });
  on('p-h', 'change', slid);
  document.querySelectorAll('#heights button').forEach((btn) =>
    btn.addEventListener('click', () => edit(() => setHeight(Number(btn.dataset.h)))));
  KITS.forEach((colour, k) => {
    const btn = document.createElement('button');
    btn.className = 'swatch';
    btn.style.background = colour;
    btn.title = `Kit ${k + 1}`;
    btn.addEventListener('click', () => edit(() => picked().forEach((b) => { b.kit = k; })));
    $('kits').appendChild(btn);
  });

  click('btn-player-copy', copyPlayers);
  click('btn-player-delete', removePlayers);
  click('btn-wall', addWall);
  click('btn-clear-players', () => edit(() => {
    level().blockers = [];
    sel.players = new Set();
  }));
  click('btn-penalty', () => edit(() => Object.assign(level().ball, { x: 0, z: G.penaltySpot, label: 'Penalty Spot' })));
  click('btn-centre', () => edit(() => { level().ball.x = 0; }));
  click('btn-open-all', () => edit(() => { level().allowedCells = [[1, 1, 1], [1, 1, 1], [1, 1, 1]]; }));
  click('btn-flip', () => edit(() => {
    level().allowedCells = level().allowedCells.map((row) => row.map((v) => (v ? 0 : 1)));
  }));
  click('btn-add', addLevel);
  click('btn-copy', copyLevels);
  click('btn-delete', deleteLevels);
  click('btn-prev', () => go(current - 1));
  click('btn-next', () => go(current + 1));
  click('btn-undo', () => step(history.undo, history.redo));
  click('btn-redo', () => step(history.redo, history.undo));
  click('btn-fit', fit);
  click('btn-box', () => frame(-22, 22, -3.5, 24));
  click('btn-half', () => frame(-35, 35, -3.5, 54));
  on('filter', 'input', (e) => { filter = e.target.value.trim().toLowerCase(); drawList(); });
  on('guides', 'change', render);
  document.querySelectorAll('#tools button').forEach((btn) =>
    btn.addEventListener('click', () => { tool = btn.dataset.tool; drawPanels(); }));

  // ---- Files ----

  async function readFile(file) {
    if (!file) return;
    try {
      const next = L.normalize(JSON.parse(await file.text()));
      if (dirty && !confirm('Replace your unsaved changes with this file?')) return;
      dirty = false;
      open(next, `Opened ${file.name} · version ${next.version} · ${next.levels.length} levels`);
      storeDraft();
    } catch (e) {
      alert(`Could not open ${file.name}: ${e.message}`);
    }
  }
  click('btn-open', () => $('file').click());
  on('file', 'change', (e) => { readFile(e.target.files[0]); e.target.value = ''; });
  const hasFile = (e) => [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragover', (e) => {
    if (!hasFile(e)) return;
    e.preventDefault();
    document.body.classList.add('dropping');
  });
  window.addEventListener('dragleave', (e) => {
    if (!e.relatedTarget) document.body.classList.remove('dropping');
  });
  window.addEventListener('drop', (e) => {
    document.body.classList.remove('dropping');
    if (!hasFile(e)) return;
    e.preventDefault();
    readFile(e.dataTransfer.files[0]);
  });

  async function fetchPack(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return L.normalize(await res.json());
  }

  click('btn-revert', async () => {
    if (dirty && !confirm('Throw away your unsaved changes and load data/levels.json?')) return;
    try {
      const next = await fetchPack(FILE_URL);
      dirty = false;
      open(next, `Loaded data/levels.json · version ${next.version}`);
      storeDraft();
    } catch (e) {
      say(`Could not load ${FILE_URL}: ${e.message}`);
    }
  });

  // ---- Save ----

  const dialog = $('save-dialog');

  function openSave() {
    if (document.activeElement) document.activeElement.blur();
    const twice = L.duplicateIds(data.levels);
    const problems = [];
    data.levels.forEach((lv, i) => L.checkLevel(lv, twice).forEach((p) =>
      problems.push({ error: p.error, text: `Level ${i + 1}: ${p.text}` })));
    problems.sort((a, b) => b.error - a.error);
    $('s-version').value = data.version + 1;
    $('s-summary').textContent = `${data.levels.length} levels. The file now open is version ${data.version}.`;
    fillProblems($('s-problems'), problems);
    const live = $('s-live');
    const rule = 'Phones only take a new pack when its version is higher than the one they have.';
    live.textContent = rule;
    dialog.returnValue = '';
    dialog.showModal();
    // Only works if the server allows other sites to read the file.
    fetchPack(LIVE_URL).then((pack) => {
      live.textContent = `${rule} Live now: version ${pack.version}, ${pack.levels.length} levels.`;
      $('s-version').value = Math.max(data.version, pack.version) + 1;
    }, () => {
      live.textContent = `${rule} The live version could not be read from here, so check it at ${LIVE_URL}.`;
    });
  }

  async function saveFile(version) {
    const next = Object.assign({}, data, { version });
    const text = L.serialize(next);
    if (window.showSaveFilePicker) {
      try {
        const handle = await showSaveFilePicker({
          suggestedName: 'levels.json',
          types: [{ description: 'Level pack', accept: { 'application/json': ['.json'] } }],
        });
        const out = await handle.createWritable();
        await out.write(text);
        await out.close();
      } catch (e) {
        if (e.name === 'AbortError') return say('Save cancelled');
        return say(`Could not save: ${e.message}`);
      }
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.download = 'levels.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    data.version = version;
    dirty = false;
    storeDraft();
    render();
    say(`Saved levels.json · version ${version}`);
  }

  click('btn-save', openSave);
  dialog.addEventListener('close', () => {
    const version = Math.round(Number($('s-version').value));
    if (dialog.returnValue === 'save' && version >= 1) saveFile(version);
  });

  // ---- Keyboard ----

  window.addEventListener('keydown', (e) => {
    if (dialog.open || !data) return;
    const command = e.metaKey || e.ctrlKey;
    const key = e.key.toLowerCase();
    if (command && key === 's') { e.preventDefault(); return openSave(); }
    const typing = e.target.matches('input:not([type="range"]):not([type="checkbox"]), select, textarea');
    if (typing) {
      if (e.key === 'Enter') e.target.blur();
      return;
    }
    if (command && (key === 'z' || key === 'y')) {
      e.preventDefault();
      const redo = key === 'y' || e.shiftKey;
      return step(redo ? history.redo : history.undo, redo ? history.undo : history.redo);
    }
    if (command && key === 'd') { e.preventDefault(); return copyPlayers(); }
    if (command) return;
    const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    if (arrows[e.key] && e.target.type !== 'range' && (sel.ball || sel.keeper || sel.players.size)) {
      e.preventDefault();
      const size = e.shiftKey ? 0.5 : e.altKey ? 0.01 : 0.05;
      return moveSelection(arrows[e.key][0] * size, arrows[e.key][1] * size);
    }
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); return removePlayers(); }
    if (key === 'escape') { tool = 'move'; sel = { ball: false, players: new Set() }; return render(); }
    if (key === '[') return go(current - 1);
    if (key === ']') return go(current + 1);
    if (key === 'f') return fit();
    const tools = { v: 'move', p: 'player', b: 'ball' };
    if (tools[key]) { tool = tools[key]; drawPanels(); }
  });

  new ResizeObserver(() => { if (data) drawPitch(); }).observe($('canvas'));

  // ---- Start ----

  function stored(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (e) {
      return null;
    }
  }

  async function boot() {
    const draft = stored(DRAFT_KEY);
    // "Save locally" from the previous editor.
    const old = draft ? null : stored(OLD_KEY);
    let file = null;
    try {
      file = await fetchPack(FILE_URL);
    } catch (e) {
      say(`Could not load ${FILE_URL}: ${e.message}`);
    }
    if (draft && (draft.dirty || !file || draft.data.version > file.version)) {
      dirty = draft.dirty;
      open(L.normalize(draft.data), dirty ? 'Restored your unsaved changes' : `Restored your last save · version ${draft.data.version}`);
    } else if (old) {
      dirty = true;
      open(L.normalize(old), 'Restored the copy you saved locally');
      storeDraft();
      localStorage.removeItem(OLD_KEY);
    } else if (file) {
      open(file, `Loaded data/levels.json · version ${file.version}`);
    }
  }

  boot();
})();
