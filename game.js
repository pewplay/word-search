/* Word Search by PewPlay — zero-bar puzzle-magazine HUD (mode top-left,
   big found/clock scoreboard top-centre, red fullscreen top-right also
   in the menu, mini ping bottom-left online only) over the original
   code, art and sounds.
   On your own is the original game: twelve themes, Easy 8x8 (words
   across or down), Medium 10x10 (diagonals too), Hard 12x12 (all
   eight directions, backwards included), drag from first letter to
   last, best time per difficulty. A hint flashes a first letter and
   adds 15 seconds to the clock.
   Races (vs Computer, 2 players split screen, Online) share one grid
   from a common seed: the first player to drag across a word claims
   it and it is gone for both, so most words wins when the grid is
   cleared (a tie is possible on even splits).
   Online is real time (latency rule 4a): pewplay-net.js carries the
   score and its velocity, your own selection moves in the same frame
   as the pointer, the rival runner is extrapolated by velocity x
   message age (capped at 100 ms), and the host arbitrates every
   claim. To cancel the host's head start, the host's own claim is
   held for half the measured round trip (capped 250 ms): a guest
   claim for the same word arriving inside that window was sent
   first and wins it. */
(function () {
  'use strict';

  var THEMES = {
    Animals: 'TIGER ZEBRA HORSE MONKEY RABBIT TURTLE PARROT DOLPHIN GIRAFFE PANDA KOALA LION WOLF CAMEL OTTER EAGLE BEAR FOX',
    Food: 'PIZZA PASTA BREAD CHEESE BURGER SALAD SOUP NOODLE TACO HONEY BUTTER COOKIE PANCAKE RICE OMELET WAFFLE',
    Space: 'PLANET COMET GALAXY ORBIT ROCKET METEOR NEBULA STAR MOON SATURN MARS COSMOS ASTEROID ECLIPSE SOLAR VENUS',
    Sports: 'SOCCER TENNIS HOCKEY RUGBY GOLF BOXING SKIING CYCLING ROWING KARATE SURFING ARCHERY BASEBALL CRICKET JUDO',
    Nature: 'FOREST RIVER MOUNTAIN VALLEY MEADOW CANYON DESERT ISLAND LAKE BREEZE FLOWER JUNGLE CLIFF PEBBLE MOSS FERN',
    Ocean: 'WHALE SHARK CORAL WAVE TIDE SQUID CRAB SEAHORSE OCTOPUS REEF ANCHOR SHELL OYSTER LOBSTER SAILOR HARBOR',
    Music: 'GUITAR PIANO DRUMS VIOLIN FLUTE MELODY RHYTHM CHORUS TEMPO HARP TRUMPET SONG CELLO BANJO OPERA CHORD',
    Weather: 'SUNNY CLOUD STORM THUNDER RAINBOW SNOW FROST BREEZE TORNADO DRIZZLE FOG HAIL MONSOON CLIMATE WIND HUMID',
    Jobs: 'DOCTOR TEACHER PILOT CHEF NURSE FARMER BAKER PLUMBER ARTIST DENTIST LAWYER WRITER JUDGE BARBER TAILOR',
    Fruits: 'APPLE BANANA CHERRY MANGO GRAPE LEMON MELON PEACH PEAR PLUM KIWI ORANGE PAPAYA LIME APRICOT COCONUT',
    Colors: 'RED BLUE GREEN YELLOW PURPLE ORANGE PINK BLACK WHITE BROWN SILVER GOLD VIOLET INDIGO MAROON TEAL BEIGE',
    Travel: 'TICKET PASSPORT AIRPORT HOTEL LUGGAGE BEACH CRUISE MAP COMPASS TRAIN JOURNEY CAMERA TOURIST VISA SUITCASE'
  };
  var THEME_NAMES = Object.keys(THEMES);
  var GRID_NAMES = ['Easy', 'Medium', 'Hard'];
  var SIZE = [8, 10, 12], COUNT = [7, 10, 13];
  var DIRS = [
    [[1, 0], [0, 1]],
    [[1, 0], [0, 1], [1, 1], [1, -1]],
    [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1]]
  ];
  /* highlighter-pen palette for found words (no violet) */
  var HUES = ['#ffd93b', '#8ce8c3', '#ffb3c7', '#9fd8ff', '#ffc48f', '#c3f584', '#7fe0d4', '#ffe08a', '#f9a8d4', '#a5d8ff', '#b2f2bb', '#ffd8a8', '#d0ebff'];
  var SEAT_COL = ['#1d4e89', '#d95d26'];   /* blue ink vs orange pen */
  var SEAT_MARK = ['●', '■'];
  var LEVEL_NAMES = ['Easy', 'Normal', 'Hard'];
  /* CPU seconds per word before grid/word factors (calibrated in
     simulation of the claim race, see report) */
  var CPU_BASE = [20, 14, 9];
  var CPU_GRID = [1, 1.35, 1.75];

  /* ---------- storage: old keys kept, same formats ---------- */
  function sget(key, fb) {
    try {
      var v = localStorage.getItem('word-search:' + key);
      return v === null ? fb : JSON.parse(v);
    } catch (e) { return fb; }
  }
  function sset(key, v) {
    try { localStorage.setItem('word-search:' + key, JSON.stringify(v)); } catch (e) {}
  }
  var gridLevel = sget('level', 0) | 0;      /* old key: grid difficulty */
  var cpuLevel = sget('cpu', 1) | 0;
  var muted = !!sget('muted', false);        /* old key */
  if (gridLevel < 0 || gridLevel > 2) gridLevel = 0;
  if (cpuLevel < 0 || cpuLevel > 2) cpuLevel = 1;

  /* ---------- dom ---------- */
  function $(id) { return document.getElementById(id); }
  var hud = $('hud-mode'), stage = $('stage'), startScr = $('start'), overlay = $('overlay');
  var hudMode = $('hud-mode-name'), hudSub = $('hud-sub');
  var hudTime = $('hud-time'), hudScore = $('hud-score'), pingEl = $('ping'), pingMs = $('ping-ms');
  var scoreboard = $('scoreboard');
  var sbNameL = $('sb-name-l'), sbNameR = $('sb-name-r');
  var sbScoreL = $('sb-score-l'), sbScoreR = $('sb-score-r');
  var sbSideL = $('sb-side-l'), sbSideR = $('sb-side-r');
  var track = $('track'), resultEl = $('result'), hintEl = $('hint'), countdownEl = $('countdown');
  var runnerYou = $('runner-you'), runnerRival = $('runner-rival');
  var nameYou = $('name-you'), nameRival = $('name-rival');
  var scoreYou = $('score-you'), scoreRival = $('score-rival');
  var ovTitle = $('ov-title'), ovName = $('ov-name'), ovText = $('ov-text');
  var ovPrimary = $('ov-primary'), ovSecondary = $('ov-secondary');
  var playwrap = $('playwrap'), box2 = $('box2');
  var boardEls = [$('board1'), $('board2')];
  var labelEls = [$('label1'), $('label2')];
  var themeEl = $('theme-name'), wordsEl = $('words');
  var btnHint = $('btn-hint'), btnGiveup = $('btn-giveup');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fmt(s) {
    s = Math.max(0, Math.floor(s));
    return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
  }

  /* ---------- sound (WebAudio, from code) ---------- */
  var AC = null;
  function audio() {
    if (muted) return null;
    try {
      AC = AC || new (window.AudioContext || window.webkitAudioContext)();
      if (AC.state === 'suspended') AC.resume();
      return AC;
    } catch (e) { return null; }
  }
  function beep(freq, dur, type, vol, when) {
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (when || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function sndClick() { beep(660, 0.05, 'triangle', 0.04); }
  function sndFound(n) { beep(523 + n * 20, 0.14, 'triangle', 0.09); beep(659 + n * 20, 0.16, 'triangle', 0.08, 0.06); }
  function sndRival() { beep(392, 0.14, 'triangle', 0.07); beep(330, 0.16, 'triangle', 0.06, 0.07); }
  function sndMiss() { beep(200, 0.07, 'sine', 0.045); }
  function sndCount(go) { beep(go ? 990 : 440, go ? 0.3 : 0.12, 'sine', 0.06); }
  function sndEnd(win) {
    (win ? [659, 880, 1174] : [392, 330, 262]).forEach(function (f, i) { beep(f, 0.22, 'triangle', 0.055, i * 0.13); });
  }

  /* ---------- puzzle: original generation, seeded for races ---------- */
  function buildPuzzle(seed, level) {
    var rand = mulberry32(seed >>> 0);
    var pick = function (arr) { return arr[(rand() * arr.length) | 0]; };
    var N = SIZE[level];
    var theme = pick(THEME_NAMES);
    var pool = THEMES[theme].split(' ').filter(function (w) { return w.length <= N; });
    for (var i = pool.length - 1; i > 0; i--) {
      var j = (rand() * (i + 1)) | 0, tmp = pool[i]; pool[i] = pool[j]; pool[j] = tmp;
    }
    var grid = null, words = [], best = null;
    for (var attempt = 0; attempt < 200; attempt++) {
      grid = Array.from({ length: N }, function () { return Array(N).fill(''); });
      words = [];
      for (var pi = 0; pi < pool.length && words.length < COUNT[level]; pi++) {
        var w = pool[pi], placed = false;
        for (var t = 0; t < 200 && !placed; t++) {
          var d = pick(DIRS[level]), dx = d[0], dy = d[1];
          var x = (rand() * N) | 0, y = (rand() * N) | 0;
          var ex = x + dx * (w.length - 1), ey = y + dy * (w.length - 1);
          if (ex < 0 || ey < 0 || ex >= N || ey >= N) continue;
          var ok = true;
          for (var k = 0; k < w.length; k++) {
            var c = grid[y + dy * k][x + dx * k];
            if (c && c !== w[k]) { ok = false; break; }
          }
          if (!ok) continue;
          for (var k2 = 0; k2 < w.length; k2++) grid[y + dy * k2][x + dx * k2] = w[k2];
          words.push({ w: w, x: x, y: y, dx: dx, dy: dy, color: HUES[words.length % HUES.length] });
          placed = true;
        }
      }
      if (!best || words.length > best.words.length) {
        best = { grid: grid.map(function (r) { return r.slice(); }), words: words.slice() };
      }
      if (words.length >= COUNT[level]) break;
    }
    grid = best.grid; words = best.words;
    var L = 'ABCDEFGHIJKLMNOPRSTUVWYEAIO';
    for (var y2 = 0; y2 < N; y2++) for (var x2 = 0; x2 < N; x2++) {
      if (!grid[y2][x2]) grid[y2][x2] = L[(rand() * L.length) | 0];
    }
    words.sort(function (a, b) { return a.w.localeCompare(b.w); });
    return { N: N, grid: grid, words: words, theme: theme, level: level };
  }
  function wordCells(w) {
    var cells = [];
    for (var i = 0; i < w.w.length; i++) cells.push([w.x + w.dx * i, w.y + w.dy * i]);
    return cells;
  }

  /* ---------- state ---------- */
  var R = null;
  var room = null, net = null;
  var paused = false;
  var overlayAction = null;
  var cellEls = [[], []];   /* per board, row-major */
  var wordLi = {};          /* word -> <li> */

  function newRun(mode, seed, level) {
    var puzzle = buildPuzzle(seed, level);
    R = {
      mode: mode, seed: seed, level: level, puzzle: puzzle,
      phase: 'count', elapsed: 0, hints: 0,
      claimed: {}, scores: [0, 0],
      sel: [null, null], cursor: [{ x: 0, y: 0 }, { x: 0, y: 0 }],
      anchor: [null, null], pointerId: [null, null], kbUsed: [false, false],
      cpuTarget: null, cpuAt: 0,
      rivalScore: 0, rivalVel: 0, rivalAge: 0, rivalAt: 0, rivalShown: 0,
      velWindow: [], lastSample: -1,
      pendingHost: null, resultShown: false,
      againMe: false, againPeer: false, waitShown: false, goSent: false,
      mySeat: room && !room.isHost ? 1 : 0
    };
    resultEl.textContent = '';
    renderPuzzle();
    updateHud();
  }
  function isRace() { return R && R.mode !== 'solo'; }
  function claimedCount() { return Object.keys(R.claimed).length; }

  /* ---------- rendering ---------- */
  function renderPuzzle() {
    var p = R.puzzle;
    themeEl.textContent = p.theme;
    var boards = R.mode === 'duo' ? 2 : 1;
    for (var b = 0; b < 2; b++) {
      var el = boardEls[b];
      el.style.setProperty('--n', p.N);
      el.innerHTML = '';
      cellEls[b] = [];
      if (b >= boards) continue;
      for (var y = 0; y < p.N; y++) for (var x = 0; x < p.N; x++) {
        var c = document.createElement('div');
        c.className = 'cell';
        c.setAttribute('role', 'gridcell');
        c.setAttribute('aria-label', p.grid[y][x] + ' row ' + (y + 1) + ' column ' + (x + 1));
        c.textContent = p.grid[y][x];
        el.appendChild(c);
        cellEls[b].push(c);
      }
    }
    wordsEl.innerHTML = '';
    wordLi = {};
    p.words.forEach(function (w) {
      var li = document.createElement('li');
      var dot = document.createElement('span');
      dot.className = 'dot'; dot.style.background = w.color;
      var span = document.createElement('span');
      span.className = 'w'; span.textContent = w.w;
      var who = document.createElement('span');
      who.className = 'who';
      li.appendChild(dot); li.appendChild(span); li.appendChild(who);
      wordsEl.appendChild(li);
      wordLi[w.w] = li;
    });
    paintClaims();
    paintSelections();
  }
  function cellEl(board, x, y) { return cellEls[board][y * R.puzzle.N + x]; }
  function paintClaims() {
    if (!R) return;
    var boards = R.mode === 'duo' ? 2 : 1;
    for (var b = 0; b < boards; b++) {
      cellEls[b].forEach(function (c) {
        c.classList.remove('found');
        c.style.background = '';
        var m = c.querySelector('.mark');
        if (m) m.remove();
      });
    }
    Object.keys(R.claimed).forEach(function (word) {
      var cl = R.claimed[word];
      var w = R.puzzle.words.find(function (v) { return v.w === word; });
      var col = R.mode === 'solo' ? (w ? w.color : SEAT_COL[0]) : SEAT_COL[cl.seat];
      cl.cells.forEach(function (xy) {
        for (var b2 = 0; b2 < boards; b2++) {
          var c = cellEl(b2, xy[0], xy[1]);
          if (!c) continue;
          c.classList.add('found');
          c.style.background = col + '8c';   /* highlighter swipe */
          if (R.mode !== 'solo' && !c.querySelector('.mark')) {
            var m = document.createElement('span');
            m.className = 'mark'; m.textContent = SEAT_MARK[cl.seat];
            m.style.color = cl.seat ? '#b34718' : '#17406e';
            c.appendChild(m);
          }
        }
      });
      var li = wordLi[word];
      if (li) {
        li.classList.add('done');
        li.querySelector('.who').textContent = R.mode === 'solo' ? '✓' : SEAT_MARK[cl.seat];
        li.querySelector('.who').style.color = cl.seat ? '#d95d26' : '#1d4e89';
      }
    });
  }
  function lineCells(start, end) {
    var dx = end.x - start.x, dy = end.y - start.y;
    var len = Math.max(Math.abs(dx), Math.abs(dy));
    if (!len) return [[start.x, start.y]];
    var ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
    var ux = Math.round(Math.cos(ang)), uy = Math.round(Math.sin(ang));
    var n = len, N = R.puzzle.N;
    while (n > 0 && (start.x + ux * n < 0 || start.y + uy * n < 0 ||
                     start.x + ux * n >= N || start.y + uy * n >= N)) n--;
    var cells = [];
    for (var i = 0; i <= n; i++) cells.push([start.x + ux * i, start.y + uy * i]);
    return cells;
  }
  function paintSelections() {
    if (!R) return;
    var boards = R.mode === 'duo' ? 2 : 1;
    for (var b = 0; b < boards; b++) {
      cellEls[b].forEach(function (c) { c.classList.remove('sel', 'cursor', 'cursor2', 'anchor'); });
      var seat = R.mode === 'duo' ? b : R.mySeat;
      var sel = R.sel[seat];
      if (sel) lineCells(sel.start, sel.end).forEach(function (xy) {
        var c = cellEl(b, xy[0], xy[1]);
        if (c) c.classList.add('sel');
      });
      if (R.phase === 'run' && !paused && R.kbUsed[seat]) {
        var cur = R.cursor[seat];
        var cc = cellEl(b, cur.x, cur.y);
        if (cc) cc.classList.add(seat ? 'cursor2' : 'cursor');
        var an = R.anchor[seat];
        if (an) {
          var ac = cellEl(b, an.x, an.y);
          if (ac) ac.classList.add('anchor');
        }
      }
    }
  }

  /* ---------- claiming ---------- */
  function cellsString(cells) {
    return cells.map(function (xy) { return R.puzzle.grid[xy[1]][xy[0]]; }).join('');
  }
  function matchWord(cells) {
    if (!cells || cells.length < 2) return null;
    var str = cellsString(cells);
    var rev = str.split('').reverse().join('');
    var w = R.puzzle.words.find(function (v) {
      return !R.claimed[v.w] && (v.w === str || v.w === rev);
    });
    return w ? w.w : null;
  }
  function applyClaim(word, seat, cells) {
    if (!R || R.claimed[word]) return false;
    R.claimed[word] = { seat: seat, cells: cells };
    R.scores[seat]++;
    paintClaims();
    var boards = R.mode === 'duo' ? 2 : 1;
    if (!reduced) cells.forEach(function (xy) {
      for (var b = 0; b < boards; b++) {
        var c = cellEl(b, xy[0], xy[1]);
        if (c) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
      }
    });
    if (R.mode === 'solo' || seat === R.mySeat) sndFound(claimedCount());
    else sndRival();
    resultEl.textContent = R.mode === 'solo'
      ? word + ' found! ' + claimedCount() + ' of ' + R.puzzle.words.length + '.'
      : SEAT_MARK[seat] + ' ' + seatName(seat) + ' claimed ' + word + '!';
    updateHud();
    if (R.cpuTarget === word) scheduleCpu(0.45);
    if (claimedCount() >= R.puzzle.words.length) finishRun();
    return true;
  }
  function seatName(seat) {
    if (R.mode === 'duo') return 'Player ' + (seat + 1);
    if (seat === R.mySeat) return 'You';
    return R.mode === 'cpu' ? 'Bot' : 'Rival';
  }
  /* A finished drag / keyboard selection by a local seat. */
  function submitSelection(seat, cells) {
    if (!R || R.phase !== 'run') return;
    var word = matchWord(cells);
    if (!word) { sndMiss(); return; }
    if (R.mode === 'online') {
      if (room && room.isHost) {
        /* Hold my own claim for half the round trip so a guest claim
           sent earlier for the same word can still win it. */
        var rtt = net && net.stats ? (net.stats().rtt || 0) : 0;
        var grace = clamp(rtt / 2, 0, 250);
        if (R.pendingHost && R.pendingHost.word === word) return;
        R.pendingHost = { word: word, cells: cells };
        resultEl.textContent = word + '…';
        setTimeout(function () {
          if (!R || !R.pendingHost || R.pendingHost.word !== word) return;
          R.pendingHost = null;
          if (applyClaim(word, 0, cells)) broadcastClaims();
        }, grace);
      } else {
        resultEl.textContent = word + '…';
        if (net) net.event('claim', { k: 'claim', w: word, cells: cells });
      }
      return;
    }
    applyClaim(word, seat, cells);
  }
  function broadcastClaims() {
    if (!net || !R) return;
    net.event('state', { k: 'state', claimed: R.claimed, scores: R.scores });
  }

  /* ---------- CPU rival ---------- */
  function cpuWordFactor(w) {
    var f = w.w.length / 6;
    if (w.dx && w.dy) f *= 1.25;
    if (w.dx < 0 || w.dy < 0) f *= 1.35;
    return f;
  }
  function scheduleCpu(keep) {
    if (!R || R.mode !== 'cpu' || R.phase !== 'run') return;
    var left = R.puzzle.words.filter(function (w) { return !R.claimed[w.w]; });
    if (!left.length) { R.cpuTarget = null; return; }
    left.sort(function (a, b) { return cpuWordFactor(a) - cpuWordFactor(b); });
    var pickFrom = left.slice(0, Math.max(1, Math.ceil(left.length / 2)));
    var w = pickFrom[(Math.random() * pickFrom.length) | 0];
    R.cpuTarget = w.w;
    var base = CPU_BASE[cpuLevel] * CPU_GRID[R.level] * cpuWordFactor(w);
    var wait = base * (0.55 + Math.random() * 1.05) * (keep || 1);
    R.cpuAt = R.elapsed + Math.max(1.2, wait);
  }
  function cpuTick() {
    if (!R || R.mode !== 'cpu' || R.phase !== 'run') return;
    if (R.cpuTarget && R.elapsed >= R.cpuAt) {
      var w = R.puzzle.words.find(function (v) { return v.w === R.cpuTarget; });
      R.cpuTarget = null;
      if (w && !R.claimed[w.w]) applyClaim(w.w, 1, wordCells(w));
      if (R && R.phase === 'run') scheduleCpu(1);
    }
  }

  /* ---------- hud / lanes / overlays ---------- */
  function rivalShownScore() {
    if (!R) return 0;
    if (R.mode === 'cpu') return R.scores[1];
    if (R.mode === 'duo') return R.scores[1];
    if (R.mode === 'online') return Math.round(R.rivalShown * 10) / 10;
    return 0;
  }
  function drawLanes() {
    if (!R || R.mode === 'solo') return;
    var me = R.scores[R.mySeat], rv = rivalShownScore();
    var total = Math.max(1, R.puzzle.words.length);
    scoreYou.textContent = me;
    scoreRival.textContent = R.mode === 'online' ? R.scores[1 - R.mySeat] : rv;
    function place(el, v) {
      var f = clamp(v / total, 0, 1);
      el.style.left = 'calc(34px + ' + (f * 100) + '% - ' + (f * 68) + 'px)';
    }
    place(runnerYou, me);
    place(runnerRival, rv);
  }
  function updateHud() {
    if (!R) return;
    hudTime.textContent = fmt(R.elapsed);
    var total = R.puzzle.words.length;
    if (R.mode === 'solo') {
      hudScore.textContent = claimedCount() + '/' + total + ' words';
      sbNameL.textContent = 'Found'; sbScoreL.textContent = claimedCount();
      sbNameR.textContent = 'To find'; sbScoreR.textContent = total - claimedCount();
      sbSideL.classList.add('turn'); sbSideR.classList.remove('turn');
    } else {
      var me = R.mode === 'duo' ? 0 : R.mySeat, rv = 1 - me;
      hudScore.textContent = '● ' + R.scores[me] + ' · ■ ' + R.scores[rv];
      sbNameL.textContent = R.mode === 'duo' ? '● Player 1' : '● You';
      sbScoreL.textContent = R.scores[me];
      sbNameR.textContent = R.mode === 'duo' ? '■ Player 2'
        : R.mode === 'cpu' ? '■ Bot' : '■ Rival';
      sbScoreR.textContent = R.scores[rv];
      sbSideL.classList.toggle('turn', R.scores[me] >= R.scores[rv]);
      sbSideR.classList.toggle('turn', R.scores[rv] > R.scores[me]);
    }
    drawLanes();
  }
  /* mini ping, bottom-left, online only: short, from the net stats */
  function syncPing() {
    var show = !!(R && R.mode === 'online' && net);
    pingEl.classList.toggle('hidden', !show);
    if (!show) return;
    var rtt = net.stats ? net.stats().rtt : null;
    var txt = rtt == null ? '– ms' : Math.round(rtt) + ' ms';
    if (pingMs.textContent !== txt) pingMs.textContent = txt;
    pingEl.className = rtt == null || rtt <= 150 ? '' : rtt <= 400 ? 'warn' : 'bad';
  }
  function bestText(level) {
    var b = sget('best-' + level, 0) | 0;
    return b ? fmt(b) : '—';
  }
  function updateRecord() {
    $('record').textContent =
      'Best times — Easy ' + bestText(0) + ' · Medium ' + bestText(1) + ' · Hard ' + bestText(2) +
      ' · Race wins ' + (sget('wins', 0) | 0);
  }
  function showStage(modeLabel, race, youName, rivalName) {
    startScr.classList.add('hidden');
    overlay.classList.add('hidden');
    stage.classList.remove('hidden');
    hud.classList.remove('hidden');
    scoreboard.classList.remove('hidden');
    hudMode.textContent = modeLabel;
    hudSub.textContent = R ? R.puzzle.theme + ' · ' + SIZE[R.level] + '×' + SIZE[R.level] : '';
    stage.classList.toggle('race', !!race);
    track.classList.toggle('hidden', !race);
    if (race) { nameYou.textContent = youName; nameRival.textContent = rivalName; }
    syncPing();
    var duo = R && R.mode === 'duo';
    playwrap.classList.toggle('duo', !!duo);
    box2.classList.toggle('hidden', !duo);
    labelEls[0].textContent = duo ? '● Player 1' : '● You';
    labelEls[1].textContent = '■ Player 2';
    btnHint.classList.toggle('hidden', !(R && R.mode === 'solo'));
    btnGiveup.classList.toggle('hidden', !R || duo);
    updateHud();
  }
  function openMenu() {
    leaveOnline();
    R = null; paused = false;
    overlay.classList.add('hidden');
    stage.classList.add('hidden');
    hud.classList.add('hidden');
    scoreboard.classList.add('hidden');
    pingEl.classList.add('hidden');
    startScr.classList.remove('hidden');
    updateRecord();
  }
  function showOverlay(eyebrow, name, text, primaryLabel, action) {
    ovTitle.textContent = eyebrow;
    ovName.textContent = name;
    ovText.textContent = text;
    ovPrimary.textContent = primaryLabel;
    ovSecondary.textContent = 'Main menu';
    overlayAction = action;
    overlay.classList.remove('hidden');
    ovPrimary.focus();
  }
  ovPrimary.addEventListener('click', function () { if (overlayAction) overlayAction(); });
  ovSecondary.addEventListener('click', openMenu);

  /* ---------- run setup ---------- */
  function countdown(ms, done) {
    R.phase = 'count';
    countdownEl.classList.remove('hidden');
    var t0 = performance.now(), lastN = -1;
    (function tick() {
      if (!R || R.phase !== 'count') { countdownEl.classList.add('hidden'); return; }
      var left = ms - (performance.now() - t0);
      if (left <= 0) {
        countdownEl.textContent = 'GO!';
        sndCount(true);
        setTimeout(function () { countdownEl.classList.add('hidden'); }, 450);
        done();
        return;
      }
      var n = Math.ceil(left / (ms / 3));
      if (n !== lastN) { lastN = n; countdownEl.textContent = n; sndCount(false); }
      requestAnimationFrame(tick);
    })();
  }
  function beginRun() {
    R.phase = 'run';
    R.elapsed = 0;
    if (R.mode === 'cpu') scheduleCpu(1);
    paintSelections();
    updateHud();
  }
  function startSolo() {
    newRun('solo', (Math.random() * 0x7fffffff) | 0, gridLevel);
    showStage(GRID_NAMES[gridLevel] + ' · ' + SIZE[gridLevel] + '×' + SIZE[gridLevel], false);
    hintEl.textContent = 'Drag across a word, first letter to last. Arrows + Enter work too. Esc pauses.';
    beginRun();
  }
  function startCpu() {
    newRun('cpu', (Math.random() * 0x7fffffff) | 0, gridLevel);
    showStage('vs Computer · ' + LEVEL_NAMES[cpuLevel], true, '● You', '■ Bot ' + LEVEL_NAMES[cpuLevel]);
    hintEl.textContent = 'Same grid as the bot: spot a word first to claim it. Most words wins!';
    countdown(1950, beginRun);
  }
  function startDuo() {
    newRun('duo', (Math.random() * 0x7fffffff) | 0, gridLevel);
    showStage('2 players', true, '● Player 1', '■ Player 2');
    hintEl.textContent = 'Same grid on both halves. Player 1: WASD + F · Player 2: arrows + Enter · or drag with two fingers.';
    countdown(1950, beginRun);
  }

  /* ---------- input: pointer drag, same frame ---------- */
  function cellAt(board, e) {
    var r = boardEls[board].getBoundingClientRect();
    var N = R.puzzle.N;
    var x = Math.floor((e.clientX - r.left) / r.width * N);
    var y = Math.floor((e.clientY - r.top) / r.height * N);
    if (x < 0 || y < 0 || x >= N || y >= N) return null;
    return { x: x, y: y };
  }
  function seatOfBoard(board) { return R.mode === 'duo' ? board : R.mySeat; }
  boardEls.forEach(function (el, board) {
    el.addEventListener('pointerdown', function (e) {
      if (!R || paused || R.phase !== 'run') return;
      if (!overlay.classList.contains('hidden')) return;
      if (board === 1 && R.mode !== 'duo') return;
      var seat = seatOfBoard(board);
      if (R.pointerId[seat] !== null) return;
      var c = cellAt(board, e);
      if (!c) return;
      e.preventDefault();
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
      R.pointerId[seat] = e.pointerId;
      R.sel[seat] = { start: c, end: c };
      R.cursor[seat] = c;
      R.anchor[seat] = null;
      sndClick();
      paintSelections();
    });
    el.addEventListener('pointermove', function (e) {
      if (!R || R.phase !== 'run') return;
      var seat = seatOfBoard(board);
      if (R.pointerId[seat] !== e.pointerId || !R.sel[seat]) return;
      var c = cellAt(board, e);
      if (c && (c.x !== R.sel[seat].end.x || c.y !== R.sel[seat].end.y)) {
        R.sel[seat].end = c;
        R.cursor[seat] = c;
        paintSelections();
      }
    });
    function up(e) {
      if (!R) return;
      var seat = seatOfBoard(board);
      if (R.pointerId[seat] !== e.pointerId) return;
      R.pointerId[seat] = null;
      var sel = R.sel[seat];
      R.sel[seat] = null;
      paintSelections();
      if (sel && R.phase === 'run' && !paused) {
        submitSelection(seat, lineCells(sel.start, sel.end));
      }
    }
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  });

  /* ---------- input: keyboard cursors ---------- */
  function moveCursor(seat, dx, dy) {
    R.kbUsed[seat] = true;
    var N = R.puzzle.N, cur = R.cursor[seat];
    cur.x = clamp(cur.x + dx, 0, N - 1);
    cur.y = clamp(cur.y + dy, 0, N - 1);
    if (R.anchor[seat]) R.sel[seat] = { start: R.anchor[seat], end: { x: cur.x, y: cur.y } };
    paintSelections();
  }
  function pressAction(seat) {
    R.kbUsed[seat] = true;
    if (!R.anchor[seat]) {
      R.anchor[seat] = { x: R.cursor[seat].x, y: R.cursor[seat].y };
      R.sel[seat] = { start: R.anchor[seat], end: { x: R.cursor[seat].x, y: R.cursor[seat].y } };
      sndClick();
      paintSelections();
    } else {
      var cells = lineCells(R.anchor[seat], R.cursor[seat]);
      R.anchor[seat] = null;
      R.sel[seat] = null;
      paintSelections();
      submitSelection(seat, cells);
    }
  }
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  document.addEventListener('keydown', function (e) {
    if (e.code === 'Escape' && fsElement()) return;   // Esc leaves fullscreen, no pause
    if (e.code === 'Escape' || (e.code === 'KeyP' && R && R.mode !== 'duo')) {
      if (R && (R.phase === 'run' || paused)) { togglePause(); e.preventDefault(); }
      return;
    }
    if (!R || paused || R.phase !== 'run') return;
    if (!overlay.classList.contains('hidden')) return;
    var duo = R.mode === 'duo';
    var seat1 = duo ? 0 : R.mySeat;
    var handled = true;
    if (duo) {
      if (e.code === 'KeyW') moveCursor(0, 0, -1);
      else if (e.code === 'KeyS') moveCursor(0, 0, 1);
      else if (e.code === 'KeyA') moveCursor(0, -1, 0);
      else if (e.code === 'KeyD') moveCursor(0, 1, 0);
      else if (e.code === 'KeyF') { if (!e.repeat) pressAction(0); }
      else if (e.code === 'ArrowUp') moveCursor(1, 0, -1);
      else if (e.code === 'ArrowDown') moveCursor(1, 0, 1);
      else if (e.code === 'ArrowLeft') moveCursor(1, -1, 0);
      else if (e.code === 'ArrowRight') moveCursor(1, 1, 0);
      else if (e.code === 'Enter') { if (!e.repeat) pressAction(1); }
      else handled = false;
    } else {
      if (e.code === 'ArrowUp' || e.code === 'KeyW') moveCursor(seat1, 0, -1);
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') moveCursor(seat1, 0, 1);
      else if (e.code === 'ArrowLeft' || e.code === 'KeyA') moveCursor(seat1, -1, 0);
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') moveCursor(seat1, 1, 0);
      else if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyF') {
        if (!e.repeat) pressAction(seat1);
      } else handled = false;
    }
    if (handled) e.preventDefault();
  });

  btnHint.addEventListener('click', function () {
    if (!R || R.mode !== 'solo' || R.phase !== 'run' || paused) return;
    var left = R.puzzle.words.filter(function (w) { return !R.claimed[w.w]; });
    if (!left.length) return;
    var w = left[(Math.random() * left.length) | 0];
    R.hints++;
    R.elapsed += 15;
    var c = cellEl(0, w.x, w.y);
    if (c) {
      c.classList.add('hintflash');
      setTimeout(function () { c.classList.remove('hintflash'); }, reduced ? 1600 : 1200);
    }
    resultEl.textContent = 'Hint: ' + w.w + ' starts at the glowing letter (+15s).';
    updateHud();
  });
  btnGiveup.addEventListener('click', function () {
    if (!R || R.phase !== 'run') return;
    if (R.mode === 'solo') {
      R.phase = 'done';
      var leftWords = R.puzzle.words.filter(function (w) { return !R.claimed[w.w]; })
        .map(function (w) { return w.w; });
      showOverlay(GRID_NAMES[R.level] + ' · ' + R.puzzle.theme, 'Grid revealed',
        'You found ' + claimedCount() + ' of ' + R.puzzle.words.length +
        '. Still hiding: ' + leftWords.join(', ') + '.',
        'New grid', startSolo);
    } else if (R.mode === 'cpu') {
      R.phase = 'done';
      sndEnd(false);
      showOverlay('vs Computer · ' + LEVEL_NAMES[cpuLevel], 'You gave up',
        'You ' + R.scores[0] + ' · Bot ' + R.scores[1] + ' of ' + R.puzzle.words.length + ' words.',
        'Race again', startCpu);
    } else if (R.mode === 'online') {
      if (net) net.event('resign', { k: 'resign' });
      if (room && room.isHost) hostResult(1);
      else {
        R.phase = 'done';
        showOverlay('Online race', 'You gave up', 'Your rival takes this grid.',
          'Main menu', openMenu);
      }
    }
  });

  /* ---------- finishing ---------- */
  function finishRun() {
    if (!R || R.phase === 'done') return;
    if (R.mode === 'online') {
      if (room && room.isHost) {
        var win = R.scores[0] === R.scores[1] ? -1 : (R.scores[0] > R.scores[1] ? 0 : 1);
        hostResult(win);
      }
      return;
    }
    R.phase = 'done';
    paintSelections();
    if (R.mode === 'solo') {
      var key = 'best-' + R.level;
      var best = sget(key, 0) | 0;
      var t = Math.floor(R.elapsed);
      var rec = !best || t < best;
      if (rec) sset(key, t);
      sndEnd(true);
      showOverlay(R.puzzle.theme + ' · ' + GRID_NAMES[R.level],
        rec && best ? 'New best time!' : 'All words found!',
        'Time ' + fmt(R.elapsed) + (R.hints ? ' (with ' + R.hints + ' hint' + (R.hints > 1 ? 's' : '') + ')' : '') +
        '. Best: ' + fmt(rec ? t : best) + '.',
        'New grid', startSolo);
    } else if (R.mode === 'cpu') {
      var me = R.scores[0], bot = R.scores[1];
      if (me > bot) sset('wins', (sget('wins', 0) | 0) + 1);
      sndEnd(me >= bot);
      showOverlay('vs Computer · ' + LEVEL_NAMES[cpuLevel],
        me > bot ? 'You win! 🏆' : me < bot ? 'The bot wins' : "It's a tie!",
        'You claimed ' + me + ' words, the bot ' + bot + ', in ' + fmt(R.elapsed) + '.',
        'Race again', startCpu);
    } else if (R.mode === 'duo') {
      sndEnd(true);
      showOverlay('2 players',
        R.scores[0] === R.scores[1] ? "It's a tie!"
          : 'Player ' + (R.scores[0] > R.scores[1] ? 1 : 2) + ' wins! 🏆',
        '● Player 1: ' + R.scores[0] + ' words · ■ Player 2: ' + R.scores[1] +
        ' words, in ' + fmt(R.elapsed) + '.',
        'Race again', startDuo);
    }
  }

  /* ---------- pause ---------- */
  function togglePause() {
    if (!R) return;
    if (!overlay.classList.contains('hidden')) {
      if (paused) resumeRun();
      return;
    }
    if (R.mode === 'online') {
      showOverlay('Online race', 'Paused view',
        'The race keeps running online — your rival is still searching!',
        'Back to the race', function () { overlay.classList.add('hidden'); });
      return;
    }
    if (R.phase !== 'run') return;
    paused = true;
    paintSelections();
    showOverlay('Paused', 'Take a breath',
      R.puzzle.theme + ' · ' + claimedCount() + ' of ' + R.puzzle.words.length +
      ' words claimed · ' + fmt(R.elapsed) + ' on the clock. Resume when you are ready.',
      'Resume', resumeRun);
  }
  function resumeRun() {
    paused = false;
    overlay.classList.add('hidden');
    paintSelections();
  }
  $('btn-pause').addEventListener('click', togglePause);
  /* fullscreen: red button inside the game, also in the menu.
     Safari iPhone has no element fullscreen: button hidden.
     If the request is refused (iframe without allowfullscreen) it hides. */
  var btnFs = $('btn-fullscreen');
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur(); sndClick();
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

  /* ---------- online ---------- */
  function leaveOnline() {
    if (net) { try { net.destroy(); } catch (e) {} net = null; }
    if (room) { try { room.leave(); } catch (e) {} room = null; }
  }
  function myVelocity() {
    if (!R || R.phase !== 'run') return 0;
    var now = R.elapsed * 1000, w = R.velWindow;
    while (w.length && now - w[0][0] > 20000) w.shift();
    if (w.length < 2) return 0;
    var dt = (now - w[0][0]) / 1000;
    return dt > 1 ? (R.scores[R.mySeat] - w[0][1]) / dt : 0;
  }
  function startOnline(r) {
    room = r;
    newRun('online', 0, gridLevel);
    showStage('Online race', true, '● You', '■ Rival');
    resultEl.textContent = 'Connected! Setting up the race…';
    hintEl.textContent = 'Same grid as your rival: spot a word first to claim it. Most words wins!';
    net = window.PewPlayNet.create(room, {
      rate: 20, rateRelay: 10,
      getState: function () {
        return R ? { s: R.scores[R.mySeat], v: Math.round(myVelocity() * 1000) / 1000 }
                 : { s: 0, v: 0 };
      },
      onState: function (p, age) {
        if (!R || !p) return;
        R.rivalVel = p.v || 0;
        R.rivalAge = age;
        R.rivalAt = performance.now();
        if (R.waitShown) { R.waitShown = false; overlay.classList.add('hidden'); }
      },
      onEvent: onNetEvent
    });
    net.probe('p0', function () { return [room && room.isHost ? R.scores[0] : R.rivalShown, 0]; });
    net.probe('p1', function () { return [room && room.isHost ? R.rivalShown : R.scores[1], 0]; });
    net.probe('ball', function () { return [room && room.isHost ? R.scores[0] : R.rivalShown, 0]; });
    room.on('player-left', function () {
      if (R && R.mode === 'online' && !R.resultShown) {
        R.phase = 'done';
        showOverlay('Online race', 'Your rival left',
          'The match ended early. Head back and find a new rival!',
          'Main menu', openMenu);
      }
    });
    room.on('closed', function () {
      if (R && R.mode === 'online' && !R.resultShown) {
        R.phase = 'done';
        showOverlay('Online race', 'Match closed', 'The host closed the match.',
          'Main menu', openMenu);
      }
    });
    if (room.isHost) setTimeout(function () { hostSetup(); }, 500);
  }
  function hostSetup() {
    if (!room || !room.isHost || !R) return;
    var seed = (Math.random() * 0x7fffffff) | 0;
    R.againMe = R.againPeer = false;
    setupRaceOnline(seed, gridLevel);
    net.event('setup', { k: 'setup', seed: seed, level: gridLevel });
    setTimeout(function () { if (R && R.phase === 'count' && !R.goSent) hostGo(); }, 2500);
  }
  function setupRaceOnline(seed, level) {
    var keepAgain = R && { me: R.againMe, peer: R.againPeer };
    newRun('online', seed, level);
    if (keepAgain) { R.againMe = keepAgain.me; R.againPeer = keepAgain.peer; }
    showStage('Online race', true, '● You', '■ Rival');
    resultEl.textContent = 'Get ready…';
    drawLanes();
  }
  function hostGo() {
    if (!R || R.goSent) return;
    R.goSent = true;
    net.event('go', { k: 'go' });
    countdown(3000, beginRun);
  }
  function hostResult(win) {
    if (!R || R.resultShown) return;
    var res = { k: 'result', win: win, scores: R.scores.slice(), claimed: R.claimed };
    if (net) net.event('result', res);
    showOnlineResult(res);
  }
  function onNetEvent(type, d, age) {
    if (!R || R.mode !== 'online') return;
    if (type === 'setup' && room && !room.isHost) {
      setupRaceOnline(d.seed | 0, clamp(d.level | 0, 0, 2));
      net.event('ack', { k: 'ack' });
    } else if (type === 'ack' && room && room.isHost) {
      hostGo();
    } else if (type === 'go' && room && !room.isHost) {
      countdown(Math.max(600, 3000 - age), beginRun);
    } else if (type === 'claim' && room && room.isHost) {
      /* Host arbitrates: cells must really spell an unclaimed word. */
      var cells = Array.isArray(d.cells) ? d.cells : [];
      var valid = cells.length >= 2 && cells.every(function (xy) {
        return Array.isArray(xy) && xy[0] >= 0 && xy[1] >= 0 &&
               xy[0] < R.puzzle.N && xy[1] < R.puzzle.N;
      });
      var word = valid ? matchWord(cells) : null;
      if (word && word === d.w) {
        if (R.pendingHost && R.pendingHost.word === word) R.pendingHost = null;
        if (applyClaim(word, 1, cells)) broadcastClaims();
      } else {
        broadcastClaims();   /* tell the guest the true state */
      }
    } else if (type === 'state' && room && !room.isHost) {
      if (d.claimed) {
        R.claimed = d.claimed;
        R.scores = d.scores || R.scores;
        paintClaims();
        updateHud();
        var last = Object.keys(R.claimed).pop();
        if (last) {
          var seat = R.claimed[last].seat;
          resultEl.textContent = SEAT_MARK[seat] + ' ' + seatName(seat) + ' claimed ' + last + '!';
          if (seat === R.mySeat) sndFound(claimedCount()); else sndRival();
        }
      }
    } else if (type === 'resign') {
      if (room && room.isHost) hostResult(0);
    } else if (type === 'result') {
      showOnlineResult(d);
    } else if (type === 'again') {
      R.againPeer = true;
      if (room && room.isHost && R.againMe) hostSetup();
      else if (R.resultShown) resultEl.textContent = 'Your rival wants a rematch!';
    }
  }
  function showOnlineResult(res) {
    if (!R || R.resultShown) return;
    R.resultShown = true;
    if (res.claimed) { R.claimed = res.claimed; paintClaims(); }
    if (res.scores) R.scores = res.scores;
    R.phase = 'done';
    paintSelections();
    updateHud();
    var mySlot = room && room.isHost ? 0 : 1;
    var win = res.win === mySlot, tie = res.win === -1;
    if (win) sset('wins', (sget('wins', 0) | 0) + 1);
    sndEnd(win || tie);
    showOverlay('Online race',
      tie ? "It's a tie!" : win ? 'You win! 🏆' : 'Your rival wins',
      'You claimed ' + R.scores[mySlot] + ' words, your rival ' +
      R.scores[1 - mySlot] + ', in ' + fmt(R.elapsed) + '.',
      'Rematch', function () {
        R.againMe = true;
        ovPrimary.textContent = 'Waiting for rival…';
        if (net) net.event('again', { k: 'again' });
        if (room && room.isHost && R.againPeer) hostSetup();
      });
  }

  /* ---------- main loop ---------- */
  var lastFrame = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    if (net && R && R.mode === 'online') { net.frame(dt); syncPing(); }
    if (!R) return;
    if (!paused && R.phase === 'run') {
      R.elapsed += dt;
      cpuTick();
      if (R.mode === 'online') {
        var ms = R.elapsed * 1000;
        if (ms - R.lastSample >= 500) {
          R.lastSample = ms;
          R.velWindow.push([ms, R.scores[R.mySeat]]);
        }
      }
      updateHud();
    }
    if (R.mode === 'online' && !R.resultShown) {
      var age = R.rivalAge + (R.rivalAt ? now - R.rivalAt : 0);
      var base = R.scores[1 - R.mySeat];
      var shown = net ? net.extrapolate(base, R.rivalVel, age, 100) : base;
      R.rivalShown = Math.max(base, Math.min(shown, R.puzzle.words.length));
      drawLanes();
      var silence = net ? net.silence() : 0;
      if (silence > 15000 && R.phase !== 'done' && R.phase !== 'count') {
        R.phase = 'done';
        showOverlay('Online race', 'Connection lost',
          'No word from your rival for 15 seconds, so the match ended.',
          'Main menu', openMenu);
      } else if (silence > 4000 && !R.waitShown && R.phase === 'run' &&
                 overlay.classList.contains('hidden')) {
        R.waitShown = true;
        showOverlay('Online race', 'Waiting for your rival…',
          'The connection went quiet. The race is still running.',
          'Keep waiting', function () { R.waitShown = false; overlay.classList.add('hidden'); });
      }
    }
  }
  requestAnimationFrame(frame);

  /* ---------- demo positions for screenshots ---------- */
  function demo(n) {
    if (n === 1) {
      gridLevel = 0;
      newRun('solo', 424242, 0);
      showStage('Easy · 8×8', false);
      R.elapsed = 48;
      R.puzzle.words.slice(0, 3).forEach(function (w) {
        R.claimed[w.w] = { seat: 0, cells: wordCells(w) };
        R.scores[0]++;
      });
      var w4 = R.puzzle.words[3];
      R.sel[0] = {
        start: { x: w4.x, y: w4.y },
        end: { x: w4.x + w4.dx * (w4.w.length - 2), y: w4.y + w4.dy * (w4.w.length - 2) }
      };
      hintEl.textContent = 'Drag across a word, first letter to last. Arrows + Enter work too. Esc pauses.';
    } else if (n === 2) {
      gridLevel = 1;
      newRun('cpu', 777, 1);
      showStage('vs Computer · Normal', true, '● You', '■ Bot Normal');
      R.elapsed = 74;
      R.puzzle.words.slice(0, 4).forEach(function (w, i) {
        var seat = i % 2;
        R.claimed[w.w] = { seat: seat, cells: wordCells(w) };
        R.scores[seat]++;
      });
      R.rivalShown = R.scores[1];
      hintEl.textContent = 'Same grid as the bot: spot a word first to claim it. Most words wins!';
    } else {
      gridLevel = 0;
      newRun('duo', 999, 0);
      showStage('2 players', true, '● Player 1', '■ Player 2');
      R.elapsed = 55;
      R.puzzle.words.slice(0, 4).forEach(function (w, i) {
        var seat = i % 2;
        R.claimed[w.w] = { seat: seat, cells: wordCells(w) };
        R.scores[seat]++;
      });
      var w5 = R.puzzle.words[4];
      R.sel[0] = { start: { x: w5.x, y: w5.y }, end: { x: w5.x + w5.dx * 2, y: w5.y + w5.dy * 2 } };
      hintEl.textContent = 'Same grid on both halves. Player 1: WASD + F · Player 2: arrows + Enter.';
    }
    R.phase = 'demo';
    paintClaims();
    paintSelections();
    updateHud();
  }

  /* ---------- start screen wiring ---------- */
  function syncSegs() {
    document.querySelectorAll('.seg-btn.grid-seg').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.grid === gridLevel));
    });
    document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
      b.setAttribute('aria-pressed', String(+b.dataset.level === cpuLevel));
    });
  }
  document.querySelectorAll('.seg-btn.grid-seg').forEach(function (b) {
    b.addEventListener('click', function () {
      gridLevel = +b.dataset.grid;
      sset('level', gridLevel);
      syncSegs();
    });
  });
  document.querySelectorAll('.seg-btn.lvl').forEach(function (b) {
    b.addEventListener('click', function () {
      cpuLevel = +b.dataset.level;
      sset('cpu', cpuLevel);
      syncSegs();
    });
  });
  $('btn-solo').addEventListener('click', startSolo);
  $('btn-cpu').addEventListener('click', startCpu);
  $('btn-duo').addEventListener('click', startDuo);
  $('btn-online').addEventListener('click', function () {
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({
      game: 'word-search', max: 2, title: 'Play online', gameTitle: 'Word Search',
      onReady: startOnline, onCancel: openMenu
    });
  });
  var soundBtn = $('btn-sound');
  function syncSound() {
    soundBtn.setAttribute('aria-pressed', String(!muted));
    soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  function toggleSound() {
    muted = !muted;
    sset('muted', muted);
    syncSound();
    if (!muted) sndFound(3);
  }
  soundBtn.addEventListener('click', toggleSound);

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && R && R.phase === 'run' && R.mode !== 'online' && !paused) togglePause();
  });
  window.addEventListener('pagehide', function () { if (room) { try { room.leave(); } catch (e) {} } });

  /* small read-only view for automated checks */
  window.__ws = {
    view: function () {
      if (!R) return null;
      return {
        mode: R.mode, phase: R.phase, level: R.level, theme: R.puzzle.theme,
        N: R.puzzle.N, elapsed: R.elapsed, scores: R.scores.slice(),
        claimed: Object.keys(R.claimed).map(function (w) {
          return { w: w, seat: R.claimed[w].seat };
        }),
        words: R.puzzle.words.map(function (w) {
          return { w: w.w, x: w.x, y: w.y, dx: w.dx, dy: w.dy };
        }),
        grid: R.puzzle.grid.map(function (r) { return r.join(''); }),
        mySeat: R.mySeat, resultShown: R.resultShown
      };
    }
  };

  syncSegs();
  syncSound();
  updateRecord();
  var demoMatch = /[?&]demo=([123])/.exec(location.search);
  if (demoMatch) demo(+demoMatch[1]);
})();
