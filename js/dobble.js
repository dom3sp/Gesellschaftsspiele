// Runde-Karten-Reaktionsspiel ("Doppelblick") – Zustand, läuft nur beim Host.
// In der Mitte liegt eine offene Karte, jeder hat einen eigenen Stapel (nur die oberste Karte sieht man – und nur selbst).
// Wer zuerst das Symbol findet, das auf seiner Karte und der Mittelkarte doppelt ist, legt seine Karte in die Mitte.
// Wer zuerst alle Karten los ist, gewinnt. Wer zuerst kommt, mahlt zuerst: Der Host nimmt nur Treffer auf die
// aktuelle Mittelkarte an (sonst "zu spät").
//
// Karten: aus deck.json "cards" (je { "image": "cards/01.jpg", "symbols": [..optional..] }).
// Ohne Karten in der deck.json werden Platzhalter erzeugt: 55 Karten à 8 Symbole, je zwei Karten haben genau ein
// Symbol gemeinsam (endliche projektive Ebene der Ordnung 7).
// Haben beide Karten "symbols", prüft die Website den Treffer; bei reinen Bildkarten zählt das Antippen (wie am Tisch).

import { rid } from './game.js';

const MAX_LOG = 100;
const UNDO_MAX = 40;
const fail = (msg) => new Error(msg);
const randInt = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

const SEAT_COLORS = ['#f08c00', '#4dabf7', '#69db7c', '#da77f2', '#ff8787', '#ffd43b', '#20c997', '#f783ac'];

// 57 Platzhalter-Symbole
export const SYMBOLS = [
  '🍎', '🐢', '🌵', '⚓', '🔑', '🎈', '🐱', '🐶', '🌙', '☀️', '⭐', '❄️', '🔥', '💧', '🍀', '🌸', '🍄', '🎵', '💡',
  '✏️', '✂️', '📌', '🕷️', '🦋', '🐞', '🐟', '🐬', '🦁', '🐸', '🐧', '🦉', '🐘', '🦒', '🐌', '🍋', '🍓', '🍒',
  '🥕', '🧀', '🍦', '🎂', '☕', '🚗', '✈️', '🚲', '⛵', '🏠', '⏰', '👓', '🎩', '👻', '💀', '❤️', '❗', '❓', '🧩', '🔔',
];

// Projektive Ebene der Ordnung 7: 57 "Geraden" (Karten) à 8 "Punkte" (Symbole), je zwei Geraden schneiden sich in genau einem Punkt.
export function planeCards(q = 7) {
  const pt = (x, y) => x * q + y;
  const slope = (m) => q * q + m;
  const inf = q * q + q;
  const lines = [];
  for (let m = 0; m < q; m++) for (let b = 0; b < q; b++) {
    const l = [];
    for (let x = 0; x < q; x++) l.push(pt(x, (m * x + b) % q));
    l.push(slope(m));
    lines.push(l);
  }
  for (let c = 0; c < q; c++) { const l = []; for (let y = 0; y < q; y++) l.push(pt(c, y)); l.push(inf); lines.push(l); }
  const l = []; for (let m = 0; m < q; m++) l.push(slope(m)); l.push(inf); lines.push(l);
  return lines;
}

function log(s, text) {
  s.log.push({ n: ++s.seq, text });
  if (s.log.length > MAX_LOG) s.log.splice(0, s.log.length - MAX_LOG);
}
const P = (s, pid) => s.players.find((p) => p.id === pid);

export function createState(deck, deckId) {
  const s = {
    kind: 'dobble', deckId, started: false, game: 1, seq: 0,
    players: [], cards: {}, phase: 'setup', seats: [],
    center: [], stacks: {}, rot: {}, deal: 0, finish: [], last: null,
    log: [], undo: [],
  };
  const add = (card) => { let id; do id = rid(5); while (s.cards[id]); s.cards[id] = card; };
  const list = Array.isArray(deck.cards) ? deck.cards.filter((c) => c && (c.image || Array.isArray(c.symbols))) : [];
  if (list.length >= 2) {
    for (const c of list) add({ img: c.image || null, sym: Array.isArray(c.symbols) ? c.symbols.map(String) : null });
  } else {
    // Platzhalter: 55 der 57 möglichen Karten (wie im Original)
    planeCards(7).slice(0, 55).forEach((l) => add({ img: null, sym: l.map((i) => SYMBOLS[i]) }));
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
  s.stacks[p.id] = [];
  log(s, `${p.name} ${isHost ? 'hat den Raum erstellt' : 'ist beigetreten'}${s.phase === 'play' ? ' – spielt ab der nächsten Runde mit' : ''}`);
  return p;
}

export function setConnected(s, pid, on) {
  const p = P(s, pid);
  if (!p || p.connected === on) return;
  p.connected = on;
  log(s, `${p.name} ${on ? 'ist wieder da' : 'hat die Verbindung verloren'}`);
}

// Gemeinsames Symbol zweier Karten (nur wenn beide Symbol-Listen haben)
export function common(a, b) {
  if (!a || !b || !a.sym || !b.sym) return null;
  return a.sym.find((x) => b.sym.includes(x)) ?? null;
}

// ---------- Zurück ----------
const SNAP = ['phase', 'seats', 'center', 'stacks', 'rot', 'deal', 'finish', 'last', 'game'];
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
    if (!s.stacks[p.id]) s.stacks[p.id] = [];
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

  switch (a && a.type) {
    case 'start': {
      needHost();
      if (!s.started) { s.started = true; log(s, 'Das Spiel beginnt – Karten austeilen'); }
      break;
    }

    // Eine Karte in die Mitte, der Rest gleichmäßig an alle (übrige Karten kommen aus dem Spiel)
    case 'deal': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.phase === 'play' && !me.host) throw fail('Eine laufende Runde kann nur der Host neu austeilen.');
      if (s.phase === 'over') s.game++;
      const ids = shuffle(Object.keys(s.cards));
      s.seats = s.players.map((p) => p.id);
      const n = Math.floor((ids.length - 1) / s.seats.length);
      if (n < 1) throw fail('Zu wenige Karten für so viele Spieler.');
      s.center = [ids.pop()];
      for (const p of s.players) s.stacks[p.id] = [];
      for (const id of s.seats) s.stacks[id] = ids.splice(0, n);
      s.rot = Object.fromEntries(Object.keys(s.cards).map((id) => [id, randInt(360)]));
      s.deal = n;
      s.finish = [];
      s.last = null;
      s.phase = 'play';
      log(s, `Runde ${s.game}: jeder bekommt ${n} Karten – los geht's!`);
      events.push({ kind: 'dbDeal' });
      break;
    }

    // Treffer: eigene oberste Karte auf die Mitte (nur wenn die Mitte noch dieselbe ist)
    case 'claim': {
      if (s.phase !== 'play') throw fail('Gerade läuft keine Runde.');
      const st = s.stacks[pid] || [];
      if (!s.seats.includes(pid) || !st.length) throw fail('Du hast keine Karten mehr.');
      const topC = s.center[s.center.length - 1];
      if (a.top !== topC) throw fail('Zu spät – jemand anderes war schneller!');
      const mine = st[st.length - 1];
      const both = common(s.cards[mine], s.cards[topC]);
      if (both && a.sym != null && String(a.sym) !== both) throw fail('Das ist nicht doppelt!');
      st.pop();
      s.center.push(mine);
      s.last = { by: pid, sym: both, n: s.center.length };
      log(s, `${N}${both ? `: ${both}` : ''} – noch ${st.length} ${st.length === 1 ? 'Karte' : 'Karten'}`);
      events.push({ kind: 'dbHit', pid, sym: both, name: N, color: me.color });
      if (!st.length) {
        s.finish.push(pid);
        if (s.finish.length === 1) {
          me.wins++;
          s.phase = 'over';
          log(s, `🏆 ${N} hat alle Karten los und gewinnt Runde ${s.game}!`);
          events.push({ kind: 'win', name: N, color: me.color });
        }
      }
      break;
    }

    case 'newRound': {
      if (!s.started) throw fail('Das Spiel hat noch nicht begonnen.');
      if (s.phase === 'play' && !me.host) throw fail('Eine laufende Runde kann nur der Host abbrechen.');
      if (s.phase !== 'setup') s.game++;
      s.phase = 'setup';
      s.center = []; s.seats = []; s.finish = []; s.last = null;
      for (const p of s.players) s.stacks[p.id] = [];
      log(s, `${N} sammelt alle Karten ein`);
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
      s.players = s.players.filter((p) => p.id !== t.id);
      s.seats = s.seats.filter((id) => id !== t.id);
      delete s.stacks[t.id];
      if (s.phase === 'play' && !s.seats.length) s.phase = 'setup';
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
  const card = (cid) => (cid ? { id: cid, ...s.cards[cid], rot: s.rot[cid] || 0 } : null);
  const seats = s.seats || [];
  const st = s.stacks[pid] || [];
  return {
    me: pid,
    kind: 'dobble',
    deckId: s.deckId,
    started: s.started,
    game: s.game,
    phase: s.phase,
    deal: s.deal,
    inGame: seats.includes(pid),
    players: s.players.map((p) => ({
      id: p.id, name: p.name, host: p.host, color: p.color, connected: p.connected, wins: p.wins,
      playing: seats.includes(p.id),
      left: (s.stacks[p.id] || []).length,
    })),
    center: card(s.center[s.center.length - 1]),
    centerCount: s.center.length,
    mine: card(st[st.length - 1]), // nur die eigene oberste Karte – fremde Karten bekommt niemand zu sehen
    myLeft: st.length,
    last: s.last,
    finish: s.finish,
    log: s.log.slice(-60),
    undo: top ? top.label : null,
  };
}
