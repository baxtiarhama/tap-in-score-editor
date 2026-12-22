/** Tap In Score — career editor (desktop). */
(function () {
  'use strict';

  const C = HTB.Career;
  const FILE_URL = 'data/career.json';
  const LIVE_URL = 'https://baxtiar.com/career.json';
  const DRAFT_KEY = 'htb.career.draft';

  const $ = (id) => document.getElementById(id);
  const say = (text) => { $('status').textContent = text; };

  let data = null;
  let current = 0;
  let dirty = false;
  let levelCount = 210;
  const history = { undo: [], redo: [] };
  const league = () => data.divisions[current];

  function make(parent, tag, props) {
    const node = Object.assign(document.createElement(tag), props);
    parent.append(node);
    return node;
  }

  // ---- State ----

  function storeDraft() {
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ data, dirty }));
    } catch (e) {
      say('The browser could not keep a draft. Save the file.');
    }
  }

  function edit(change) {
    const before = JSON.stringify(data);
    change();
    data = C.normalize(data);
    if (JSON.stringify(data) !== before) {
      history.undo.push(before);
      if (history.undo.length > 200) history.undo.shift();
      history.redo = [];
      dirty = true;
      storeDraft();
      say('Unsaved changes');
    }
    render();
  }

  function step(from, to) {
    if (!from.length) return;
    to.push(JSON.stringify(data));
    data = JSON.parse(from.pop());
    dirty = true;
    storeDraft();
    render();
  }

  function open(next, note) {
    data = next;
    current = 0;
    history.undo = [];
    history.redo = [];
    render();
    say(note);
  }

  // ---- Drawing ----

  function numberField(parent, target, key, field) {
    const label = make(parent, 'label', { textContent: field[0], title: field[4] || '' });
    const input = make(label, 'input', {
      type: 'number', value: target()[key], min: field[2], max: field[3], step: key === 'rivalGoals' ? 0.05 : 1,
    });
    input.addEventListener('change', () => edit(() => { target()[key] = input.value; }));
    if (field[4]) make(label, 'span', { className: 'hint', textContent: field[4] });
  }

  const readCoins = (text) => text.split(/[\s,;]+/).filter(Boolean);

  function drawList() {
    const list = $('list');
    list.replaceChildren();
    const problems = C.check(data, levelCount);
    data.divisions.forEach((d, i) => {
      const item = make(list, 'button', { className: `item${i === current ? ' chosen current' : ''}` });
      make(item, 'span', { className: 'n', textContent: i + 1 });
      const text = make(item, 'span', {});
      make(text, 'b', { textContent: d.name });
      make(text, 'small', { textContent: `Levels ${d.fromLevel}–${d.toLevel} · ${d.clubs.length} rivals` });
      const own = problems.filter((p) => p.league === i);
      if (own.length) {
        make(item, 'span', { className: `flag${own.some((p) => p.error) ? ' error' : ''}`, textContent: '⚠' });
      }
      item.addEventListener('click', () => { current = i; render(); });
    });
    $('btn-up').disabled = current === 0;
    $('btn-down').disabled = current === data.divisions.length - 1;
    $('btn-delete').disabled = data.divisions.length === 1;
    fillProblems($('problems'), problems);
  }

  function fillProblems(list, problems) {
    list.replaceChildren();
    problems.forEach((p) => make(list, 'li', { textContent: p.text, className: p.error ? 'error' : '' }));
    if (!problems.length) make(list, 'li', { textContent: 'None', className: 'fine' });
  }

  function drawLeague() {
    const d = league();
    const box = $('league');
    box.replaceChildren();
    const name = make(make(box, 'label', { textContent: 'Name' }), 'input', { value: d.name });
    name.addEventListener('change', () => edit(() => { league().name = name.value; }));
    Object.entries(C.LEAGUE).forEach(([key, field]) => numberField(box, league, key, field));
    const prizes = make(make(box, 'label', { textContent: 'Prizes for 1st, 2nd, 3rd…' }), 'input', { value: d.prizes.join(', ') });
    prizes.addEventListener('change', () => edit(() => { league().prizes = readCoins(prizes.value); }));
    $('clubs').value = d.clubs.join('\n');
    $('clubs-info').textContent = `${d.clubs.length} rivals, so ${d.clubs.length} matches a season.`;

    const rows = $('estimate');
    rows.replaceChildren();
    [['Good', 0.9], ['Average', 0.65], ['Beginner', 0.45]].forEach(([who, skill]) => {
      const e = C.estimate(d, skill, levelCount);
      const row = make(rows, 'tr', {});
      const percent = (v) => `${Math.round(v * 100)}%`;
      [who, e.goals.toFixed(1), percent(e.win), percent(e.draw), Math.round(e.coins)]
        .forEach((text) => make(row, 'td', { textContent: text }));
    });
  }

  function drawRules() {
    const ads = $('ads');
    ads.replaceChildren();
    Object.entries(C.OFFERS).forEach(([key, text]) => {
      const label = make(ads, 'label', { className: 'check' });
      const box = make(label, 'input', { type: 'checkbox', checked: data.ads[key] });
      label.append(text);
      box.addEventListener('change', () => edit(() => { data.ads[key] = box.checked; }));
    });
    const amounts = make(ads, 'div', { className: 'fields two' });
    Object.entries(C.ADS).forEach(([key, field]) => numberField(amounts, () => data.ads, key, field));
    const coins = $('coins');
    coins.replaceChildren();
    Object.entries(C.COINS).forEach(([key, field]) => numberField(coins, () => data, key, field));
    $('daily').value = data.daily.join(', ');

    const tasks = $('tasks');
    tasks.replaceChildren();
    data.tasks.forEach((task, i) => {
      const row = make(tasks, 'div', { className: 'task' });
      const kind = make(row, 'select', { ariaLabel: `Task ${i + 1}` });
      if (!C.TASKS[task.kind]) make(kind, 'option', { value: task.kind, textContent: task.kind });
      Object.entries(C.TASKS).forEach(([value, textContent]) => make(kind, 'option', { value, textContent }));
      kind.value = task.kind;
      kind.addEventListener('change', () => edit(() => { data.tasks[i].kind = kind.value; }));
      [['target', 'How many'], ['coins', 'Coins']].forEach(([key, title]) => {
        const input = make(row, 'input', { type: 'number', min: 0, value: task[key], title, ariaLabel: `Task ${i + 1}: ${title}` });
        input.addEventListener('change', () => edit(() => { data.tasks[i][key] = input.value; }));
      });
      make(row, 'button', { className: 'danger', textContent: '✕', title: 'Remove this task' })
        .addEventListener('click', () => edit(() => data.tasks.splice(i, 1)));
    });
  }

  function render() {
    current = Math.min(current, data.divisions.length - 1);
    drawList();
    drawLeague();
    drawRules();
    $('btn-undo').disabled = !history.undo.length;
    $('btn-redo').disabled = !history.redo.length;
  }

  // ---- Actions ----

  const click = (id, fn) => $(id).addEventListener('click', fn);
  click('btn-undo', () => step(history.undo, history.redo));
  click('btn-redo', () => step(history.redo, history.undo));
  click('btn-add', () => edit(() => {
    const copy = JSON.parse(JSON.stringify(league()));
    copy.name = 'New League';
    data.divisions.splice(current + 1, 0, copy);
    current += 1;
  }));
  click('btn-delete', () => edit(() => data.divisions.splice(current, 1)));
  const move = (by) => edit(() => {
    const [d] = data.divisions.splice(current, 1);
    current += by;
    data.divisions.splice(current, 0, d);
  });
  click('btn-up', () => move(-1));
  click('btn-down', () => move(1));
  click('btn-task', () => edit(() => data.tasks.push({ kind: 'goals', target: 5, coins: 25 })));
  $('clubs').addEventListener('change', () => edit(() => { league().clubs = $('clubs').value.split('\n'); }));
  $('daily').addEventListener('change', () => edit(() => { data.daily = readCoins($('daily').value); }));

  // ---- Files ----

  click('btn-open', () => $('file').click());
  $('file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const next = C.normalize(JSON.parse(await file.text()));
      if (dirty && !confirm('Replace your unsaved changes with this file?')) return;
      dirty = false;
      open(next, `Opened ${file.name} · version ${next.version}`);
      storeDraft();
    } catch (error) {
      alert(`Could not open ${file.name}: ${error.message}`);
    }
  });

  async function fetchJson(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  click('btn-revert', async () => {
    if (dirty && !confirm('Throw away your unsaved changes and load data/career.json?')) return;
    try {
      const next = C.normalize(await fetchJson(FILE_URL));
      dirty = false;
      open(next, `Loaded data/career.json · version ${next.version}`);
      storeDraft();
    } catch (e) {
      say(`Could not load ${FILE_URL}: ${e.message}`);
    }
  });

  const dialog = $('save-dialog');

  function openSave() {
    if (document.activeElement) document.activeElement.blur();
    fillProblems($('s-problems'), C.check(data, levelCount));
    $('s-version').value = data.version + 1;
    const rule = 'Phones only take a file with a higher version, and use it from the next start of the app. A season that is already running keeps its old league.';
    $('s-live').textContent = `${rule} Upload it to ${LIVE_URL}.`;
    dialog.returnValue = '';
    dialog.showModal();
    // Only works if the server allows other sites to read the file.
    fetchJson(LIVE_URL).then((live) => {
      $('s-live').textContent = `${rule} Live now: version ${live.version}.`;
      $('s-version').value = Math.max(data.version, Number(live.version) || 0) + 1;
    }, () => {});
  }

  async function saveFile(version) {
    const text = C.serialize(Object.assign({}, data, { version }));
    if (window.showSaveFilePicker) {
      try {
        const handle = await showSaveFilePicker({
          suggestedName: 'career.json',
          types: [{ description: 'Career rules', accept: { 'application/json': ['.json'] } }],
        });
        const out = await handle.createWritable();
        await out.write(text);
        await out.close();
      } catch (e) {
        return say(e.name === 'AbortError' ? 'Save cancelled' : `Could not save: ${e.message}`);
      }
    } else {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.download = 'career.json';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }
    data.version = version;
    dirty = false;
    storeDraft();
    say(`Saved career.json · version ${version}`);
  }

  click('btn-save', openSave);
  dialog.addEventListener('close', () => {
    const version = Math.round(Number($('s-version').value));
    if (dialog.returnValue === 'save' && version >= 1) saveFile(version);
  });

  window.addEventListener('keydown', (e) => {
    if (dialog.open || !data || !(e.metaKey || e.ctrlKey)) return;
    const key = e.key.toLowerCase();
    if (key === 's') { e.preventDefault(); return openSave(); }
    if (e.target.matches('input:not([type="checkbox"]), textarea, select')) return;
    if (key === 'z' || key === 'y') {
      e.preventDefault();
      if (key === 'y' || e.shiftKey) step(history.redo, history.undo);
      else step(history.undo, history.redo);
    }
  });

  // ---- Start ----

  async function boot() {
    let draft = null;
    try {
      draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
      if (draft) draft.data = C.normalize(draft.data);
    } catch (e) {
      draft = null;
    }
    let file = null;
    try {
      file = C.normalize(await fetchJson(FILE_URL));
    } catch (e) {
      say(`Could not load ${FILE_URL}: ${e.message}`);
    }
    try {
      levelCount = (await fetchJson('data/levels.json')).levels.length;
    } catch (e) {
      // The checks fall back to the shipped pack's size.
    }
    if (draft && (draft.dirty || !file || draft.data.version > file.version)) {
      dirty = draft.dirty;
      open(draft.data, dirty ? 'Restored your unsaved changes' : `Restored your last save · version ${draft.data.version}`);
    } else if (file) {
      open(file, `Loaded data/career.json · version ${file.version}`);
    }
  }

  boot();
})();
