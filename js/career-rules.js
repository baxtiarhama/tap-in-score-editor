/**
 * Tap In Score — career rules: fields, limits and checks. Mirrors
 * hit_the_bar_core/lib/src/models/career_config.dart, which clamps the same way.
 */
(function (root) {
  'use strict';

  const MAX = 100000;
  /** key: [label, default, min, max, help] */
  const LEAGUE = {
    kicks: ['Free kicks a match', 5, 1, 11],
    kickSeconds: ['Seconds per kick', 30, 30, 180],
    rivalGoals: ['Rival goals a match', 1.2, 0, 10, 'Average for a mid-table club; the weakest scores 30% less, the strongest 30% more'],
    fromLevel: ['Kicks from level', 1, 1, 9999],
    toLevel: ['to level', 40, 1, 9999],
    winCoins: ['Coins for a win', 30, 0, MAX],
    drawCoins: ['Coins for a draw', 10, 0, MAX],
    goalCoins: ['Coins per goal', 5, 0, MAX],
    promote: ['Clubs going up', 2, 0, 20, 'Not used in the last league: first place wins the cup'],
    relegate: ['Clubs going down', 0, 0, 20, 'Not used in the first league'],
  };
  const COINS = {
    extraKickCoins: ['Price of an extra kick', 60, 0, MAX],
    starCoins: ['Per new star in the levels', 10, 0, MAX],
    allTasksCoins: ['Bonus for all daily tasks', 50, 0, MAX],
  };
  const OFFERS = {
    extraKick: 'Extra kick when a goal would change the result',
    doubleMatch: 'Double coins after a match',
    doubleSeason: 'Double the season prize',
    doubleDaily: 'Double the daily reward',
    saveStreak: 'Save a broken daily streak',
  };
  const ADS = {
    sponsorCoins: ['Sponsor ad pays', 40, 0, MAX],
    sponsorPerDay: ['Sponsor ads a day', 5, 0, 50, '0 turns the sponsor off'],
    sponsorMinutes: ['Minutes between them', 10, 0, 1440],
    matchesPerInterstitial: ['Matches per full-screen ad', 2, 0, 100, '0 turns ads between matches off'],
    adFreeMatches: ['Ad-free first matches', 3, 0, 1000],
  };
  const TASKS = {
    goals: 'Score goals',
    wins: 'Win career matches',
    matches: 'Play career matches',
    top: 'Score in the top row',
    hattrick: 'Score 3 in a row',
  };

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  function number(raw, [, fallback, lo, hi], whole = true) {
    const v = raw === '' || raw == null || !Number.isFinite(Number(raw)) ? fallback : Number(raw);
    return clamp(whole ? Math.round(v) : Math.round(v * 100) / 100, lo, hi);
  }
  const coinList = (raw) => (Array.isArray(raw) ? raw : []).map((v) => number(v, ['', 0, 0, MAX]));
  function fill(target, fields) {
    Object.keys(fields).forEach((key) => {
      target[key] = number(target[key], fields[key], key !== 'rivalGoals');
    });
  }

  /** Returns a clean copy. Unknown fields are kept as they are. */
  function normalize(raw) {
    if (!raw || !Array.isArray(raw.divisions) || !raw.divisions.length) {
      throw new Error('This file has no divisions[] list.');
    }
    const data = JSON.parse(JSON.stringify(raw));
    data.version = Math.max(0, Math.round(Number(data.version) || 0));
    data.ads = Object.assign({}, data.ads);
    Object.keys(OFFERS).forEach((key) => { data.ads[key] = data.ads[key] !== false; });
    fill(data.ads, ADS);
    fill(data, COINS);
    data.daily = coinList(data.daily);
    if (!data.daily.length) data.daily = [20];
    data.tasks = (Array.isArray(data.tasks) ? data.tasks : []).map((t) => Object.assign({}, t, {
      target: number(t.target, ['', 1, 1, 1000]),
      coins: number(t.coins, ['', 0, 0, MAX]),
    }));
    data.divisions.forEach((d) => {
      d.name = String(d.name || 'League').trim();
      d.clubs = (Array.isArray(d.clubs) ? d.clubs : []).map((c) => String(c).trim()).filter(Boolean);
      d.prizes = coinList(d.prizes);
      fill(d, LEAGUE);
    });
    return data;
  }

  /** Problems with the whole file: [{ league, text, error }]. */
  function check(data, levelCount) {
    const out = [];
    data.divisions.forEach((d, i) => {
      const add = (text, error) => out.push({ league: i, text: `${d.name}: ${text}`, error: !!error });
      if (d.clubs.length < 3) add('needs at least 3 rivals', true);
      if (d.clubs.length % 2 === 0) add('needs an odd number of rivals, or the last one is left out', true);
      if (new Set(d.clubs).size < d.clubs.length) add('has the same rival twice', true);
      if (d.toLevel < d.fromLevel) add('“to level” is lower than “from level”', true);
      if (levelCount && d.toLevel > levelCount) add(`uses level ${d.toLevel}, but the pack has ${levelCount}`, true);
      if (d.toLevel - d.fromLevel + 1 < d.clubs.length * d.kicks) {
        add(`has ${d.toLevel - d.fromLevel + 1} levels for ${d.clubs.length * d.kicks} kicks, so spots repeat within a season`);
      }
      if (d.promote + (i ? d.relegate : 0) > d.clubs.length) add('sends too many clubs up or down', true);
      if (i < data.divisions.length - 1 && !d.promote) add('nobody goes up, so players are stuck here', true);
    });
    const names = data.divisions.map((d) => d.name);
    if (new Set(names).size < names.length) out.push({ league: -1, text: 'Two leagues share a name, so their trophies are counted together' });
    const n = data.tasks.length;
    if (n < 3) out.push({ league: -1, text: 'Fewer than 3 daily tasks' });
    data.tasks.forEach((t, i) => {
      if (!TASKS[t.kind]) out.push({ league: -1, text: `Task ${i + 1}: the app does not know “${t.kind}”`, error: true });
    });
    return out;
  }

  /** Chances of 0, 1, 2… hits for independent tries. */
  const spread = (chances) => chances.reduce((dist, p) => {
    const next = Array(dist.length + 1).fill(0);
    dist.forEach((v, i) => { next[i] += v * (1 - p); next[i + 1] += v * p; });
    return next;
  }, [1]);

  /**
   * One average match. skill 1 scores as often as the pack's measured best
   * swipe: about 97% on the first level, 37% on the last.
   */
  function estimate(d, skill, levelCount) {
    const width = (d.toLevel - d.fromLevel + 1) / d.kicks;
    const you = spread(Array.from({ length: d.kicks }, (_, k) => {
      const at = clamp((d.fromLevel - 1 + (k + 0.5) * width) / Math.max(1, levelCount - 1), 0, 1);
      return (0.97 - 0.6 * at ** 0.8) * skill;
    }));
    const rival = spread(Array(d.kicks).fill(clamp(d.rivalGoals / d.kicks, 0, 0.9)));
    let win = 0;
    let draw = 0;
    let goals = 0;
    you.forEach((p, a) => {
      goals += p * a;
      rival.forEach((q, b) => {
        if (a > b) win += p * q;
        if (a === b) draw += p * q;
      });
    });
    return { goals, win, draw, coins: win * d.winCoins + draw * d.drawCoins + goals * d.goalCoins };
  }

  /** Short lists on one line, everything else indented. */
  const serialize = (data) => `${JSON.stringify(data, null, 2)
    .replace(/\[\s+([^[\]{}]+?)\s+\]/g, (_, body) => `[${body.replace(/\s*\n\s*/g, ' ')}]`)
    .replace(/\{\s+("kind"[^{}]+?)\s+\}/g, (_, body) => `{ ${body.replace(/\s*\n\s*/g, ' ')} }`)}\n`;

  root.HTB = root.HTB || {};
  root.HTB.Career = { LEAGUE, COINS, OFFERS, ADS, TASKS, number, normalize, check, estimate, serialize };
  if (typeof module !== 'undefined') module.exports = root.HTB.Career;
})(typeof window !== 'undefined' ? window : globalThis);
