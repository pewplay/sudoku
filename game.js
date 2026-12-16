'use strict';
/* Sudoku — PewPlay original. Generator + uniqueness solver written from scratch. */
(function () {
  var MODES = {
    gentle:  { label: 'Gentle',  clues: 40, hints: Infinity, mistakeLimit: Infinity, mult: 1,   winBonus: 500 },
    classic: { label: 'Classic', clues: 32, hints: 3,        mistakeLimit: 3,        mult: 1,   winBonus: 1000 },
    expert:  { label: 'Expert',  clues: 26, hints: 1,        mistakeLimit: 3,        mult: 1.5, winBonus: 1500 }
  };
  var $ = function (id) { return document.getElementById(id); };
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- seeded rng ---------- */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, rand) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1)), t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }

  /* ---------- sudoku core ---------- */
  function peersOf(i) {
    var r = (i / 9) | 0, c = i % 9, out = [], seen = {};
    for (var k = 0; k < 9; k++) { seen[r * 9 + k] = 1; seen[k * 9 + c] = 1; }
    var br = r - (r % 3), bc = c - (c % 3);
    for (var dr = 0; dr < 3; dr++) for (var dc = 0; dc < 3; dc++) seen[(br + dr) * 9 + bc + dc] = 1;
    delete seen[i];
    for (var key in seen) out.push(+key);
    return out;
  }
  var PEERS = [];
  for (var pi = 0; pi < 81; pi++) PEERS.push(peersOf(pi));

  function candidates(grid, i) {
    var used = 0, ps = PEERS[i];
    for (var k = 0; k < ps.length; k++) if (grid[ps[k]]) used |= 1 << grid[ps[k]];
    var out = [];
    for (var d = 1; d <= 9; d++) if (!(used & (1 << d))) out.push(d);
    return out;
  }
  /* Count solutions up to cap (MRV backtracking). */
  function countSolutions(gridIn, cap) {
    var grid = gridIn.slice(), count = 0;
    (function solve() {
      if (count >= cap) return;
      var best = -1, bestC = null;
      for (var i = 0; i < 81; i++) {
        if (grid[i]) continue;
        var c = candidates(grid, i);
        if (c.length === 0) return;
        if (!bestC || c.length < bestC.length) { best = i; bestC = c; if (c.length === 1) break; }
      }
      if (best === -1) { count++; return; }
      for (var k = 0; k < bestC.length; k++) {
        grid[best] = bestC[k]; solve(); grid[best] = 0;
        if (count >= cap) return;
      }
    })();
    return count;
  }
  function fullGrid(rand) {
    var grid = new Array(81).fill(0);
    (function fill(pos) {
      if (pos === 81) return true;
      var ds = shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9], rand);
      for (var k = 0; k < 9; k++) {
        var ok = true, ps = PEERS[pos];
        for (var j = 0; j < ps.length; j++) if (grid[ps[j]] === ds[k]) { ok = false; break; }
        if (!ok) continue;
        grid[pos] = ds[k];
        if (fill(pos + 1)) return true;
        grid[pos] = 0;
      }
      return false;
    })(0);
    return grid;
  }
  /* Dig holes in symmetric pairs, keeping exactly one solution. */
  function generate(mode, seed) {
    var rand = rng(seed == null ? (Math.random() * 4294967296) : seed);
    var solution = fullGrid(rand);
    var puzzle = solution.slice();
    var target = MODES[mode].clues, clues = 81;
    var order = shuffle(Array.from({ length: 81 }, function (_, i) { return i; }), rand);
    var progress = true;
    while (clues > target && progress) {
      progress = false;
      for (var n = 0; n < order.length && clues > target; n++) {
        var i = order[n], j = 80 - i;
        if (!puzzle[i]) continue;
        var pair = (j !== i && puzzle[j] && clues - 2 >= target);
        var a = puzzle[i], b = puzzle[j];
        puzzle[i] = 0; if (pair) puzzle[j] = 0;
        if (countSolutions(puzzle, 2) === 1) {
          clues -= pair ? 2 : 1; progress = true;
        } else if (pair) {
          /* pair breaks uniqueness: try each half on its own */
          puzzle[j] = b;
          if (countSolutions(puzzle, 2) === 1) { clues -= 1; progress = true; }
          else {
            puzzle[i] = a; puzzle[j] = 0;
            if (countSolutions(puzzle, 2) === 1) { clues -= 1; progress = true; }
            else puzzle[j] = b;
          }
        } else puzzle[i] = a;
      }
    }
    return { puzzle: puzzle, solution: solution, clues: clues };
  }

  /* ---------- state ---------- */
  var S = null;
  var settings = { mode: 'classic', muted: false };
  var best = {}, dailyInfo = { last: '', streak: 0 };
  try {
    settings = Object.assign(settings, JSON.parse(localStorage.getItem('sudoku:settings') || '{}'));
    best = JSON.parse(localStorage.getItem('sudoku:best') || '{}');
    dailyInfo = Object.assign(dailyInfo, JSON.parse(localStorage.getItem('sudoku:daily') || '{}'));
  } catch (e) { /* fresh start */ }
  if (!MODES[settings.mode]) settings.mode = 'classic';

  function saveSettings() { try { localStorage.setItem('sudoku:settings', JSON.stringify(settings)); } catch (e) {} }
  function saveGame() {
    if (!S || S.over) return;
    try {
      localStorage.setItem('sudoku:save', JSON.stringify({
        mode: S.mode, daily: S.daily, date: S.date, puzzle: S.puzzle, solution: S.solution,
        values: S.values, notes: S.notes, mistakes: S.mistakes,
        hintsLeft: S.hintsLeft === Infinity ? null : S.hintsLeft,
        score: S.score, streak: S.streak, seconds: S.seconds, sel: S.sel
      }));
    } catch (e) {}
  }
  function clearSave() { try { localStorage.removeItem('sudoku:save'); } catch (e) {} refreshContinue(); }
  function loadSave() {
    try { return JSON.parse(localStorage.getItem('sudoku:save') || 'null'); } catch (e) { return null; }
  }

  /* ---------- sound ---------- */
  var AC = null;
  function tone(freq, dur, delay, type) {
    if (settings.muted) return;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      var t = AC.currentTime + (delay || 0);
      var o = AC.createOscillator(), g = AC.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(0.12, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(AC.destination);
      o.start(t); o.stop(t + dur + 0.02);
    } catch (e) {}
  }
  var sfx = {
    place: function () { tone(660, 0.12); },
    good: function (streak) { tone(660 + Math.min(streak, 8) * 60, 0.14); tone(990 + Math.min(streak, 8) * 60, 0.16, 0.07); },
    bad: function () { tone(180, 0.25, 0, 'sawtooth'); },
    note: function () { tone(440, 0.07); },
    win: function () { [523, 659, 784, 1047].forEach(function (f, i) { tone(f, 0.28, i * 0.13); }); },
    lose: function () { [392, 330, 262].forEach(function (f, i) { tone(f, 0.3, i * 0.16, 'triangle'); }); }
  };

  /* ---------- dom ---------- */
  var boardEl = $('board'), padEl = $('pad'), cells = [], padBtns = [];
  for (var ci = 0; ci < 81; ci++) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'cell'; b.dataset.i = ci; b.setAttribute('role', 'gridcell');
    if (ci % 9 === 2 || ci % 9 === 5) b.classList.add('br');
    if (((ci / 9) | 0) === 2 || ((ci / 9) | 0) === 5) b.classList.add('bb');
    b.addEventListener('click', (function (i) { return function () { select(i, true); }; })(ci));
    boardEl.appendChild(b); cells.push(b);
  }
  for (var d = 1; d <= 9; d++) {
    var pb = document.createElement('button');
    pb.type = 'button'; pb.dataset.d = d;
    pb.innerHTML = d + '<span class="left"></span>';
    pb.setAttribute('aria-label', 'Place ' + d);
    pb.addEventListener('click', (function (digit) { return function () { input(digit, false); }; })(d));
    padEl.appendChild(pb); padBtns.push(pb);
  }

  function fmtTime(s) { return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function log(msg) { $('log').textContent = msg; }

  function conflicts() {
    var bad = {};
    for (var i = 0; i < 81; i++) {
      if (!S.values[i]) continue;
      var ps = PEERS[i];
      for (var k = 0; k < ps.length; k++) if (S.values[ps[k]] === S.values[i]) { bad[i] = 1; bad[ps[k]] = 1; }
    }
    return bad;
  }

  function render(popIndex) {
    if (!S) return;
    var bad = conflicts();
    var selVal = S.sel >= 0 ? S.values[S.sel] : 0;
    var peerSet = {};
    if (S.sel >= 0) PEERS[S.sel].forEach(function (p) { peerSet[p] = 1; });
    var counts = new Array(10).fill(0), left = 0;
    for (var i = 0; i < 81; i++) {
      var v = S.values[i];
      if (v) counts[v]++; else left++;
      var el = cells[i], r = ((i / 9) | 0) + 1, c = (i % 9) + 1;
      el.className = 'cell' + (i % 9 === 2 || i % 9 === 5 ? ' br' : '') +
        (((i / 9) | 0) === 2 || ((i / 9) | 0) === 5 ? ' bb' : '') +
        (S.given[i] ? ' given' : v ? ' mine' : '') +
        (peerSet[i] ? ' peer' : '') +
        (selVal && v === selVal && i !== S.sel ? ' same' : '') +
        (i === S.sel ? ' sel' : '') + (bad[i] ? ' bad' : '') +
        (i === popIndex && !reduced ? ' pop' : '');
      if (v) {
        el.innerHTML = '<span class="digit">' + v + '</span>';
        el.setAttribute('aria-label', 'Row ' + r + ', column ' + c + ': ' + v +
          (S.given[i] ? ', given clue' : '') + (bad[i] ? ', clashes with another ' + v : ''));
      } else if (S.notes[i]) {
        var html = '<span class="notes" aria-hidden="true">', names = [];
        for (var n = 1; n <= 9; n++) {
          var has = S.notes[i] & (1 << n);
          html += '<span>' + (has ? n : '') + '</span>';
          if (has) names.push(n);
        }
        el.innerHTML = html + '</span>';
        el.setAttribute('aria-label', 'Row ' + r + ', column ' + c + ': empty, notes ' + names.join(', '));
      } else {
        el.innerHTML = '';
        el.setAttribute('aria-label', 'Row ' + r + ', column ' + c + ': empty');
      }
    }
    padBtns.forEach(function (btn, idx) {
      var missing = 9 - counts[idx + 1];
      btn.querySelector('.left').textContent = missing > 0 ? missing : '✓';
      btn.classList.toggle('done', missing <= 0);
      btn.setAttribute('aria-label', 'Place ' + (idx + 1) + ', ' + Math.max(missing, 0) + ' still missing');
    });
    $('hud-mode-name').textContent = (S.daily ? '★ Daily' : MODES[S.mode].label) +
      (S.mode === 'expert' && !S.daily ? ' ×1.5' : '');
    $('hud-mode-sub').textContent = S.clues + ' clues · ' + left + ' cells left · ' +
      (S.hintsLeft === Infinity ? 'endless hints' : S.hintsLeft + (S.hintsLeft === 1 ? ' hint' : ' hints') + ' left') +
      ' · 1–9 once each';
    $('sb-time').textContent = fmtTime(S.seconds);
    $('sb-mistakes').textContent = S.mistakes +
      (MODES[S.mode].mistakeLimit === Infinity ? '' : '/' + MODES[S.mode].mistakeLimit);
    $('sb-score').textContent = S.score.toLocaleString('en-GB');
    $('sb-progress-fill').style.width = Math.round((81 - left) / 81 * 100) + '%';
    $('btn-hint').setAttribute('aria-label', 'Hint' +
      (S.hintsLeft === Infinity ? ' (unlimited)' : ' (' + S.hintsLeft + ' left)'));
    $('btn-notes').setAttribute('aria-pressed', S.notesMode ? 'true' : 'false');
    $('notes-state').textContent = S.notesMode ? 'on' : 'off';
  }

  /* ---------- game flow ---------- */
  function todayKey() {
    var t = new Date();
    return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2) + '-' + ('0' + t.getDate()).slice(-2);
  }
  function dailySeed() {
    var s = todayKey(), h = 2166136261;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function startGame(mode, opts) {
    opts = opts || {};
    var gen = generate(mode, opts.seed);
    S = {
      mode: mode, daily: !!opts.daily, date: opts.daily ? todayKey() : '',
      puzzle: gen.puzzle, solution: gen.solution, clues: gen.clues,
      given: gen.puzzle.map(function (v) { return v !== 0; }),
      values: gen.puzzle.slice(), notes: new Array(81).fill(0),
      sel: gen.puzzle.indexOf(0), notesMode: false,
      mistakes: 0, hintsLeft: MODES[mode].hints, score: 0, streak: 0,
      seconds: 0, paused: false, over: false, history: []
    };
    showPlay();
    log((S.daily ? '★ Daily puzzle' : MODES[mode].label + ' puzzle') + ' — ' + gen.clues +
      ' clues, exactly one solution. Pick a cell, then a digit.');
    render(); saveGame();
  }
  function resumeGame(saved) {
    S = {
      mode: saved.mode, daily: !!saved.daily, date: saved.date || '',
      puzzle: saved.puzzle, solution: saved.solution,
      clues: saved.puzzle.filter(function (v) { return v; }).length,
      given: saved.puzzle.map(function (v) { return v !== 0; }),
      values: saved.values, notes: saved.notes, sel: saved.sel == null ? -1 : saved.sel,
      notesMode: false, mistakes: saved.mistakes || 0,
      hintsLeft: saved.hintsLeft == null ? Infinity : saved.hintsLeft,
      score: saved.score || 0, streak: saved.streak || 0,
      seconds: saved.seconds || 0, paused: false, over: false, history: []
    };
    showPlay();
    log('Welcome back — your saved ' + (S.daily ? 'daily ' : MODES[S.mode].label + ' ') + 'puzzle is just as you left it.');
    render();
  }
  function showPlay() {
    $('start').classList.add('hidden');
    $('play').classList.remove('hidden');
    $('btn-pause').classList.remove('hidden');
    hideOverlay();
    boardEl.style.filter = '';
  }
  function snapshot() {
    S.history.push({
      values: S.values.slice(), notes: S.notes.slice(),
      mistakes: S.mistakes, score: S.score, streak: S.streak, hintsLeft: S.hintsLeft
    });
    if (S.history.length > 200) S.history.shift();
  }
  function select(i, focus) {
    if (!S || S.over || S.paused) return;
    S.sel = i; render();
    if (focus) cells[i].focus({ preventScroll: true });
  }
  function input(digit, forceNote) {
    if (!S || S.over || S.paused || S.sel < 0) return;
    var i = S.sel;
    if (S.given[i]) { log('That is a given clue — it cannot change.'); return; }
    if (S.notesMode || forceNote) {
      if (S.values[i]) { log('Clear the digit before adding notes there.'); return; }
      snapshot();
      S.notes[i] ^= (1 << digit);
      sfx.note();
      log((S.notes[i] & (1 << digit) ? 'Noted ' : 'Removed note ') + digit +
        ' at row ' + (((i / 9) | 0) + 1) + ', column ' + ((i % 9) + 1) + '.');
      render(); saveGame(); return;
    }
    if (S.values[i] === digit) { /* tap again to remove */
      snapshot(); S.values[i] = 0; render(); saveGame();
      log('Removed ' + digit + '.'); return;
    }
    snapshot();
    S.values[i] = digit; S.notes[i] = 0;
    PEERS[i].forEach(function (p) { S.notes[p] &= ~(1 << digit); });
    if (digit === S.solution[i]) {
      S.streak++;
      var pts = Math.round((100 + Math.min(S.streak - 1, 10) * 10) * MODES[S.mode].mult);
      S.score += pts;
      sfx.good(S.streak);
      log('✓ ' + digit + ' is right (+' + pts + (S.streak > 1 ? ', streak ×' + S.streak : '') + ').');
      render(i);
      if (S.values.every(function (v, k) { return v === S.solution[k]; })) { win(); return; }
    } else {
      S.streak = 0; S.mistakes++;
      S.score = Math.max(0, S.score - 50);
      sfx.bad();
      var limit = MODES[S.mode].mistakeLimit;
      log('✕ ' + digit + ' does not belong there. Mistake ' + S.mistakes +
        (limit === Infinity ? '.' : ' of ' + limit + '.'));
      render(i);
      if (S.mistakes >= limit) { lose(); return; }
    }
    saveGame();
  }
  function erase() {
    if (!S || S.over || S.paused || S.sel < 0) return;
    var i = S.sel;
    if (S.given[i]) { log('That is a given clue — it cannot change.'); return; }
    if (!S.values[i] && !S.notes[i]) return;
    snapshot(); S.values[i] = 0; S.notes[i] = 0;
    log('Cleared row ' + (((i / 9) | 0) + 1) + ', column ' + ((i % 9) + 1) + '.');
    render(); saveGame();
  }
  function undo() {
    if (!S || S.over || S.paused || !S.history.length) { if (S) log('Nothing to undo.'); return; }
    var h = S.history.pop();
    S.values = h.values; S.notes = h.notes; S.mistakes = h.mistakes;
    S.score = h.score; S.streak = h.streak; S.hintsLeft = h.hintsLeft;
    log('Undone.'); render(); saveGame();
  }
  function hint() {
    if (!S || S.over || S.paused) return;
    if (S.hintsLeft <= 0) { log('No hints left in ' + MODES[S.mode].label + ' — trust your notes!'); return; }
    var i = S.sel;
    if (i < 0 || S.given[i] || S.values[i] === S.solution[i]) {
      i = S.values.findIndex(function (v, k) { return v !== S.solution[k]; });
    }
    if (i < 0) return;
    snapshot();
    if (S.hintsLeft !== Infinity) S.hintsLeft--;
    S.sel = i; S.values[i] = S.solution[i]; S.notes[i] = 0;
    PEERS[i].forEach(function (p) { S.notes[p] &= ~(1 << S.solution[i]); });
    S.score += 25;
    sfx.place();
    log('💡 Hint: row ' + (((i / 9) | 0) + 1) + ', column ' + ((i % 9) + 1) + ' is ' + S.solution[i] +
      (S.hintsLeft === Infinity ? '.' : ' (' + S.hintsLeft + ' hints left).'));
    render(i);
    if (S.values.every(function (v, k) { return v === S.solution[k]; })) { win(); return; }
    saveGame();
  }
  function win() {
    S.over = true;
    var timeBonus = Math.max(0, 1800 - S.seconds);
    var bonus = Math.round((MODES[S.mode].winBonus + timeBonus) * MODES[S.mode].mult);
    S.score += bonus;
    sfx.win();
    clearSave();
    var key = S.daily ? 'daily' : S.mode;
    var prev = best[key] || {};
    var newBest = !prev.score || S.score > prev.score;
    best[key] = {
      score: Math.max(prev.score || 0, S.score),
      time: prev.time == null ? S.seconds : Math.min(prev.time, S.seconds)
    };
    try { localStorage.setItem('sudoku:best', JSON.stringify(best)); } catch (e) {}
    var extra = '';
    if (S.daily) {
      var y = new Date(Date.now() - 86400000);
      var yKey = y.getFullYear() + '-' + ('0' + (y.getMonth() + 1)).slice(-2) + '-' + ('0' + y.getDate()).slice(-2);
      if (dailyInfo.last !== S.date) {
        dailyInfo.streak = dailyInfo.last === yKey ? dailyInfo.streak + 1 : 1;
        dailyInfo.last = S.date;
        try { localStorage.setItem('sudoku:daily', JSON.stringify(dailyInfo)); } catch (e) {}
      }
      extra = ' Daily streak: ' + dailyInfo.streak + ' day' + (dailyInfo.streak === 1 ? '' : 's') + '.';
    }
    render();
    showOverlay('Solved!', S.daily ? '★ Daily grid complete' : MODES[S.mode].label + ' grid complete',
      'Every row, column and box holds 1–9 exactly once. Solve bonus +' + bonus.toLocaleString('en-GB') +
      (newBest ? ' — new best score!' : '.') + extra,
      [['Time', fmtTime(S.seconds)], ['Mistakes', S.mistakes], ['Score', S.score.toLocaleString('en-GB')],
       ['Best score', best[key].score.toLocaleString('en-GB')], ['Best time', fmtTime(best[key].time)]],
      'New puzzle', function () { startGame(S.mode); },
      '★ Daily puzzle', function () { startGame('classic', { daily: true, seed: dailySeed() }); });
    refreshRecord();
  }
  function lose() {
    S.over = true;
    sfx.lose();
    render();
    showOverlay('Out of mistakes', MODES[S.mode].label + ' grid',
      'Three wrong digits and the grid locks. The same puzzle is still there — retry it with a clean mistake count (score halved), or deal a fresh one.',
      [['Time', fmtTime(S.seconds)], ['Score', S.score.toLocaleString('en-GB')],
       ['Cells left', S.values.filter(function (v, k) { return v !== S.solution[k]; }).length]],
      'Retry this puzzle', function () {
        S.over = false; S.mistakes = 0; S.streak = 0; S.score = Math.floor(S.score / 2);
        hideOverlay(); render(); saveGame();
        log('Same puzzle, fresh mistakes. Score halved to ' + S.score.toLocaleString('en-GB') + '.');
      },
      'New puzzle', function () { startGame(S.mode); });
  }

  /* ---------- overlay / pause ---------- */
  var ovMainFn = null, ovAltFn = null;
  function showOverlay(eyebrow, name, text, stats, mainLabel, mainFn, altLabel, altFn) {
    $('ov-title').textContent = eyebrow;
    $('ov-name').textContent = name;
    $('ov-text').textContent = text;
    $('ov-stats').innerHTML = stats.map(function (s) {
      return '<dt>' + s[0] + '</dt><dd>' + s[1] + '</dd>';
    }).join('');
    $('ov-main').textContent = mainLabel; ovMainFn = mainFn;
    $('ov-alt').textContent = altLabel; ovAltFn = altFn;
    $('overlay').classList.remove('hidden');
    $('ov-main').focus({ preventScroll: true });
  }
  function hideOverlay() { $('overlay').classList.add('hidden'); }
  function pause() {
    if (!S || S.over) return;
    if (S.paused) { resume(); return; }
    S.paused = true;
    boardEl.style.filter = 'blur(9px)';
    showOverlay('Paused', 'Take a breath',
      'The timer is stopped and the grid is hidden. Resume when you are ready.',
      [['Time', fmtTime(S.seconds)], ['Score', S.score.toLocaleString('en-GB')], ['Mistakes', S.mistakes]],
      'Resume', resume,
      'New puzzle', function () { S.paused = false; startGame(S.mode); });
  }
  function resume() {
    if (!S) return;
    S.paused = false;
    boardEl.style.filter = '';
    hideOverlay(); render();
  }
  $('ov-main').addEventListener('click', function () { if (ovMainFn) ovMainFn(); });
  $('ov-alt').addEventListener('click', function () { if (ovAltFn) ovAltFn(); });
  $('ov-menu').addEventListener('click', function () {
    if (S && !S.over) saveGame();
    if (S) S.paused = false;
    boardEl.style.filter = '';
    hideOverlay();
    $('play').classList.add('hidden');
    $('btn-pause').classList.add('hidden');
    $('start').classList.remove('hidden');
    refreshContinue(); refreshRecord();
  });

  setInterval(function () {
    if (S && !S.paused && !S.over && !$('play').classList.contains('hidden')) {
      S.seconds++;
      $('sb-time').textContent = fmtTime(S.seconds);
      if (S.seconds % 10 === 0) saveGame();
    }
  }, 1000);
  document.addEventListener('visibilitychange', function () {
    if (document.hidden && S && !S.over && !S.paused && !$('play').classList.contains('hidden')) pause();
  });

  /* ---------- controls ---------- */
  $('btn-undo').addEventListener('click', undo);
  $('btn-hint').addEventListener('click', hint);
  $('btn-pause').addEventListener('click', pause);
  $('btn-erase').addEventListener('click', erase);
  $('btn-new').addEventListener('click', function () { if (S) startGame(S.mode); });
  $('btn-notes').addEventListener('click', function () {
    if (!S) return;
    S.notesMode = !S.notesMode;
    log('Notes ' + (S.notesMode ? 'on — digits become pencil marks.' : 'off — digits go in for real.'));
    render();
  });
  function refreshSound() {
    $('btn-sound').setAttribute('aria-pressed', settings.muted ? 'false' : 'true');
    $('btn-sound').setAttribute('aria-label', settings.muted ? 'Sound off' : 'Sound on');
    var wave = $('btn-sound').querySelector('.wave');
    if (wave) wave.style.display = settings.muted ? 'none' : '';
  }
  $('btn-sound').addEventListener('click', function () {
    settings.muted = !settings.muted; saveSettings(); refreshSound();
    if (!settings.muted) sfx.place();
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsElement()) return; // Esc esce dal fullscreen, niente pausa
    if ($('play').classList.contains('hidden')) return;
    var overlayOpen = !$('overlay').classList.contains('hidden');
    if (e.key === 'Escape' || e.key.toLowerCase() === 'p') {
      if (S && S.paused) resume(); else if (!overlayOpen) pause();
      return;
    }
    if (overlayOpen || !S || S.over || S.paused) return;
    var k = e.key;
    var digitMatch = /^Digit([1-9])$/.exec(e.code || '') || /^Numpad([1-9])$/.exec(e.code || '');
    if (digitMatch) { input(+digitMatch[1], e.shiftKey); e.preventDefault(); }
    else if (/^[1-9]$/.test(k)) { input(+k, e.shiftKey); e.preventDefault(); }
    else if (k === 'Delete' || k === 'Backspace' || k === '0') { erase(); e.preventDefault(); }
    else if (k.toLowerCase() === 'n') { $('btn-notes').click(); }
    else if (k.toLowerCase() === 'u' || (e.ctrlKey && k.toLowerCase() === 'z')) { undo(); e.preventDefault(); }
    else if (k.toLowerCase() === 'h') { hint(); }
    else if (k.toLowerCase() === 'm') { $('btn-sound').click(); }
    else if (k.indexOf('Arrow') === 0 && S.sel >= 0) {
      var r = (S.sel / 9) | 0, c = S.sel % 9;
      if (k === 'ArrowUp') r = (r + 8) % 9;
      if (k === 'ArrowDown') r = (r + 1) % 9;
      if (k === 'ArrowLeft') c = (c + 8) % 9;
      if (k === 'ArrowRight') c = (c + 1) % 9;
      select(r * 9 + c, true);
      e.preventDefault();
    }
  });

  /* ---------- start screen ---------- */
  document.querySelectorAll('[data-start-mode]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      settings.mode = btn.dataset.startMode; saveSettings(); refreshRecord();
      startGame(settings.mode);
    });
  });
  $('btn-daily').addEventListener('click', function () {
    startGame('classic', { daily: true, seed: dailySeed() });
  });
  $('btn-continue').addEventListener('click', function () {
    var saved = loadSave();
    if (saved) resumeGame(saved);
  });
  function refreshContinue() {
    var saved = loadSave();
    var btn = $('btn-continue');
    if (saved && saved.values) {
      btn.classList.remove('hidden');
      btn.textContent = 'Continue ' + (saved.daily ? 'daily' : MODES[saved.mode].label) +
        ' puzzle (' + fmtTime(saved.seconds || 0) + ')';
    } else btn.classList.add('hidden');
  }
  function refreshRecord() {
    var parts = [];
    ['gentle', 'classic', 'expert', 'daily'].forEach(function (key) {
      if (best[key]) parts.push((key === 'daily' ? '★ Daily' : MODES[key].label) +
        ' best ' + best[key].score.toLocaleString('en-GB') + ' · ' + fmtTime(best[key].time));
    });
    if (dailyInfo.streak) parts.push('Daily streak ' + dailyInfo.streak + 'd');
    $('record').textContent = parts.length ? parts.join('   ·   ') :
      'Gentle for a coffee break, Expert when you mean it. Progress saves on this device.';
  }
  refreshContinue(); refreshRecord(); refreshSound();


  /* ---------- fullscreen: pulsante rosso dentro il gioco, anche in menu ---------- */
  /* Safari iPhone non ha il fullscreen degli elementi: pulsante nascosto.
     Se la richiesta viene rifiutata (iframe senza allowfullscreen) si nasconde. */
  var btnFs = $('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  /* ---------- test / screenshot hooks ---------- */
  function arrange(kind) {
    var mode = MODES[kind] ? kind : 'classic';
    startGame(mode, { seed: 20261214 });
    var empties = [];
    S.values.forEach(function (v, i) { if (!v) empties.push(i); });
    var fill = kind === 'gentle' ? 14 : kind === 'expert' ? 6 : 10;
    for (var n = 0; n < Math.min(fill, empties.length); n++) {
      var i = empties[n * 2 % empties.length];
      S.values[i] = S.solution[i];
    }
    var noted = 0;
    for (var m = 0; m < empties.length && noted < 5; m++) {
      var j = empties[m];
      if (S.values[j]) continue;
      var cands = candidates(S.values, j).slice(0, 3);
      cands.forEach(function (dgt) { S.notes[j] |= (1 << dgt); });
      noted++;
    }
    S.seconds = kind === 'expert' ? 754 : 263;
    S.score = kind === 'expert' ? 1350 : 900;
    S.streak = 3;
    S.sel = empties.find(function (i) { return !S.values[i]; });
    log(MODES[mode].label + ' puzzle — ' + S.clues + ' clues, exactly one solution. Notes are on the tricky cells.');
    render();
    return S;
  }
  window.Sudoku = {
    generate: generate, countSolutions: countSolutions, arrange: arrange,
    start: startGame, input: input, select: select, hint: hint, undo: undo,
    state: function () { return S; }, modes: MODES
  };
})();
