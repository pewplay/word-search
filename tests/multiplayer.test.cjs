// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// word-search online relay, finto Firebase semantica RTDB vera, diretto off.
// Due gare complete Easy 8x8 (7 parole) + rivincita doppio consenso
// (ospite accetta per primo) giocata fino in fondo, vincitore invertito.
// Rivendicazioni con drag vero del mouse sulla tavola DOM, posizioni
// parole dalla sonda __ws.view(); ospite rivendica per primo (claim +
// state in relay esercitati davvero).
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 760 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('word-search:muted', 'true'); localStorage.setItem('word-search:level', '0'); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');

  const dom = p => p.evaluate(() => ({
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    title: document.getElementById('ov-title').textContent,
    name: document.getElementById('ov-name').textContent,
    text: document.getElementById('ov-text').textContent,
    primary: document.getElementById('ov-primary').textContent,
    result: document.getElementById('result').textContent,
    hudScore: document.getElementById('hud-score').textContent,
    view: window.__ws ? window.__ws.view() : null,
    stats: window.__pewplayNetStats ? window.__pewplayNetStats() : null,
  }));
  async function waitRun(label) {
    for (let i = 0; i < 120; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (h.view && g.view && h.view.phase === 'run' && g.view.phase === 'run'
        && h.view.grid.join('/') === g.view.grid.join('/')) return { h, g };
      await sleep(150);
    }
    console.log(label, 'waitRun TIMEOUT', JSON.stringify((await dom(host)).view), JSON.stringify((await dom(guest)).view));
    return null;
  }
  const joinedState = await waitRun('join');
  console.log('joined run:', !!joinedState, 'words', joinedState && joinedState.h.view.words.length,
    'theme', joinedState && joinedState.h.view.theme, 'errors', errCount);
  logs.slice(0, 5).forEach(l => console.log(l));

  async function dragWord(page, w) {
    const pts = await page.evaluate((ww) => {
      const r = document.getElementById('board1').getBoundingClientRect();
      const N = window.__ws.view().N;
      const cx = x => r.left + (x + 0.5) / N * r.width;
      const cy = y => r.top + (y + 0.5) / N * r.height;
      return {
        x1: cx(ww.x), y1: cy(ww.y),
        x2: cx(ww.x + ww.dx * (ww.w.length - 1)), y2: cy(ww.y + ww.dy * (ww.w.length - 1)),
      };
    }, w);
    await page.mouse.move(pts.x1, pts.y1);
    await page.mouse.down();
    await page.mouse.move((pts.x1 + pts.x2) / 2, (pts.y1 + pts.y2) / 2, { steps: 5 });
    await page.mouse.move(pts.x2, pts.y2, { steps: 5 });
    await page.mouse.up();
  }
  async function waitClaimed(n) {
    for (let i = 0; i < 80; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (h.view.claimed.length >= n && g.view.claimed.length >= n
        && h.view.scores.join('-') === g.view.scores.join('-')) return { h, g };
      await sleep(120);
    }
    return null;
  }

  async function playRace(label, winner) {
    const start = await waitRun(label);
    if (!start) return null;
    const words = start.h.view.words;
    // ordine rivendicazioni: ospite per primo; vincitore prende 4, perdente 3
    const guestClaims = winner === 'guest' ? [0, 2, 4, 6] : [0, 2, 4];
    const hostClaims = winner === 'host' ? [1, 3, 5, 6] : [1, 3, 5];
    const order = [];
    for (let i = 0; i < words.length; i++)
      order.push(guestClaims.includes(i) ? 'guest' : 'host');
    let synced = true;
    for (let i = 0; i < words.length; i++) {
      await dragWord(order[i] === 'guest' ? guest : host, words[i]);
      const s = await waitClaimed(i + 1);
      if (!s) { synced = false; console.log(label, 'claim', i, words[i].w, 'NOT synced'); break; }
    }
    for (let i = 0; i < 80; i++) {
      const [h, g] = await Promise.all([dom(host), dom(guest)]);
      if (h.overlay && g.overlay && /You win|Your rival wins|tie/.test(h.name) && /You win|Your rival wins|tie/.test(g.name)) {
        console.log(label, 'finished HOST', h.name, '|', h.text, '|', h.primary,
          ' GUEST', g.name, '|', g.text, '|', g.primary,
          'scores', h.view.scores.join('-'), g.view.scores.join('-'),
          'claimed', h.view.claimed.length, g.view.claimed.length, 'errors', errCount);
        return { h, g, synced };
      }
      await sleep(150);
    }
    console.log(label, 'TIMEOUT', JSON.stringify(await dom(host)), JSON.stringify(await dom(guest)));
    return null;
  }

  const end1 = await playRace('race1', 'host');

  let rematchStarted = false, end2 = null;
  if (end1) {
    await guest.click('#ov-primary');
    await sleep(900);
    const gWait = await dom(guest);
    console.log('rematch guest waiting:', gWait.overlay, '|', gWait.name, '|', gWait.primary, 'errors', errCount);
    await host.click('#ov-primary');
    const rs = await waitRun('rematch');
    rematchStarted = !!rs && rs.h.view.claimed.length === 0 && rs.g.view.claimed.length === 0;
    console.log('rematch started:', rematchStarted, 'theme', rs && rs.h.view.theme, 'errors', errCount);
    if (rematchStarted) end2 = await playRace('race2', 'guest');
  }

  const mirrored = (e, winner) => {
    if (!e || !e.synced) return false;
    const hs = e.h.view.scores, gs = e.g.view.scores;
    const claimKey = v => v.claimed.map(c => c.w + ':' + c.seat).sort().join(',');
    const okScores = hs.join('-') === gs.join('-') && claimKey(e.h.view) === claimKey(e.g.view)
      && e.h.view.claimed.length === 7;
    const winOk = winner === 'host'
      ? (e.h.name.startsWith('You win') && e.g.name === 'Your rival wins' && hs[0] === 4 && hs[1] === 3)
      : (e.h.name === 'Your rival wins' && e.g.name.startsWith('You win') && hs[0] === 3 && hs[1] === 4);
    return okScores && winOk;
  };
  const statsH = (await dom(host)).stats, statsG = (await dom(guest)).stats;
  console.log('stats HOST', JSON.stringify(statsH), 'GUEST', JSON.stringify(statsG));
  const ok = !!(joinedState && end1 && end2 && rematchStarted && mirrored(end1, 'host') && mirrored(end2, 'guest')
    && statsH && statsG && statsH.direct === false && statsG.direct === false);
  console.log('complete:', ok, 'mirrored1', mirrored(end1, 'host'), 'mirrored2', mirrored(end2, 'guest'));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
