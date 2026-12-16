// Texas Hold'em – server til borde med kode
// Start: npm install && npm start  →  http://localhost:3000
const http = require('http');
const fs = require('fs');
const path = require('path');
const nodeCrypto = require('crypto');
if (!globalThis.crypto) globalThis.crypto = nodeCrypto.webcrypto;
const { WebSocketServer } = require('ws');
const { N, BUYIN, TURN, newState, startHand, act, deal, reveal, addLog, inH } = require('./public/engine.js');

const PORT = process.env.PORT || 3000;
const FILES = { '/': 'index.html', '/index.html': 'index.html', '/engine.js': 'engine.js' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

const server = http.createServer((req, res) => {
  const f = FILES[req.url.split('?')[0]];
  if (!f) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Ikke fundet'); }
  fs.readFile(path.join(__dirname, 'public', f), (err, data) => {
    if (err) { res.writeHead(500); return res.end(); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)], 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, maxPayload: 4096 });
const rooms = new Map();
const ALPH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const liveHand = S => !['idle', 'showdown'].includes(S.phase);
const cleanName = n => String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 20);

function newCode() {
  let c;
  do { c = ''; for (let i = 0; i < 5; i++) c += ALPH[nodeCrypto.randomInt(ALPH.length)]; } while (rooms.has(c));
  return c;
}
function makeRoom() {
  const r = { code: newCode(), S: newState(''), priv: null, players: new Map(), byToken: new Map(), timer: null, deadline: 0, key: '', lastActive: Date.now() };
  rooms.set(r.code, r);
  return r;
}
function playerFor(r, token, name) {
  let pid = r.byToken.get(token);
  if (!pid) {
    pid = nodeCrypto.randomBytes(4).toString('hex');
    r.byToken.set(token, pid);
    r.players.set(pid, { name: name || 'Spiller', socks: new Set(), seen: Date.now() });
  }
  if (name) r.players.get(pid).name = name;
  return pid;
}
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };

// Hvad den enkelte spiller må se: kun egne hulkort, andres først ved showdown
function view(r, pid) {
  const S = r.S, i = S.seats.findIndex(s => s && s.id === pid);
  const names = {};
  for (const [id, p] of r.players) names[id] = p.name;
  const seats = S.seats.map(s => s && {
    id: s.id, stack: s.stack, bet: s.bet, tot: s.tot, inHand: s.inHand, folded: s.folded, allin: s.allin,
    idle: !!s.idle, leaving: !!s.leaving, off: (r.players.get(s.id)?.socks.size || 0) === 0,
  });
  const mine = i >= 0 && S.seats[i].inHand && S.phase !== 'idle' && r.priv && r.priv.hand === S.hand ? r.priv.holes[i] : null;
  return {
    t: 'state', code: r.code, me: pid, names, mine,
    left: r.deadline ? Math.max(0, r.deadline - Date.now()) / 1000 : null,
    s: { hand: S.hand, phase: S.phase, button: S.button, board: S.board, seats, toAct: S.toAct, curBet: S.curBet, minRaise: S.minRaise, need: S.need, shown: S.shown, hn: S.hn, results: S.results, log: S.log },
  };
}
function broadcast(r) {
  for (const [pid, p] of r.players) {
    if (!p.socks.size) continue;
    const msg = JSON.stringify(view(r, pid));
    for (const ws of p.socks) if (ws.readyState === 1) ws.send(msg);
  }
}
function changed(r) { r.lastActive = Date.now(); schedule(r); broadcast(r); }

function schedule(r) {
  const S = r.S, key = `${S.hand}|${S.phase}|${S.toAct}|${S.need}`;
  if (S.phase === 'idle') { clearTimeout(r.timer); r.deadline = 0; r.key = key; r.timer = setTimeout(() => tryStart(r), 2500); return; }
  if (key === r.key) return;
  r.key = key; clearTimeout(r.timer); r.deadline = 0;
  if (S.need) {
    r.timer = setTimeout(() => { if (r.priv && r.priv.hand === S.hand) { reveal(S, r.priv); changed(r); } }, 1400);
  } else if (S.phase === 'showdown') {
    r.timer = setTimeout(() => tryStart(r), 6000);
  } else if (S.toAct >= 0) {
    const s = S.seats[S.toAct];
    if (s.leaving) { r.timer = setTimeout(() => timeout(r, false), 500); return; }
    r.deadline = Date.now() + TURN * 1000;
    r.timer = setTimeout(() => timeout(r, true), TURN * 1000);
  }
}
function timeout(r, mark) {
  const S = r.S, i = S.toAct;
  if (i < 0 || S.need) return;
  const s = S.seats[i];
  act(S, i, S.curBet - s.bet > 0 ? 'fold' : 'check');
  if (mark) { s.idle = true; addLog(S, { id: s.id, t: 'løb tør for tid og er sat over' }); }
  changed(r);
}
function tryStart(r) {
  const S = r.S, now = Date.now();
  S.seats.forEach((s, i) => {
    if (!s) return;
    const p = r.players.get(s.id);
    const gone = !p || (p.socks.size === 0 && now - p.seen > 120000);
    if (s.leaving || gone) { addLog(S, { id: s.id, t: 'forlod bordet' }); S.seats[i] = null; }
  });
  if (startHand(S)) { r.priv = deal(S); changed(r); }
  else { r.key = 'waiting'; r.deadline = 0; broadcast(r); }
}

function handle(ws, m) {
  if (m.t === 'create' || m.t === 'join') {
    const name = cleanName(m.name);
    const token = typeof m.token === 'string' && /^[a-f0-9]{32}$/.test(m.token) ? m.token : null;
    if (!token) return send(ws, { t: 'err', m: 'Ugyldig forbindelse – genindlæs siden' });
    let r;
    if (m.t === 'create') {
      if (!name) return send(ws, { t: 'err', m: 'Skriv dit navn først' });
      r = makeRoom();
    } else {
      r = rooms.get(String(m.code || '').toUpperCase().trim());
      if (!r) return send(ws, { t: 'err', code: 'nope', m: 'Der findes ikke et bord med den kode' });
      if (!name && !r.byToken.has(token)) return send(ws, { t: 'err', m: 'Skriv dit navn først' });
    }
    detach(ws);
    const pid = playerFor(r, token, name);
    ws.room = r; ws.pid = pid;
    r.players.get(pid).socks.add(ws);
    send(ws, { t: 'joined', code: r.code, me: pid });
    r.lastActive = Date.now();
    return broadcast(r);
  }
  const r = ws.room;
  if (!r) return;
  const S = r.S, pid = ws.pid, i = S.seats.findIndex(s => s && s.id === pid);
  if (m.t === 'sit') {
    const k = m.seat;
    if (i >= 0) return;
    if (!Number.isInteger(k) || k < 0 || k >= N || S.seats[k]) return send(ws, { t: 'err', m: 'Pladsen er optaget' });
    S.seats[k] = { id: pid, stack: BUYIN, bet: 0, tot: 0, inHand: false, folded: false, allin: false, acted: false, idle: false };
    addLog(S, { id: pid, t: 'satte sig med 500 kr' });
    return changed(r);
  }
  if (i < 0) return;
  const s = S.seats[i];
  if (m.t === 'act') {
    const e = act(S, i, String(m.a), Number(m.amt));
    if (e) return send(ws, { t: 'err', m: e });
    s.idle = false;
    return changed(r);
  }
  if (m.t === 'leave') {
    if (liveHand(S) && inH(s)) { s.leaving = true; if (S.toAct === i && !S.need) act(S, i, 'fold'); }
    else { addLog(S, { id: pid, t: 'forlod bordet' }); S.seats[i] = null; }
    return changed(r);
  }
  if (m.t === 'stay') { s.leaving = false; return changed(r); }
  if (m.t === 'rebuy') {
    if (s.stack === 0 && !(liveHand(S) && s.inHand)) { s.stack = BUYIN; addLog(S, { id: pid, t: 'købte ind igen for 500 kr' }); changed(r); }
    return;
  }
  if (m.t === 'back') { s.idle = false; return changed(r); }
}
function detach(ws) {
  const r = ws.room;
  if (!r) return;
  const p = r.players.get(ws.pid);
  if (p) { p.socks.delete(ws); p.seen = Date.now(); }
  ws.room = null;
  broadcast(r);
}

wss.on('connection', ws => {
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    try { handle(ws, m); } catch (e) { console.error(e); }
  });
  ws.on('close', () => detach(ws));
});

// Hold forbindelser i live, og ryd tomme borde efter 30 minutter
setInterval(() => {
  for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
  const now = Date.now();
  for (const [code, r] of rooms) {
    const online = [...r.players.values()].some(p => p.socks.size);
    if (online) r.lastActive = now;
    else if (now - r.lastActive > 30 * 60 * 1000) { clearTimeout(r.timer); rooms.delete(code); }
  }
}, 30000);

server.listen(PORT, () => console.log(`Pokerbordet kører på http://localhost:${PORT}`));
