// Karten-Auslage-Spiel ("Tiefflieger") – Zustand, läuft nur beim Host.
// Jeder hat 12 Karten in 3 Reihen à 4 (anfangs verdeckt). Ziel: möglichst wenig Punkte.
// Die Website führt den Zug (ziehen/nehmen → tauschen oder ablegen + aufdecken), entfernt Spalten mit
// 3 gleichen Karten, erkennt das Rundenende, zählt (inkl. Verdoppeln) und führt die Punkteliste.

import { rid } from './game.js';

const MAX_LOG = 120;
const UNDO_MAX = 80;
export const COLS = 4;
export const ROWS = 3;
export const GOAL = 100;
const fail = (msg) => new Error(msg);
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2', '#ff8787', '#ffd43b', '#20c997', '#f783ac'];
// Kartenmengen: -2 ×5, -1 ×10, 0 ×15, 1–12 je ×10 = 150 Karten
export const COUNTS = { '-2': 5, '-1': 10, 0: 15, 1: 10, 2: 10, 3: 10, 4: 10, 5: 10, 6: 10, 7: 10, 8: 10, 9: 10, 10: 10, 11: 10, 12: 10 };

function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const P = (s, pid) => s.players.find((p) => p.id === pid);
const val = (s, cid) => s.cards[cid].v;
const fmt = (v) => (v > 0 ? String(v) : v < 0 ? `−${-v}` : '0');

export function createState(deck, deckId) {
  const s = {
    kind: 'skyjo', deckId, started: false, game: 1, round: 0, seq: 0,
    players: [], cards: {}, phase: 'setup', seats: [],
    draw: [], discard: [], grid: {}, flipped: {},
    turn: null, hold: null, mustFlip: false, ender: null, lastLeft: [], nextStarter: null,
    rounds: [], // [{ scores: {pid: n}, ender, doubled }]
    log: [], undo: [],
  };
  for (const [v, n] of Object.entries(COUNTS)) {
    for (let i = 0; i < n; i++) { let id; do id = rid(5); while (s.cards[id]); s.cards[id] = { v: Number(v) }; }
  }
  return s;
}

export function addPlayer(s, deck, name, token, isHost = false) {
  name = String(name || '').trim().slice(0, 20) || 'Spieler';
  if (token) {
    const ex = s.players.find((p) => p.token === token);
    if (ex) { ex.connected = true; log(s, `${ex.name} ist wieder da`); return ex; }
  }
  if (s.players.length >= deck.maxPlayers) return null;
  const used = new Set(s.players.map((p) => p.color));
  const p = { id: rid(6), name, token: token || null, host: isHost, connected: true, wins: 0, color: SEAT_COLORS.find((c) => !used.has(c)) || SEAT_COLORS[0] };
  s.players.push(p);
  s.grid[p.id] = [];
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}${s.seats.length ? ' – spielt ab dem nächsten Spiel mit' : ''}`);
  return p;
}

export function setConnected(s, pid, on) {
  const p = P(s, pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

export function totals(s) {
  const t = {};
  for (const id of s.seats) t[id] = 0;
  for (const r of s.rounds) for (const [id, n] of Object.entries(r.scores)) t[id] = (t[id] || 0) + n;
  return t;
}

// ---------- Hilfen ----------
function drawOne(s) {
  if (!s.draw.length) {
    if (s.discard.length < 2) return null;
    const top = s.discard.pop();
    s.draw = shuffle(s.discard.splice(0));
    s.discard = [top];
    log(s, 'Der Ziehstapel ist leer – die Ablage wird neu gemischt');
  }
  return s.draw.pop() || null;
}
const allUp = (g) => g.every((c) => !c || c.up);
const sumUp = (s, g) => g.reduce((a, c) => a + (c && c.up ? val(s, c.cid) : 0), 0);

// Spalten mit 3 gleichen offenen Karten kommen auf die Ablage
function clearColumns(s, pid) {
  const g = s.grid[pid];
  const out = [];
  for (let c = 0; c < COLS; c++) {
    const cells = [0, 1, 2].map((r) => g[r * COLS + c]);
    if (cells.every((x) => x && x.up) && cells.every((x) => val(s, x.cid) === val(s, cells[0].cid))) {
      for (let r = 0; r < ROWS; r++) { s.discard.push(g[r * COLS + c].cid); g[r * COLS + c] = null; }
      out.push(c);
      log(s, `Drei gleiche (${fmt(val(s, cells[0].cid))}) in einer Spalte bei ${P(s, pid).name} – die Spalte fliegt raus`);
    }
  }
  return out;
}

function nextTurn(s) {
  const seats = s.seats.filter((id) => P(s, id));
  const i = seats.indexOf(s.turn);
  s.turn = seats[(i + 1) % seats.length];
}

function endTurn(s, pid, events) {
  s.hold = null;
  s.mustFlip = false;
  const cols = clearColumns(s, pid);
  if (cols.length) events.push({ kind: 'skCols', pid, cols });
  if (s.ender) {
    s.lastLeft = s.lastLeft.filter((id) => id !== pid);
    if (!s.lastLeft.length) return endRound(s, events);
  } else if (allUp(s.grid[pid])) {
    s.ender = pid;
    s.lastLeft = s.seats.filter((id) => id !== pid && P(s, id));
    log(s, `${P(s, pid).name} hat alle Karten aufgedeckt – alle anderen haben noch einen Zug`);
    events.push({ kind: 'skLast', name: P(s, pid).name });
    if (!s.lastLeft.length) return endRound(s, events);
  }
  nextTurn(s);
  log(s, `${P(s, s.turn).name} ist dran`);
  events.push({ kind: 'skTurn', pid: s.turn });
}

function endRound(s, events) {
  // alles aufdecken und zählen
  for (const id of s.seats) for (const c of s.grid[id]) if (c) c.up = true;
  const scores = {};
  for (const id of s.seats) scores[id] = sumUp(s, s.grid[id]);
  let doubled = false;
  const e = s.ender;
  if (e && scores[e] > 0 && s.seats.some((id) => id !== e && scores[id] <= scores[e])) {
    scores[e] *= 2;
    doubled = true;
  }
  s.rounds.push({ scores, ender: e, doubled });
  s.nextStarter = e;
  s.turn = null;
  s.hold = null;
  const parts = s.seats.map((id) => `${P(s, id)?.name || '?'} ${scores[id]}`);
  log(s, `Runde ${s.round} vorbei: ${parts.join(' · ')}${doubled ? ` (${P(s, e).name}: nicht am wenigsten – verdoppelt)` : ''}`);
  const t = totals(s);
  if (s.seats.some((id) => t[id] >= GOAL)) {
    const best = Math.min(...s.seats.map((id) => t[id]));
    const winners = s.seats.filter((id) => t[id] === best);
    for (const id of winners) { const p = P(s, id); if (p) p.wins++; }
    s.phase = 'gameOver';
    const names = winners.map((id) => P(s, id)?.name || '?').join(' & ');
    log(s, `🏆 Spielende – ${names} gewinnt mit ${best} Punkten`);
    events.push({ kind: 'win', name: names, color: P(s, winners[0])?.color });
  } else {
    s.phase = 'roundOver';
    events.push({ kind: 'skRound' });
  }
}

function deal(s) {
  const n = s.players.length;
  if (n * 12 + 10 > Object.keys(s.cards).length) throw fail('Zu viele Spieler für die Karten.');
  if (s.phase === 'setup' || s.phase === 'gameOver') {
    s.seats = s.players.map((p) => p.id);
    s.rounds = [];
    s.round = 0;
    s.nextStarter = null;
  }
  const pool = shuffle(Object.keys(s.cards));
  for (const p of s.players) s.grid[p.id] = [];
  for (const id of s.seats) {
    s.grid[id] = pool.splice(0, 12).map((cid) => ({ cid, up: false }));
    s.flipped[id] = 0;
  }
  s.discard = [pool.pop()];
  s.draw = pool;
  s.round++;
  s.phase = 'reveal';
  s.turn = null; s.hold = null; s.mustFlip = false; s.ender = null; s.lastLeft = [];
  log(s, `Runde ${s.round}: jeder bekommt 12 Karten – deckt je 2 davon auf`);
}

// ---------- Zurück ----------
const SNAP = ['phase', 'seats', 'draw', 'discard', 'grid', 'flipped', 'turn', 'hold', 'mustFlip', 'ender', 'lastLeft', 'nextStarter', 'rounds', 'round', 'game'];
function snapshot(s) {
  const o = {};
  for (const k of SNAP) o[k] = s[k];
  o.wins = Object.fromEntries(s.players.map((p) => [p.id, p.wins]));
  return JSON.parse(JSON.stringify(o));
}
function restore(s, snap) {
  for (const k of SNAP) s[k] = snap[k];
  for (const p of s.players) {
    if (p.id in snap.wins) p.wins = snap.wins[p.id];
    if (!s.grid[p.id]) s.grid[p.id] = [];
  }
}
const NOT_UNDOABLE = new Set(['undo', 'rename', 'start', 'kick']);

export function applyAction(s, deck, pid, a) {
  if (!Array.isArray(s.undo)) s.undo = [];
  const me0 = P(s, pid);
  if (a && a.type === 'undo') {
    if (!me0) throw fail('Unbekannter Spieler.');
    const last = s.undo.pop();
    if (!last) throw fail('Es gibt nichts zum Zurücknehmen.');
    restore(s, last.snap);
    log(s, `↶ ${me0.name} nimmt zurück: ${last.label}`);
    return { events: [{ kind: 'undo', name: me0.name, label: last.label }] };
  }
  const undoable = me0 && a && !NOT_UNDOABLE.has(a.type);
  const snap = undoable ? snapshot(s) : null;
  const seqBefore = s.seq;
  const events = [];
  applyInner(s, deck, pid, a, events);
  if (undoable && s.seq !== seqBefore) {
    const entry = s.log.find((e) => e.n === seqBefore + 1) || s.log[s.log.length - 1];
    s.undo.push({ pid, snap, label: entry.text });
    if (s.undo.length > UNDO_MAX) s.undo.splice(0, s.undo.length - UNDO_MAX);
  }
  return { events };
}

function applyInner(s, deck, pid, a, events) {
  const me = P(s, pid);
  if (!me) throw fail('Unbekannter Spieler.');
  const N = me.name;
  const needHost = () => { if (!me.host) throw fail('Das darf nur der Host.'); };
  const needTurn = () => {
    if (s.phase !== 'play') throw fail('Gerade wird nicht gespielt.');
    if (s.turn !== pid) throw fail(`${P(s, s.turn)?.name || 'Jemand anderes'} ist dran.`);
  };
  const cell = (i) => {
    const c = (s.grid[pid] || [])[Number(i)];
    if (!c) throw fail('Dort liegt keine Karte.');
    return c;
  };

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) { s.started = true; log(s, 'Das Spiel beginnt – Karten austeilen'); }
      break;
    }

    case 'deal': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (!['setup', 'roundOver', 'gameOver'].includes(s.phase)) throw fail('Die Runde läuft noch.');
      if (s.phase === 'gameOver') { s.game++; log(s, `${N} startet Spiel ${s.game}`); }
      deal(s);
      events.push({ kind: 'skDeal' });
      break;
    }

    // Zu Beginn der Runde: 2 eigene Karten aufdecken
    case 'reveal': {
      if (s.phase !== 'reveal') throw fail('Jetzt wird nicht aufgedeckt.');
      if (!s.seats.includes(pid)) throw fail('Du spielst diese Runde nicht mit.');
      if ((s.flipped[pid] || 0) >= 2) throw fail('Du hast schon 2 Karten aufgedeckt.');
      const c = cell(a.i);
      if (c.up) throw fail('Die Karte liegt schon offen.');
      c.up = true;
      s.flipped[pid] = (s.flipped[pid] || 0) + 1;
      log(s, `${N} deckt eine ${fmt(val(s, c.cid))} auf`);
      if (s.seats.every((id) => (s.flipped[id] || 0) >= 2)) {
        let start = s.nextStarter && s.seats.includes(s.nextStarter) ? s.nextStarter : null;
        if (!start) {
          let best = -Infinity;
          for (const id of s.seats) { const t = sumUp(s, s.grid[id]); if (t > best) { best = t; start = id; } }
        }
        s.turn = start;
        s.phase = 'play';
        log(s, `${P(s, start).name} fängt an${s.round === 1 || !s.nextStarter ? ' (höchste Summe der offenen Karten)' : ' (hat die letzte Runde beendet)'}`);
        events.push({ kind: 'skTurn', pid: start });
      }
      break;
    }

    // Vom Ziehstapel ziehen (die Karte sehen alle)
    case 'draw': {
      needTurn();
      if (s.hold) throw fail('Du hast schon eine Karte.');
      const cid = drawOne(s);
      if (!cid) throw fail('Es gibt keine Karten mehr zum Ziehen.');
      s.hold = { cid, from: 'draw' };
      log(s, `${N} zieht eine ${fmt(val(s, cid))}`);
      events.push({ kind: 'skDraw' });
      break;
    }

    // Oberste Ablagekarte nehmen – muss dann getauscht werden
    case 'take': {
      needTurn();
      if (s.hold) throw fail('Du hast schon eine Karte.');
      if (!s.discard.length) throw fail('Die Ablage ist leer.');
      const cid = s.discard.pop();
      s.hold = { cid, from: 'discard' };
      log(s, `${N} nimmt die ${fmt(val(s, cid))} von der Ablage`);
      break;
    }

    // Gehaltene Karte gegen eine eigene tauschen (offen oder verdeckt), alte Karte auf die Ablage
    case 'swap': {
      needTurn();
      if (!s.hold || s.mustFlip) throw fail(s.mustFlip ? 'Decke eine verdeckte Karte auf.' : 'Zieh zuerst eine Karte.');
      const c = cell(a.i);
      const old = c.cid;
      s.discard.push(old);
      c.cid = s.hold.cid;
      c.up = true;
      log(s, `${N} legt die ${fmt(val(s, c.cid))} hin und wirft die ${fmt(val(s, old))} ab`);
      events.push({ kind: 'skSwap', pid, i: Number(a.i) });
      endTurn(s, pid, events);
      break;
    }

    // Gezogene Karte (nur vom Ziehstapel) abwerfen – danach muss eine verdeckte Karte aufgedeckt werden
    case 'drop': {
      needTurn();
      if (!s.hold || s.mustFlip) throw fail('Du hast keine Karte zum Abwerfen.');
      if (s.hold.from !== 'draw') throw fail('Eine Karte von der Ablage muss getauscht werden.');
      s.discard.push(s.hold.cid);
      log(s, `${N} wirft die ${fmt(val(s, s.hold.cid))} ab`);
      s.hold = null;
      if (s.grid[pid].some((c) => c && !c.up)) { s.mustFlip = true; break; }
      endTurn(s, pid, events);
      break;
    }

    case 'flip': {
      needTurn();
      if (!s.mustFlip) throw fail('Du darfst gerade keine Karte aufdecken.');
      const c = cell(a.i);
      if (c.up) throw fail('Die Karte liegt schon offen – wähle eine verdeckte.');
      c.up = true;
      log(s, `${N} deckt eine ${fmt(val(s, c.cid))} auf`);
      events.push({ kind: 'skSwap', pid, i: Number(a.i) });
      endTurn(s, pid, events);
      break;
    }

    // Host: Zug für einen Spieler ohne Verbindung weitergeben (gezogene Karte kommt auf die Ablage)
    case 'skipTurn': {
      needHost();
      if (s.phase !== 'play') throw fail('Gerade wird nicht gespielt.');
      const t = P(s, s.turn);
      if (!t || t.connected) throw fail('Das geht nur, wenn der Spieler keine Verbindung hat.');
      if (s.hold) s.discard.push(s.hold.cid);
      log(s, `${N} gibt den Zug von ${t.name} weiter`);
      const id = s.turn;
      s.hold = null; s.mustFlip = false;
      if (s.ender) {
        s.lastLeft = s.lastLeft.filter((x) => x !== id);
        if (!s.lastLeft.length) { endRound(s, events); break; }
      }
      nextTurn(s);
      events.push({ kind: 'skTurn', pid: s.turn });
      break;
    }

    case 'newGame': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (!['roundOver', 'gameOver'].includes(s.phase) && !me.host) throw fail('Ein laufendes Spiel kann nur der Host abbrechen.');
      s.game++;
      s.phase = 'setup';
      s.seats = []; s.rounds = []; s.round = 0; s.turn = null; s.hold = null; s.mustFlip = false; s.ender = null; s.lastLeft = []; s.nextStarter = null;
      s.draw = []; s.discard = [];
      for (const p of s.players) s.grid[p.id] = [];
      log(s, `${N} startet Spiel ${s.game}`);
      break;
    }

    case 'rename': {
      const name = String(a.name || '').trim().slice(0, 20);
      if (!name) throw fail('Der Name darf nicht leer sein.');
      if (name === me.name) break;
      log(s, `${me.name} heißt jetzt ${name}`);
      me.name = name;
      break;
    }

    case 'kick': {
      needHost();
      const t = P(s, a.pid);
      if (!t) throw fail('Diesen Spieler gibt es nicht.');
      if (t.id === pid) throw fail('Du kannst dich nicht selbst entfernen.');
      if (s.turn === t.id) {
        if (s.hold) s.discard.push(s.hold.cid);
        s.hold = null; s.mustFlip = false;
        nextTurn(s);
      }
      const cards = (s.grid[t.id] || []).filter(Boolean).map((c) => c.cid);
      s.draw = [...shuffle(cards), ...s.draw];
      s.players = s.players.filter((p) => p.id !== t.id);
      s.seats = s.seats.filter((id) => id !== t.id);
      s.lastLeft = s.lastLeft.filter((id) => id !== t.id);
      delete s.grid[t.id];
      if (['play', 'reveal'].includes(s.phase) && !s.seats.length) { s.phase = 'setup'; s.turn = null; }
      log(s, `${N} entfernt ${t.name} aus dem Raum`);
      events.push({ kind: 'kicked', pid: t.id });
      break;
    }

    default:
      throw fail('Unbekannte Aktion.');
  }
}

export function viewFor(s, deck, pid) {
  const top = s.undo && s.undo.length ? s.undo[s.undo.length - 1] : null;
  const seats = s.seats || [];
  const t = totals(s);
  const showAll = s.phase === 'roundOver' || s.phase === 'gameOver';
  const gridView = (id) => (s.grid[id] || []).map((c) => (!c ? null : c.up || showAll ? { id: c.cid, v: val(s, c.cid), up: true } : { up: false }));
  const lastRound = s.rounds[s.rounds.length - 1] || null;
  return {
    me: pid,
    kind: 'skyjo',
    deckId: s.deckId,
    started: s.started,
    game: s.game,
    round: s.round,
    phase: s.phase,
    turn: s.turn,
    hold: s.hold ? { v: val(s, s.hold.cid), from: s.hold.from } : null,
    mustFlip: s.mustFlip,
    ender: s.ender,
    lastLeft: s.lastLeft,
    inGame: seats.includes(pid),
    players: s.players.map((p) => ({
      id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins,
      playing: seats.includes(p.id),
      grid: gridView(p.id),
      flipped: s.flipped[p.id] || 0,
      open: sumUp(s, s.grid[p.id] || []),
      total: t[p.id] ?? 0,
    })),
    drawCount: s.draw.length,
    discardTop: s.discard.length ? val(s, s.discard[s.discard.length - 1]) : null,
    discardCount: s.discard.length,
    rounds: s.rounds,
    lastRound,
    log: s.log.slice(-60),
    undo: top ? top.label : null,
  };
}
